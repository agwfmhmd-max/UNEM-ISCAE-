-- Separate additive imports from access to member identities and exports.
begin;
set local lock_timeout='3s';
alter table public.supervisor_permissions
  add column if not exists upload_memberships boolean not null default false,
  add column if not exists view_memberships boolean not null default false;

-- The standard editor is protected by owner-only RLS. Extend the audited editor
-- as well on installations using it, keeping its audit, locking and stale-write checks.
do $permissions$
declare fn regprocedure:=to_regprocedure('unem_private.grant_keys()'); src text;
begin
  if fn is not null then
    src:=pg_get_functiondef(fn);
    if strpos(src,'upload_memberships')=0 then
      src:=replace(src,'''manage_feedback'']','''manage_feedback'',''upload_memberships'',''view_memberships'']');
      if strpos(src,'view_memberships')=0 then raise exception 'unexpected grant catalogue'; end if;
      execute src;
    end if;
    src:=pg_get_functiondef('unem_private.save_supervisor(text,jsonb,boolean,timestamptz)'::regprocedure);
    if strpos(src,'upload_memberships')=0 then
      src:=replace(src,'manage_footer, manage_feedback)','manage_footer, manage_feedback, upload_memberships, view_memberships)');
      src:=replace(src,$a$coalesce((p_grants->>'manage_feedback')::boolean,false))$a$,
        $b$coalesce((p_grants->>'manage_feedback')::boolean,false),
        coalesce((p_grants->>'upload_memberships')::boolean,false),
        coalesce((p_grants->>'view_memberships')::boolean,false))$b$);
      src:=replace(src,'manage_feedback=excluded.manage_feedback',
        'manage_feedback=excluded.manage_feedback,upload_memberships=excluded.upload_memberships,view_memberships=excluded.view_memberships');
      src:=replace(src,$a$k='manage_supervisors' or$a$,
        $b$k in ('manage_supervisors','upload_memberships','view_memberships') or$b$);
      if strpos(src,'upload_memberships, view_memberships)')=0 or strpos(src,'excluded.view_memberships')=0
          or strpos(src,'p_grants->>''upload_memberships''')=0 or strpos(src,'''view_memberships'') or')=0
        then raise exception 'unexpected grant editor'; end if;
      execute src;
    end if;
  end if;
end $permissions$;

-- Full card managers keep their existing scope. A narrower grant never authorizes
-- moderation, publishing, card removal, or the other membership operation.
create or replace function public.membership_allowed(p_right text)
returns boolean language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and p_right in ('view_memberships','upload_memberships')
    and (coalesce(public.has_role(auth.uid(),'admin'),false) or exists(
      select from auth.users u join public.supervisor_permissions s on lower(s.email)=lower(u.email)
      where u.id=auth.uid() and u.email_confirmed_at is not null
        and not coalesce((to_jsonb(s)->>'suspended')::boolean,false)
        and (s.manage_cards or case p_right when 'view_memberships' then s.view_memberships
                                            when 'upload_memberships' then s.upload_memberships end)
    ))
$$;
revoke all on function public.membership_allowed(text) from public,anon,authenticated;

do $directory$
declare src text:=pg_get_functiondef('public.membership_admin_directory()'::regprocedure);
begin
  if strpos(src,'membership_allowed(''view_memberships'')')=0 then
    src:=replace(src,'perform public.student_card_admin_check();',
      $check$if public.membership_allowed('view_memberships') is not true then raise exception 'forbidden'; end if;$check$);
    if strpos(src,'membership_allowed(''view_memberships'')')=0 then raise exception 'unexpected directory guard'; end if;
    execute src;
  end if;
end $directory$;

-- One batch, no per-student response. Never overwrite an existing grant, card,
-- token or position in the membership list when an upload is repeated.
create or replace function public.membership_upload(p_regs text[],p_year integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  school_year integer:=public.community_academic_year();
  result jsonb;
begin
  if public.membership_allowed('upload_memberships') is not true then raise exception 'forbidden'; end if;
  if coalesce(cardinality(p_regs),0) not between 1 and 3000 or array_ndims(p_regs)<>1
      or exists(select from unnest(p_regs) t(v) where v is null or btrim(v) !~ '^[iI][0-9]{5}$')
    then raise exception 'bad_input'; end if;
  if p_year is not null and p_year<>school_year then
    if not coalesce(public.has_role(auth.uid(),'admin'),false) then raise exception 'forbidden'; end if;
    if p_year not between 2000 and 2200 then raise exception 'bad_input'; end if;
    school_year:=p_year;
  end if;
  with requested as materialized (
    select distinct lower(btrim(v)) reg_no_norm from unnest(p_regs) t(v)
  ), eligible as materialized (
    select r.reg_no_norm,r.reg_no,a.id,a.status
    from requested join public.student_roster r using(reg_no_norm)
    left join public.student_accounts a using(reg_no_norm)
    where a.id is null or a.status in ('approved','pending')
  ), activated as (
    update public.student_accounts a
      set card_enabled=true,card_enabled_at=now(),card_enabled_by=auth.uid(),membership_year=school_year,card_notified_at=null
      from eligible e where a.id=e.id and a.status='approved' and not coalesce(a.card_enabled,false)
    returning 1
  ), reserved as (
    insert into public.student_card_grants(reg_no_norm,reg_no,enabled_at,enabled_by)
      select e.reg_no_norm,e.reg_no,now(),auth.uid() from eligible e
      where e.id is null or e.status='pending'
    on conflict(reg_no_norm) do nothing returning 1
  )
  select jsonb_build_object('received',(select count(*) from requested),'matched',(select count(*) from eligible))
    into result;
  return result;
end $$;
revoke all on function public.membership_upload(text[],integer) from public,anon,authenticated;
grant execute on function public.membership_upload(text[],integer) to authenticated;
notify pgrst,'reload schema';
commit;
