-- Only the existing admin upload endpoints can return these details.
-- Leave all existing students and study assignments in place.
begin;
set local lock_timeout='4s';

-- Prevent a second secondary assignment for a level even on concurrent writes.
-- Primary registrations and accounts are already unique on reg_no_norm.
create unique index if not exists roster_extra_one_level_per_year
 on public.student_roster_extra(reg_no_norm,academic_year,level);
create unique index if not exists account_enrollments_one_level_per_year
 on public.student_account_enrollments(account,academic_year,level);

-- No direct API access. Staged records must belong to the calling administrator.
-- Do not store identifying details in batch results or database error logs.
create or replace function public.student_roster_conflicts(p_uploads uuid[],p_direct jsonb default null)
returns jsonb language sql stable security invoker set search_path='' as $check$
 with yr as (select public.community_academic_year() as y),
 incoming as materialized (
   select distinct public.student_norm_reg(t.reg_no) rn,t.full_name nm,public.student_norm_name(t.full_name) nn,
          b.spec,b.level,b.promo
     from public.student_roster_import_batches b join public.student_roster_import_rows t on t.batch_id=b.id
    where b.id=any(p_uploads) and b.created_by=auth.uid() and b.status='open'
   union
   select public.student_norm_reg(x->>'r'),btrim(x->>'n'),public.student_norm_name(x->>'n'),
          p_direct->>'spec',p_direct->>'level',(p_direct->>'promo')::int
     from jsonb_array_elements(p_direct->'rows') x where public.student_reg_allowed(x->>'r')
          and length(btrim(x->>'n'))>=3
 ), ids as (select distinct rn from incoming),
 saved as materialized (
   select r.reg_no_norm rn,r.full_name nm,r.name_norm nn,r.spec,r.level,r.promo,'roster'::text origin
     from public.student_roster r join ids on ids.rn=r.reg_no_norm
   union
   select r.reg_no_norm,r.full_name,r.name_norm,x.spec,x.level,null,'roster'
     from public.student_roster_extra x join public.student_roster r using(reg_no_norm)
     join ids on ids.rn=r.reg_no_norm,yr where x.academic_year=yr.y and r.promo is null
   union
   select a.reg_no_norm,a.full_name,a.name_norm,a.spec,a.level,a.promo,'account'
     from public.student_accounts a join ids on ids.rn=a.reg_no_norm where a.status='approved'
   union
   select a.reg_no_norm,a.full_name,a.name_norm,e.spec,e.level,null,'account'
     from public.student_account_enrollments e join public.student_accounts a on a.id=e.account
     join ids on ids.rn=a.reg_no_norm,yr
    where a.status='approved' and a.promo is null and e.academic_year=yr.y
 ), entries as materialized (
   select i.*,'upload'::text origin from incoming i union all select * from saved
 ), problems as (
   select i.rn,
     bool_or(not public.student_names_match(i.nn,e.nn)) as name_mismatch,
     bool_or(e.origin='upload' and not public.student_names_match(i.nn,e.nn)) as in_file,
     bool_or(i.promo is null and e.promo is null and e.level=i.level and e.spec<>i.spec) as same_level
   from incoming i join entries e using(rn)
   where (i.promo is not distinct from e.promo or e.origin='upload')
     and (not public.student_names_match(i.nn,e.nn)
       or (i.promo is null and e.promo is null and e.level=i.level and e.spec<>i.spec))
   group by i.rn
 ), details as (
   select p.rn,p.name_mismatch,p.in_file,p.same_level,
     jsonb_agg(jsonb_build_object('source',e.origin,'name',e.nm,'spec',e.spec,'level',e.level,'promo',e.promo)
       order by e.origin='upload' desc,e.origin,e.level,e.spec,e.nm) as entries
     from problems p join entries e using(rn)
    group by p.rn,p.name_mismatch,p.in_file,p.same_level
 )
 select case when count(*)>0 then jsonb_build_object(
   'error',case when bool_or(in_file) then 'duplicate_name_conflict'
                when bool_or(name_mismatch) then 'roster_identity_conflict' else 'roster_level_conflict' end,
   'conflicts',count(*),
   'issues',jsonb_agg(jsonb_build_object('reg',upper(rn),'name_conflict',name_mismatch,
               'level_conflict',same_level,'entries',entries) order by rn)
 ) end from details;
$check$;
revoke all on function public.student_roster_conflicts(uuid[],jsonb) from public,anon,authenticated;

create or replace function public.student_roster_replace_admin(p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a jsonb := coalesce(p_args,'{}'::jsonb);
  v_uid uuid := auth.uid(); v_id uuid; v_batch public.student_roster_import_batches;
  v_spec text := upper(btrim(coalesce(a->>'spec','')));
  v_level text := upper(btrim(coalesce(a->>'level','')));
  v_promo int; v_year int := public.community_academic_year();
  v_rows jsonb; v_offset int; v_count int; v_invalid int; v_conflicts jsonb; v_duplicates int := 0;
  v_added int := 0; v_extras int := 0; v_existing int := 0; v_protected int := 0; v_new int := 0; v_auto int := 0;
begin
  if v_uid is null or not coalesce(public.has_role(v_uid,'admin'),false) then raise exception 'forbidden'; end if;

  if p_action = 'begin' then
    if v_spec not in ('BA','FC','TCM','GRH','SAE','IG','MASTER_FC','MASTER_IG') then raise exception 'bad_spec'; end if;
    if v_level = 'S' then
      begin v_promo := nullif(btrim(coalesce(a->>'promo','')),'')::int; exception when others then raise exception 'bad_promo'; end;
      v_promo := coalesce(v_promo,public.community_current_promo());
      if v_promo < 1 or v_promo > public.community_current_promo() then raise exception 'bad_promo'; end if;
      v_level := case when v_spec like 'MASTER\_%' then 'M2' else 'L3' end;
    elsif v_level not in ('L1','L2','L3','M1','M2') or (v_spec like 'MASTER\_%' and v_level not in ('M1','M2')) or (v_spec not like 'MASTER\_%' and v_level not in ('L1','L2','L3')) then
      raise exception 'bad_level';
    end if;
    begin v_count := (a->>'expected_rows')::int; exception when others then raise exception 'bad_row_count'; end;
    if v_count is null or v_count < 1 or v_count > 50000 then raise exception 'bad_row_count'; end if;
    perform public.student_rollover_if_needed();
    delete from public.student_roster_import_batches where status='open' and created_at < now()-interval '24 hours';
    insert into public.student_roster_import_batches(created_by,spec,level,promo,academic_year,expected_rows)
    values(v_uid,v_spec,v_level,v_promo,v_year,v_count) returning * into v_batch;
    return jsonb_build_object('mode','append','upload_id',v_batch.id,'expected_rows',v_count,'academic_year',v_year);

  elsif p_action = 'chunk' then
    begin v_id := (a->>'upload_id')::uuid; exception when others then raise exception 'bad_upload_id'; end;
    select * into v_batch from public.student_roster_import_batches where id=v_id and created_by=v_uid for update;
    if v_batch.id is null or v_batch.status <> 'open' then raise exception 'upload_not_open'; end if;
    v_rows := coalesce(a->'rows','[]'::jsonb);
    if jsonb_typeof(v_rows) is distinct from 'array' then raise exception 'bad_chunk'; end if;
    if jsonb_array_length(v_rows) > 400 then raise exception 'bad_chunk'; end if;
    begin v_offset := (a->>'offset')::int; exception when others then raise exception 'bad_offset'; end;
    if v_offset is null or v_offset < 0 or v_offset + jsonb_array_length(v_rows) > v_batch.expected_rows then raise exception 'bad_offset'; end if;
    insert into public.student_roster_import_rows(batch_id,row_no,full_name,reg_no)
    select v_id,v_offset+(e.ordinality::int)-1,
           left(btrim(regexp_replace(coalesce(e.value->>'n',''),'\s+',' ','g')),160),
           left(btrim(coalesce(e.value->>'r','')),60)
      from jsonb_array_elements(v_rows) with ordinality e(value,ordinality)
    on conflict (batch_id,row_no) do update set full_name=excluded.full_name,reg_no=excluded.reg_no;
    select count(*)::int into v_count from public.student_roster_import_rows where batch_id=v_id;
    return jsonb_build_object('received_rows',v_count,'expected_rows',v_batch.expected_rows);

  elsif p_action = 'abort' then
    begin v_id := (a->>'upload_id')::uuid; exception when others then raise exception 'bad_upload_id'; end;
    delete from public.student_roster_import_batches where id=v_id and created_by=v_uid and status='open';
    return jsonb_build_object('aborted',true);

  elsif p_action = 'finish' then
    begin v_id := (a->>'upload_id')::uuid; exception when others then raise exception 'bad_upload_id'; end;
    select * into v_batch from public.student_roster_import_batches where id=v_id and created_by=v_uid for update;
    if v_batch.id is null then raise exception 'upload_not_found'; end if;
    if v_batch.status='completed' then return coalesce(v_batch.result,'{}'::jsonb); end if;
    select count(*)::int into v_count from public.student_roster_import_rows where batch_id=v_id;
    if v_count <> v_batch.expected_rows or exists(select 1 from public.student_roster_import_rows where batch_id=v_id and row_no not between 0 and v_batch.expected_rows-1) then
      return jsonb_build_object('error','incomplete_upload','received_rows',v_count,'expected_rows',v_batch.expected_rows);
    end if;
    select count(*)::int into v_invalid from public.student_roster_import_rows r
     where r.batch_id=v_id and (char_length(btrim(regexp_replace(r.full_name,'\s+',' ','g'))) < 3 or public.student_norm_name(r.full_name)='' or char_length(public.student_norm_reg(r.reg_no)) < 2);
    if v_invalid > 0 then return jsonb_build_object('error','invalid_rows','invalid',v_invalid,'message','توجد صفوف غير صالحة في الملف. لم تُحفظ أي تغييرات.'); end if;

    if v_batch.academic_year<>v_year then raise exception 'expired_academic_year'; end if;
    if exists(select from public.student_roster_import_rows where batch_id=v_id and not public.student_reg_allowed(reg_no))
      then raise exception 'bad_reg_format'; end if;

    -- Serialize only the final write, not file transfer or preview. A multi-level
    -- commit holds this lock across all groups and cannot lose a concurrent import.
    perform pg_advisory_xact_lock(hashtext('student-roster-import-finish'));
    perform public.student_rollover_if_needed();
    create temporary table _sr_input(
      reg_no_norm text primary key,reg_no text not null,full_name text not null,name_norm text not null,
      listed boolean default false,protected boolean default false,known boolean default false
    ) on commit drop;
    insert into pg_temp._sr_input(reg_no_norm,reg_no,full_name,name_norm)
    select distinct on (public.student_norm_reg(r.reg_no)) public.student_norm_reg(r.reg_no),
           r.reg_no,left(r.full_name,80),public.student_norm_name(r.full_name)
      from public.student_roster_import_rows r where r.batch_id=v_id
      order by public.student_norm_reg(r.reg_no),r.row_no;
    get diagnostics v_count = row_count;
    v_duplicates:=v_batch.expected_rows-v_count;
    perform pg_advisory_xact_lock(hashtext('student-roster-reg:'||i.reg_no_norm))
      from pg_temp._sr_input i order by i.reg_no_norm;
    perform 1 from public.student_accounts a join pg_temp._sr_input i using(reg_no_norm)
      order by a.reg_no_norm for update of a;
    perform 1 from public.student_roster r join pg_temp._sr_input i using(reg_no_norm)
      order by r.reg_no_norm for update of r;

    -- Check even rows already listed. A repeated number must never conceal
    -- a different name or open another specialization at the same level.
    v_conflicts:=public.student_roster_conflicts(array[v_id]);
    if v_conflicts is not null then
      drop table pg_temp._sr_input;
      if a->>'report_conflicts'='true' then return v_conflicts; end if;
      -- Preserve the error contracts of older clients without logging the names.
      if v_conflicts->>'error'='duplicate_name_conflict' then return v_conflicts-'issues'; end if;
      raise exception '%',v_conflicts->>'error';
    end if;

    -- The identity and primary key of a listed student are never overwritten.
    -- Keep current students and graduate cohorts separate on conflicting uploads.
    update pg_temp._sr_input i set known=true,
      listed=(r.spec=v_batch.spec and r.level=v_batch.level and r.promo is not distinct from v_batch.promo)
        or (v_batch.promo is null and r.promo is null and exists(
          select from public.student_roster_extra x where x.reg_no_norm=r.reg_no_norm
            and x.academic_year=v_year and x.spec=v_batch.spec and x.level=v_batch.level)),
      protected=r.promo is distinct from v_batch.promo or (r.promo is not null and r.spec<>v_batch.spec)
    from public.student_roster r where i.reg_no_norm=r.reg_no_norm;
    update pg_temp._sr_input i set protected=true from public.student_accounts a
      where i.reg_no_norm=a.reg_no_norm and not i.known and a.status='approved'
        and (a.promo is distinct from v_batch.promo or (a.promo is not null and a.spec<>v_batch.spec));
    select count(*) filter(where listed),count(*) filter(where protected),count(*) filter(where not known and not protected)
      into v_existing,v_protected,v_new from pg_temp._sr_input;
    v_added:=v_count-v_existing-v_protected;
    -- Only new registrations in this group participate. Never rebuild a whole
    -- specialization or clear account fields when a number is absent from a file.
    create temporary table _sr_levels(
      reg_no_norm text not null,spec text not null,level text not null,primary key(reg_no_norm,spec,level)
    ) on commit drop;
    insert into pg_temp._sr_levels
      select reg_no_norm,v_batch.spec,v_batch.level from pg_temp._sr_input where not listed and not protected;
    if v_batch.promo is null then
      insert into pg_temp._sr_levels
        select r.reg_no_norm,r.spec,r.level from public.student_roster r join pg_temp._sr_input i using(reg_no_norm)
          where not i.listed and not i.protected and r.promo is null
        union all
        select x.reg_no_norm,x.spec,x.level from public.student_roster_extra x join pg_temp._sr_input i using(reg_no_norm)
          where not i.listed and not i.protected and x.academic_year=v_year
        union all
        select a.reg_no_norm,s.spec,s.level from public.student_accounts a join pg_temp._sr_input i using(reg_no_norm)
          cross join lateral public.community_account_scopes(a.id) s
          where not i.listed and not i.protected and not i.known and a.status='approved' and a.promo is null
            and a.source='manual' and coalesce(a.level_year,v_year)=v_year
        on conflict do nothing;
    end if;
    insert into public.student_roster as old(spec,level,promo,academic_year,full_name,name_norm,reg_no,reg_no_norm)
      select distinct on (l.reg_no_norm) l.spec,l.level,v_batch.promo,v_year,
             i.full_name,i.name_norm,i.reg_no,i.reg_no_norm
        from pg_temp._sr_levels l join pg_temp._sr_input i using(reg_no_norm)
        order by l.reg_no_norm,public.student_level_rank(l.level) desc,l.spec
      on conflict(reg_no_norm) do update set spec=excluded.spec,level=excluded.level,
         academic_year=excluded.academic_year,updated_at=now()
        where old.promo is null and excluded.promo is null
          and public.student_level_rank(excluded.level)>public.student_level_rank(old.level);
    insert into public.student_roster_extra(reg_no_norm,spec,level,academic_year)
      select l.reg_no_norm,l.spec,l.level,v_year from pg_temp._sr_levels l join public.student_roster r using(reg_no_norm)
        where r.promo is null and (l.spec,l.level) is distinct from (r.spec,r.level)
      on conflict do nothing;
    get diagnostics v_extras = row_count;

    update public.student_accounts ac set spec=r.spec,level=r.level,promo=r.promo
      from public.student_roster r join pg_temp._sr_input i using(reg_no_norm)
      where not i.listed and not i.protected and ac.reg_no_norm=r.reg_no_norm and ac.status='approved'
        and (ac.spec,ac.level,ac.promo) is distinct from (r.spec,r.level,r.promo);
    update public.student_accounts ac set status='approved',source='roster',spec=r.spec,level=r.level,promo=r.promo,
        level_year=v_year,full_name=r.full_name,decided_at=now()
      from public.student_roster r join pg_temp._sr_input i using(reg_no_norm)
      where not i.protected and ac.reg_no_norm=r.reg_no_norm and ac.status='pending'
        and public.student_names_match(ac.name_norm,r.name_norm) and public.student_names_match(i.name_norm,r.name_norm);
    get diagnostics v_auto = row_count;
    insert into public.student_account_enrollments as old(account,spec,level,academic_year)
      select ac.id,l.spec,l.level,v_year from public.student_accounts ac join pg_temp._sr_levels l using(reg_no_norm)
       where ac.status='approved' and ac.promo is null
      on conflict(account,spec,level) do update set academic_year=excluded.academic_year
        where old.academic_year<>excluded.academic_year;

    delete from public.student_roster_import_rows where batch_id=v_id;
    update public.student_roster_import_batches set status='completed',completed_at=now(),
      result=jsonb_build_object('mode','append','replaced_students',0,'imported_students',v_count,
        'added_students',v_added,'new_numbers',v_new,'existing_students',v_existing,'protected_students',v_protected,
        'extra_levels',v_extras,'auto_approved',v_auto,'duplicates_ignored',v_duplicates,
        'dual_students',(select count(*) from pg_temp._sr_input i join public.student_roster r using(reg_no_norm)
            where not i.protected and r.promo is null and exists(
              select from public.student_roster_extra x where x.reg_no_norm=r.reg_no_norm
                and x.academic_year=v_year and x.level<>r.level)))
      where id=v_id returning * into v_batch;
    drop table pg_temp._sr_levels,pg_temp._sr_input;
    return v_batch.result;
  end if;
  raise exception 'unknown_action';
end $$;
revoke all on function public.student_roster_replace_admin(text,jsonb) from public,anon;
grant execute on function public.student_roster_replace_admin(text,jsonb) to authenticated;

-- The single-group RPC now cleans up its own working tables. All groups still
-- finish in the same transaction and a failed group rolls back earlier additions.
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
 -- Keep the origin of every name, even if another group has the same
 -- number. Examine the complete set before any group is committed.
 perform 1 from public.student_roster_import_batches where id=any(p_uploads)
    and created_by=auth.uid() order by spec,level for update;
 perform pg_advisory_xact_lock(hashtext('student-roster-import-finish'));
 item:=public.student_roster_conflicts(p_uploads);
 if item is not null then return item; end if;
 for b in select * from public.student_roster_import_batches
          where id=any(p_uploads) and created_by=auth.uid() order by spec,level for update
 loop
  item:=public.student_roster_replace_admin('finish',jsonb_build_object('upload_id',b.id));
  if item ? 'error' then raise exception '%',item->>'error'; end if;
  results:=results||jsonb_build_array(item||jsonb_build_object('spec',b.spec,'level',b.level));
 end loop;
 if jsonb_array_length(results)<>cardinality(p_uploads) then raise exception 'incomplete_upload'; end if;
 return results;
end $$;
revoke all on function public.student_roster_finish_levels(uuid[]) from public,anon;
grant execute on function public.student_roster_finish_levels(uuid[]) to authenticated;

-- Older builds also expose student_admin('import'). Use the same level
-- and name checks there, retaining its permissions and all unrelated actions.
do $migration$
declare
 src text:=pg_get_functiondef('public.student_admin(text,jsonb)'::regprocedure);
 anchor text:='v_rank := public.student_level_rank(v_level) + case when v_promo is not null then 10 else 0 end;';
begin
 if strpos(src,'student_roster_conflicts(')=0 then
  if strpos(src,anchor)=0 then raise exception 'unexpected student import function'; end if;
  src:=replace(src,anchor,$guard$
    perform pg_advisory_xact_lock(hashtext('student-roster-import-finish'));
    r:=public.student_roster_conflicts('{}'::uuid[],jsonb_build_object(
        'spec',v_spec,'level',v_level,'promo',v_promo,'rows',coalesce(a->'rows','[]'::jsonb)));
    if r is not null then return r; end if;
    $guard$||anchor);
  execute src;
 end if;
end $migration$;
notify pgrst,'reload schema';
commit;
