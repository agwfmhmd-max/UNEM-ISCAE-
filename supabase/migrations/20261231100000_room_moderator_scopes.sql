-- Version 2027. Materialize grants on writes, keeping the indexed room lookup on the chat path.
begin;
alter table public.community_room_moderators add column if not exists
  grant_sources text[] not null default array['direct']::text[];
-- Existing individual appointments remain independent of any new bulk assignment.
create or replace function public.moderation_catalog()
returns table(room text, spec text, level text)
language sql stable set search_path = '' as $$
  with tracks(code) as (values ('BA'),('FC'),('TCM'),('GRH'),('SAE'),('IG'),('MASTER_FC'),('MASTER_IG'))
  select 'general'::text,null::text,null::text
  union all select 'level:'||l,null,l from unnest(array['L1','L2','L3']) l
  union all select 'spec:'||code,code,null from tracks
  union all select 'class:'||code||':'||l,code,l from tracks
    cross join lateral unnest(case when left(code,7)='MASTER_' then array['M1','M2'] else array['L1','L2','L3'] end) l
  union all select 'sortants:'||n,null,null from generate_series(1,public.community_current_promo()) n;
$$;
revoke all on function public.moderation_catalog() from public,anon,authenticated;

-- An assignment to all community rooms also follows the annual graduation rollover.
create or replace function public.moderation_add_promo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.community_room_moderators as m (room,profile,assigned_by,grant_sources)
  select 'sortants:'||n,r.profile,r.assigned_by,array['all']
    from public.community_room_moderators r
    cross join generate_series(1,least(new.applied_year-2009,public.community_current_promo())) n
    where r.room='general' and 'all'=any(r.grant_sources)
  on conflict (room,profile) do update set grant_sources=array_append(m.grant_sources,'all')
    where not ('all'=any(m.grant_sources));
  return new;
end $$;
revoke all on function public.moderation_add_promo() from public,anon,authenticated;
drop trigger if exists moderation_promo on public.community_academic_state;
create trigger moderation_promo after insert or update of applied_year on public.community_academic_state
  for each row execute function public.moderation_add_promo();

-- All targets are expanded on the server. Neither role nor room lists come from the browser.
create or replace function public.admin_room_scopes(p_action text, p_reg text default '', p_key text default '',
  p_confirm uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  student public.student_accounts%rowtype;
  pid uuid; targets text[]; result jsonb; source_key text := p_key;
begin
  if auth.uid() is null or public.has_role(auth.uid(),'admin'::public.app_role) is not true then
    raise exception 'forbidden' using errcode='42501';
  end if;
  if p_action='list' then
    select jsonb_build_object(
      'rooms',(select jsonb_agg(c.room order by c.room) from public.moderation_catalog() c),
      'assignments',coalesce(jsonb_agg(to_jsonb(t) order by t.name,t.key),'[]'::jsonb))
    into result from (
      select a.id as account,a.reg_no as reg,a.full_name as name,
        case when s='direct' then 'one:'||m.room else s end as key, count(*) as total
        from public.community_room_moderators m join public.community_profiles cp on cp.id=m.profile
        join public.student_accounts a on a.id=cp.account cross join lateral unnest(m.grant_sources) s
        group by a.id,case when s='direct' then 'one:'||m.room else s end
    ) t;
    return result;
  end if;
  if p_action is null or p_action not in ('preview','grant','revoke') or length(p_reg)>24
     or p_key is null or length(p_key)>130 then raise exception 'invalid_request'; end if;
  select * into student from public.student_accounts where reg_no_norm=public.student_norm_reg(p_reg) for update;
  if student.id is null or (student.status is distinct from 'approved' and p_action<>'revoke') then
    raise exception 'student_not_found';
  end if;
  if p_action<>'preview' and student.id is distinct from p_confirm then raise exception 'verify_student'; end if;
  select cp.id into pid from public.community_profiles cp where cp.account=student.id for update;
  if p_action<>'revoke' and exists(select 1 from public.community_profiles where id=pid and banned) then
    raise exception 'banned';
  end if;
  if left(p_key,4)='one:' then source_key:='direct'; end if;
  if p_action='revoke' then
    -- Remove only this source, including old individual room IDs no longer in the catalogue.
    delete from public.community_room_moderators m where m.profile=pid
      and m.grant_sources=array[source_key] and (source_key<>'direct' or p_key='one:'||m.room);
    update public.community_room_moderators m set grant_sources=array_remove(m.grant_sources,source_key)
      where m.profile=pid and source_key=any(m.grant_sources)
      and (source_key<>'direct' or p_key='one:'||m.room);
    return jsonb_build_object('ok',true);
  end if;
  select array_agg(c.room order by c.room) into targets from public.moderation_catalog() c
    where p_key='all' or p_key='level:'||c.level or p_key='spec:'||c.spec
       or (c.room like 'class:%' and p_key=c.room) or p_key='one:'||c.room;
  if targets is null then raise exception 'bad_room'; end if;
  if p_action='preview' then
    return jsonb_build_object('account',student.id,'name',student.full_name,'reg',student.reg_no,'rooms',targets);
  end if;
  if pid is null then
    insert into public.community_profiles(token_hash,account,name,spec,level)
      values(encode(sha256(convert_to('acct:'||student.id::text,'UTF8')),'hex'),student.id,
        left(student.full_name,80),student.spec,student.level)
    on conflict do nothing returning id into pid;
    if pid is null then select cp.id into strict pid from public.community_profiles cp where cp.account=student.id; end if;
  end if;
  insert into public.community_room_moderators as m(room,profile,assigned_by,grant_sources)
    select r,pid,auth.uid(),array[source_key] from unnest(targets) r
    on conflict(room,profile) do update set grant_sources=array_append(m.grant_sources,source_key)
    where not (source_key=any(m.grant_sources));
  return jsonb_build_object('ok',true,'total',cardinality(targets));
end $$;
revoke all on function public.admin_room_scopes(text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.admin_room_scopes(text,text,text,uuid) to authenticated;

-- Follow the repository's guarded community_api patches. Abort on an unrecognised schema.
-- Keep moderators separate from academic enrollment, staff, DMs and group membership.
do $patch$
declare
  body text:=pg_get_functiondef('public.community_api(text,text,jsonb)'::regprocedure);
  suggest text:=pg_get_functiondef('public.community_member_suggestions(text,text,text)'::regprocedure);
  pair text[];
begin
  if strpos(body,'/* scoped-room-access-2027 */')=0 then
    foreach pair slice 1 in array array[
      [$s$if not adm and not public.community_profile_has_level(me.id,substring(v_room from 7))$s$,
       $s$/* scoped-room-access-2027 */ if not adm and not exists(select 1 from public.community_room_moderators rm where rm.room=v_room and rm.profile=me.id) and not public.community_profile_has_level(me.id,substring(v_room from 7))$s$],
      [$s$if not public.community_profile_has_spec(me.id, substr(v_room,6)) and not adm$s$,
       $s$v_room_mod := adm or exists(select 1 from public.community_room_moderators rm where rm.room=v_room and rm.profile=me.id);
      if not v_room_mod and not public.community_profile_has_spec(me.id, substr(v_room,6))$s$],
      [$s$if not adm and not exists(select 1 from student_accounts ac where ac.spec=substr(v_room,6)$s$,
       $s$if not v_room_mod and not exists(select 1 from student_accounts ac where ac.spec=substr(v_room,6)$s$],
      [$s$rm.room=coalesce(a->>'room',(select room from community_messages where id=(a->>'id')::bigint))$s$,
       $s$rm.room=case when a->>'type'='message' then (select room from community_messages where id=(a->>'id')::bigint) else a->>'room' end$s$],
      [$s$left join student_accounts ac on ac.id=p.account), '[]'::jsonb);$s$,
       $s$left join student_accounts ac on ac.id=p.account where 'direct'=any(r.grant_sources)), '[]'::jsonb);$s$],
      [$s$delete from community_room_moderators r using community_profiles p, student_accounts ac where r.room=v_room and r.profile=p.id and p.account=ac.id and ac.reg_no_norm=v_reg;$s$,
       $s$delete from community_room_moderators r using community_profiles p, student_accounts ac where r.room=v_room and r.profile=p.id and p.account=ac.id and ac.reg_no_norm=v_reg and r.grant_sources=array['direct'];
      update community_room_moderators r set grant_sources=array_remove(r.grant_sources,'direct') from community_profiles p, student_accounts ac where r.room=v_room and r.profile=p.id and p.account=ac.id and ac.reg_no_norm=v_reg and 'direct'=any(r.grant_sources);$s$],
      [$s$values(v_room,v_tmp,auth.uid()) on conflict(room,profile) do nothing;$s$,
       $s$values(v_room,v_tmp,auth.uid()) on conflict(room,profile) do update set grant_sources=array_append(community_room_moderators.grant_sources,'direct') where not ('direct'=any(community_room_moderators.grant_sources));$s$]
    ] loop
      if (length(body)-length(replace(body,pair[1],'')))<>length(pair[1]) then
        raise exception 'Unsupported community version: %',left(pair[1],55);
      end if;
      body:=replace(body,pair[1],pair[2]);
    end loop;
    execute body;
  end if;
  if strpos(suggest,'/* scoped-mentions-2027 */')=0 then
    if strpos(suggest,'v_allowed:=v_admin or public.community_profile_has_level(')=0 or
       strpos(suggest,'v_allowed:=v_admin or public.community_profile_has_spec(')=0 then raise exception 'Unsupported mentions version'; end if;
    suggest:=replace(suggest,'v_allowed:=v_admin or public.community_profile_has_level(',
      '/* scoped-mentions-2027 */ v_allowed:=v_admin or exists(select 1 from public.community_room_moderators m where m.room=v_room and m.profile=v_profile) or public.community_profile_has_level(');
    execute replace(suggest,'v_allowed:=v_admin or public.community_profile_has_spec(',
      'v_allowed:=v_admin or exists(select 1 from public.community_room_moderators m where m.room=v_room and m.profile=v_profile) or public.community_profile_has_spec(');
  end if;
end $patch$;
notify pgrst,'reload schema';
commit;
