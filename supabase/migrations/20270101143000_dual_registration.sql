-- Count a student once per active level, and once overall. Do not rewrite existing
-- identities or the historical login and membership reports.
begin;
set local lock_timeout='4s';

-- Keep the owner checks, optimistic updates and ban controls on student_owner.
-- Only the add form merges a repeated registration. Editing still replaces scopes.
do $migration$
declare
 src text:=pg_get_functiondef('public.student_owner(text,jsonb)'::regprocedure);
 anchor text:=$old$  renumber:=a.id is not null and a.reg_no_norm<>rn;$old$;
begin
 if strpos(src,'merged_level')=0 then
  if strpos(src,anchor)=0 then raise exception 'unexpected student owner definition'; end if;
  src:=replace(src,'changed boolean:=false;', 'merged_level boolean:=false; scope_set jsonb; changed boolean:=false;');
  src:=replace(src,anchor,$new$
  if p_action='create' then
   perform pg_advisory_xact_lock(hashtext('student-roster-reg:'||rn));
   select * into a from public.student_accounts where reg_no_norm=rn for update;
   select * into ro from public.student_roster where reg_no_norm=rn for update;
   if a.id is not null and (a.status<>'approved' or a.promo is not null or
     exists(select from public.student_control_flags where account=a.id and blocked)) then
    raise exception 'account_unavailable';
   end if;
   if (a.id is not null and not public.student_names_match(a.name_norm,public.student_norm_name(nm)))
      or (ro.id is not null and (ro.promo is not null or not public.student_names_match(ro.name_norm,public.student_norm_name(nm))))
     then raise exception 'roster_conflict'; end if;
   if a.id is not null or ro.id is not null then
    -- Include pre-login roster entries, manual approvals, and current secondary levels.
    with old_scopes as (
      select s.spec,s.level from public.community_account_scopes(a.id) s
      union select ro.spec,ro.level where ro.id is not null and coalesce(ro.academic_year,yr)=yr
      union select x.spec,x.level from public.student_roster_extra x
            where x.reg_no_norm=rn and x.academic_year=yr and ro.id is not null
    ), combined as (
      select * from old_scopes union select sp,lv union select sp2,lv2 where sp2 is not null
    )
    select jsonb_agg(jsonb_build_object('spec',c.spec,'level',c.level)
                      order by public.student_level_rank(c.level) desc,c.spec),
           exists(select * from combined except select * from old_scopes)
      into scope_set,merged_level from combined c;
    if a.id is not null and not merged_level then
     raise exception 'duplicate_registration' using errcode='23505';
    end if;
    if jsonb_array_length(scope_set)>2 then raise exception 'multiple_enrollments'; end if;
    if scope_set->0->>'level'=scope_set->1->>'level' then raise exception 'scope_conflict'; end if;
    sp:=scope_set->0->>'spec'; lv:=scope_set->0->>'level';
    sp2:=scope_set->1->>'spec'; lv2:=scope_set->1->>'level';
    -- Adding a level must not double as a rename or a change of registration.
    reg:=coalesce(a.reg_no,ro.reg_no); nm:=coalesce(a.full_name,ro.full_name);
    if a.id is not null then
     select coalesce(jsonb_agg(to_jsonb(s) order by s.spec,s.level),'[]'::jsonb) into extra
       from public.community_account_scopes(a.id) s where (s.spec,s.level) is distinct from (a.spec,a.level);
    end if;
   end if;
  end if;
$new$||anchor);
  src:=replace(src,$old$return jsonb_build_object('ok',true,'id',a.id);$old$,
    $new$return jsonb_build_object('ok',true,'id',a.id) ||
     case when merged_level then jsonb_build_object('merged_level',true,'enrollments',scope_set) else '{}'::jsonb end;$new$);
  if strpos(src,'scope_set jsonb;')=0 or strpos(src,'''merged_level'',true')=0 then raise exception 'student merge failed'; end if;
  execute src;
 end if;
end $migration$;

-- Existing official lists are already combined by the atomic replacement RPC.
-- Include previously approved, manually registered students on their first
-- official import as well. Keep older years, graduates and rejected accounts out.
do $migration$
declare src text:=pg_get_functiondef('public.student_roster_replace_admin(text,jsonb)'::regprocedure);
 anchor text:='create temporary table _sr_removed_scope on commit drop as';
begin
 if strpos(src,'dual_students')=0 then
  if strpos(src,anchor)=0 then raise exception 'unexpected roster definition'; end if;
  src:=replace(src,anchor,$new$
    if v_batch.academic_year<>v_year then raise exception 'expired_academic_year'; end if;
    if v_batch.promo is null then
      insert into _sr_scopes(reg_no_norm,spec,level,promo,academic_year,reg_no,full_name,name_norm)
      select ac.reg_no_norm,s.spec,s.level,null,v_year,ac.reg_no,ac.full_name,ac.name_norm
        from public.student_accounts ac join _sr_affected af using(reg_no_norm)
        cross join lateral public.community_account_scopes(ac.id) s
       where ac.status='approved' and ac.promo is null and ac.source='manual'
         and coalesce(ac.level_year,v_year)=v_year and not exists(
            select from public.student_roster ro where ro.reg_no_norm=ac.reg_no_norm)
      on conflict do nothing;
      if exists(
        select from public.student_roster_import_rows x
        join _sr_scopes s on s.reg_no_norm=public.student_norm_reg(x.reg_no)
        where x.batch_id=v_id and s.promo is null and s.level<>v_batch.level
          and not public.student_names_match(s.name_norm,public.student_norm_name(x.full_name))
      ) then
        raise exception 'roster_identity_conflict';
      end if;
    end if;
    $new$||anchor);
  src:=replace(src,$old$'duplicates_ignored',v_duplicates$old$,$new$'duplicates_ignored',v_duplicates,
           'dual_students',(select count(*) from (
              select s.reg_no_norm from _sr_scopes s where s.promo is null and v_batch.promo is null
              group by s.reg_no_norm having count(distinct s.level)>1 and bool_or(s.spec=v_batch.spec and s.level=v_batch.level)
           ) dual)$new$);
  if strpos(src,'''dual_students''')=0 then raise exception 'roster result not patched'; end if;
  execute src;
 end if;
end $migration$;

-- Multiple file groups are staged with the same chunk checks as a single list.
-- A failed group rolls back the whole set, including any earlier replacements.
create or replace function public.student_roster_finish_levels(p_uploads uuid[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 b public.student_roster_import_batches;
 item jsonb; results jsonb:='[]'::jsonb; hits integer;
begin
 if auth.uid() is null or public.has_role(auth.uid(),'admin') is not true then
  raise exception 'forbidden' using errcode='42501';
 end if;
 if coalesce(cardinality(p_uploads),0) not between 2 and 22 then raise exception 'bad_upload_id'; end if;
 select count(distinct (t.spec,t.level)) into hits from public.student_roster_import_batches t
  where t.id=any(p_uploads) and t.created_by=auth.uid() and t.promo is null
   and t.academic_year=public.community_academic_year();
 if hits<>cardinality(p_uploads) then raise exception 'bad_upload_id'; end if;
 for b in select * from public.student_roster_import_batches
          where id=any(p_uploads) and created_by=auth.uid() order by spec,level for update
 loop
  item:=public.student_roster_replace_admin('finish',jsonb_build_object('upload_id',b.id));
  if item ? 'error' then raise exception '%',item->>'error'; end if;
  results:=results||jsonb_build_array(item||jsonb_build_object('spec',b.spec,'level',b.level));
  if b.status='open' then drop table pg_temp._sr_affected,pg_temp._sr_scopes,pg_temp._sr_removed_scope; end if;
 end loop;
 if jsonb_array_length(results)<>cardinality(p_uploads) then raise exception 'incomplete_upload'; end if;
 return results;
end $$;
revoke all on function public.student_roster_finish_levels(uuid[]) from public,anon;
grant execute on function public.student_roster_finish_levels(uuid[]) to authenticated;

-- An additional breakdown for the registration dashboard. Do not double count
-- in the official roster, coverage, membership or login totals.
create or replace function public.student_level_totals() returns jsonb
language sql stable security definer set search_path='' as $$
 with yr as (select public.community_academic_year() y),
 active as materialized (
  select r.reg_no_norm,r.spec,r.level from public.student_roster r,yr
   where r.promo is null and coalesce(r.academic_year,yr.y)=yr.y
  union
  select x.reg_no_norm,x.spec,x.level from public.student_roster_extra x
   join public.student_roster r using(reg_no_norm),yr where x.academic_year=yr.y and r.promo is null
  union
  select a.reg_no_norm,a.spec,a.level from public.student_accounts a,yr
   where a.status='approved' and a.promo is null and a.spec is not null and a.level is not null and coalesce(a.level_year,yr.y)=yr.y
  union
  select a.reg_no_norm,e.spec,e.level from public.student_account_enrollments e
   join public.student_accounts a on a.id=e.account,yr where a.status='approved' and a.promo is null and e.academic_year=yr.y
 ), levels as (select distinct reg_no_norm,level from active),
 counts as (select level as key,count(*) as count from levels group by level),
 students as (select reg_no_norm,count(*) as n from levels group by reg_no_norm)
 select jsonb_build_object('students',count(*),'dual',count(*) filter(where n>1),
   'by_level',coalesce((select jsonb_agg(to_jsonb(c) order by c.key) from counts c),'[]'::jsonb))
 from students
$$;
revoke all on function public.student_level_totals() from public,anon,authenticated;

-- Preserve each installation's student_admin permission checks and existing return fields.
do $migration$
declare src text:=pg_get_functiondef('public.student_admin(text,jsonb)'::regprocedure);
begin
 if strpos(src,'student_level_totals()')=0 then
  src:=replace(src,$a$'current_promo', public.community_current_promo(),$a$,
    $b$'current_promo', public.community_current_promo(), 'level_totals',public.student_level_totals(),$b$);
  src:=replace(src,'select id, full_name, reg_no, spec, level, promo, status, source, note, created_at, decided_at',
   $b$select id, full_name, reg_no, spec, level, promo, status, source, note, created_at, decided_at,
      case when status='approved' and promo is null then
        (select coalesce(jsonb_agg(to_jsonb(s) order by public.student_level_rank(s.level) desc,s.spec),'[]'::jsonb)
           from public.community_account_scopes(student_accounts.id) s)
       else '[]'::jsonb end as enrollments$b$);
  if strpos(src,'student_level_totals()')=0 or strpos(src,'end as enrollments')=0 then raise exception 'unexpected student list'; end if;
  execute src;
 end if;
end $migration$;
notify pgrst,'reload schema';
commit;
