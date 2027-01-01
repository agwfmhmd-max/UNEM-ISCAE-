-- One snapshot for the complete export, independent of the print list's 300-row cap.
begin;
-- A fresh build from the historical SQL omits manage_cards in the permission
-- allowlist. Leave the deployed implementation alone when it already knows it.
do $permissions$
declare
  src text:=pg_get_functiondef('public.has_supervisor_permission(text)'::regprocedure);
  anchor text:=$name$'manage_results','moderate_community'$name$;
begin
  if strpos(src,'manage_cards')=0 and strpos(src,anchor)>0 then
    execute replace(src,anchor,anchor||$name$,'manage_cards'$name$);
  end if;
end $permissions$;
create or replace function public.membership_admin_directory() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  school_year integer := public.community_academic_year();
  members jsonb;
begin
  perform public.student_card_admin_check();
  -- Use the same active accounts and grants as the membership dashboard.
  -- A grant can precede the account. Prefer the active account on overlap.
  with candidates as (
    select a.reg_no_norm, a.reg_no, a.full_name, a.spec, a.level, a.promo,
           a.card_enabled_at as joined_at, a.id as account_id, 0 as priority
      from public.student_accounts a
     where a.status='approved' and a.card_enabled
    union all
    select g.reg_no_norm, g.reg_no, coalesce(r.full_name,a.full_name),
           coalesce(r.spec,a.spec), coalesce(r.level,a.level), coalesce(r.promo,a.promo),
           g.enabled_at, a.id, 1
      from public.student_card_grants g
      left join public.student_roster r using(reg_no_norm)
      left join public.student_accounts a using(reg_no_norm)
  ), unique_members as (
    select distinct on (reg_no_norm) reg_no_norm, reg_no, full_name, spec, level, promo, account_id,
      min(joined_at) over (partition by reg_no_norm) as joined_at
    from candidates order by reg_no_norm, priority
  ), scopes as (
    select reg_no_norm, spec, level from unique_members
    union
    select m.reg_no_norm, e.spec, e.level
      from unique_members m join public.student_account_enrollments e on e.account=m.account_id
     where m.promo is null and e.academic_year=school_year
    union
    select m.reg_no_norm, x.spec, x.level
      from unique_members m join public.student_roster_extra x using(reg_no_norm)
     where m.promo is null and x.academic_year=school_year
  ), grouped as (
    select reg_no_norm, jsonb_agg(jsonb_build_object('spec',spec,'level',level) order by spec,level) as studies
    from scopes group by reg_no_norm
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'reg_no',m.reg_no,'full_name',m.full_name,'joined_at',m.joined_at,'studies',s.studies
  ) order by m.joined_at nulls last,m.reg_no_norm),'[]'::jsonb) into members
    from unique_members m join grouped s using(reg_no_norm);
  return members;
end $$;
revoke all on function public.membership_admin_directory() from public, anon, authenticated;
grant execute on function public.membership_admin_directory() to authenticated;
notify pgrst,'reload schema';
commit;
