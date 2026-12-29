-- Forward migration for the platform project only. Existing roles and grants stay in place.
create schema if not exists unem_private;
revoke all on schema unem_private from public,anon;
grant usage on schema unem_private to authenticated;
alter table public.supervisor_permissions add column if not exists suspended boolean not null default false;
alter table public.supervisor_permissions add column if not exists updated_at timestamptz default now();
alter table public.supervisor_permissions add column if not exists upload_files boolean not null default false;
alter table public.supervisor_permissions add column if not exists delete_files boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_file_order boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_document_types boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_whatsapp boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_announcements boolean not null default false;
alter table public.supervisor_permissions add column if not exists send_notifications boolean not null default false;
alter table public.supervisor_permissions add column if not exists view_analytics boolean not null default false;
alter table public.supervisor_permissions add column if not exists view_student_registrations boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_students boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_schedules boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_curriculum_subjects boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_platform_settings boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_results boolean not null default false;
alter table public.supervisor_permissions add column if not exists moderate_community boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_cards boolean not null default false;
alter table public.supervisor_permissions add column if not exists view_free_rooms boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_community boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_registrations boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_supervisors boolean not null default false;
alter table public.supervisor_permissions add column if not exists view_audit boolean not null default false;
alter table public.supervisor_permissions add column if not exists manage_automations boolean not null default false;

create table if not exists public.supervisor_events (
  id bigint generated always as identity primary key,
  actor uuid not null, subject_id uuid not null, occurred_at timestamptz not null default now(),
  action text not null, before_flags jsonb not null, after_flags jsonb not null
);
create index if not exists supervisor_events_recent on public.supervisor_events(occurred_at desc);
alter table public.supervisor_events enable row level security;
revoke all on public.supervisor_events from public,anon,authenticated;
grant select on public.supervisor_events to authenticated;
-- Only the narrowly scoped RPC can change the grant set.
revoke insert,update,delete on public.supervisor_permissions from public,anon,authenticated;

create or replace function unem_private.grant_keys() returns text[]
language sql immutable set search_path='' as $$ select array['upload_files','delete_files','manage_file_order','manage_document_types','manage_whatsapp','manage_announcements','send_notifications','view_analytics','view_student_registrations','manage_students','manage_schedules','manage_curriculum_subjects','manage_platform_settings','manage_results','moderate_community','manage_cards','view_free_rooms','manage_community','manage_registrations','manage_supervisors','view_audit','manage_automations']::text[] $$;
revoke all on function unem_private.grant_keys() from public,anon;
grant execute on function unem_private.grant_keys() to authenticated;

create or replace function unem_private.permissions_for_caller() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare v jsonb; root boolean;
begin
 if auth.uid() is null then return '{}'::jsonb; end if;
 root:=coalesce(public.has_role(auth.uid(),'admin'),false);
 if not root then
   select to_jsonb(s) into v from public.supervisor_permissions s
   join auth.users u on u.id=auth.uid() and lower(u.email)=lower(s.email)
   where not s.suspended;
   if v is null then return '{}'::jsonb; end if;
 end if;
 return (select jsonb_object_agg(k,root or coalesce((v->>k)::boolean,false))
   from unnest(unem_private.grant_keys()) as k);
end $$;
revoke all on function unem_private.permissions_for_caller() from public,anon;
grant execute on function unem_private.permissions_for_caller() to authenticated;
create or replace function public.get_my_supervisor_permissions() returns jsonb
language sql stable security invoker set search_path='' as $$select unem_private.permissions_for_caller()$$;
create or replace function public.has_supervisor_permission(p_permission text) returns boolean
language sql stable security invoker set search_path='' as $$
 select coalesce((unem_private.permissions_for_caller()->>p_permission)::boolean,false)
$$;
revoke all on function public.get_my_supervisor_permissions(),public.has_supervisor_permission(text) from public,anon;
grant execute on function public.get_my_supervisor_permissions(),public.has_supervisor_permission(text) to authenticated;
drop policy if exists supervisor_events_read on public.supervisor_events;
create policy supervisor_events_read on public.supervisor_events for select to authenticated using ((select public.has_supervisor_permission('view_audit')));
drop policy if exists supervisor_directory_read on public.supervisor_permissions;
create policy supervisor_directory_read on public.supervisor_permissions for select to authenticated using ((select public.has_supervisor_permission('manage_supervisors')));

create or replace function unem_private.save_supervisor(p_email text,p_grants jsonb,p_suspend boolean,p_expected timestamptz)
returns timestamptz language plpgsql security definer set search_path='' as $$
declare
 actor_id uuid:=auth.uid(); recipient uuid; v_email text:=lower(btrim(p_email));
 allowed jsonb; old_row jsonb; new_row jsonb; k text; prev timestamptz;
 is_root boolean;
begin
 if actor_id is null or p_grants is null or jsonb_typeof(p_grants)<>'object' or p_suspend is null then raise exception 'invalid_request'; end if;
 -- Serialize grant modifications, including a concurrent revocation of the caller.
 perform pg_advisory_xact_lock(1849074721);
 allowed:=unem_private.permissions_for_caller();
 if not coalesce((allowed->>'manage_supervisors')::boolean,false) then raise exception 'forbidden'; end if;
 is_root:=public.has_role(actor_id,'admin');
 select id into recipient from auth.users where lower(email)=v_email and email_confirmed_at is not null;
 if recipient is null then raise exception 'account_not_confirmed'; end if;
 if recipient=actor_id or v_email='agwfmhmd@gmail.com' or public.has_role(recipient,'admin')
     or public.has_role(recipient,'uploader') then raise exception 'protected_role'; end if;
 select to_jsonb(s),s.updated_at into old_row,prev from public.supervisor_permissions s where lower(s.email)=v_email for update;
 if p_expected is distinct from prev then raise exception 'stale_permissions'; end if;
 if not is_root and coalesce((old_row->>'manage_supervisors')::boolean,false) then raise exception 'protected_role'; end if;
 if exists(select from jsonb_each(p_grants) e where not e.key=any(unem_private.grant_keys()) or jsonb_typeof(e.value)<>'boolean') then raise exception 'invalid_grant'; end if;
 foreach k in array unem_private.grant_keys() loop
  if not is_root and (coalesce((p_grants->>k)::boolean,false) or coalesce((old_row->>k)::boolean,false))
     and (k='manage_supervisors' or not coalesce((allowed->>k)::boolean,false)) then raise exception 'forbidden'; end if;
 end loop;
 -- Suspension clears effective rights even for older clients that read individual columns.
 if p_suspend then p_grants:='{}'; end if;
 insert into public.supervisor_permissions as sp(email,suspended,updated_at,
    upload_files, delete_files, manage_file_order, manage_document_types, manage_whatsapp, manage_announcements, send_notifications, view_analytics, view_student_registrations, manage_students, manage_schedules, manage_curriculum_subjects, manage_platform_settings, manage_results, moderate_community, manage_cards, view_free_rooms, manage_community, manage_registrations, manage_supervisors, view_audit, manage_automations)
 values(v_email,p_suspend,clock_timestamp(),
    coalesce((p_grants->>'upload_files')::boolean,false),
    coalesce((p_grants->>'delete_files')::boolean,false),
    coalesce((p_grants->>'manage_file_order')::boolean,false),
    coalesce((p_grants->>'manage_document_types')::boolean,false),
    coalesce((p_grants->>'manage_whatsapp')::boolean,false),
    coalesce((p_grants->>'manage_announcements')::boolean,false),
    coalesce((p_grants->>'send_notifications')::boolean,false),
    coalesce((p_grants->>'view_analytics')::boolean,false),
    coalesce((p_grants->>'view_student_registrations')::boolean,false),
    coalesce((p_grants->>'manage_students')::boolean,false),
    coalesce((p_grants->>'manage_schedules')::boolean,false),
    coalesce((p_grants->>'manage_curriculum_subjects')::boolean,false),
    coalesce((p_grants->>'manage_platform_settings')::boolean,false),
    coalesce((p_grants->>'manage_results')::boolean,false),
    coalesce((p_grants->>'moderate_community')::boolean,false),
    coalesce((p_grants->>'manage_cards')::boolean,false),
    coalesce((p_grants->>'view_free_rooms')::boolean,false),
    coalesce((p_grants->>'manage_community')::boolean,false),
    coalesce((p_grants->>'manage_registrations')::boolean,false),
    coalesce((p_grants->>'manage_supervisors')::boolean,false),
    coalesce((p_grants->>'view_audit')::boolean,false),
    coalesce((p_grants->>'manage_automations')::boolean,false))
 on conflict(email) do update set suspended=excluded.suspended,updated_at=excluded.updated_at,
    upload_files=excluded.upload_files,
    delete_files=excluded.delete_files,
    manage_file_order=excluded.manage_file_order,
    manage_document_types=excluded.manage_document_types,
    manage_whatsapp=excluded.manage_whatsapp,
    manage_announcements=excluded.manage_announcements,
    send_notifications=excluded.send_notifications,
    view_analytics=excluded.view_analytics,
    view_student_registrations=excluded.view_student_registrations,
    manage_students=excluded.manage_students,
    manage_schedules=excluded.manage_schedules,
    manage_curriculum_subjects=excluded.manage_curriculum_subjects,
    manage_platform_settings=excluded.manage_platform_settings,
    manage_results=excluded.manage_results,
    moderate_community=excluded.moderate_community,
    manage_cards=excluded.manage_cards,
    view_free_rooms=excluded.view_free_rooms,
    manage_community=excluded.manage_community,
    manage_registrations=excluded.manage_registrations,
    manage_supervisors=excluded.manage_supervisors,
    view_audit=excluded.view_audit,
    manage_automations=excluded.manage_automations
 returning to_jsonb(sp) into new_row;
 insert into public.supervisor_events(actor,subject_id,action,before_flags,after_flags)
 values(actor_id,recipient,case when p_suspend then 'suspend' when old_row is null then 'grant'
     when (old_row->>'suspended')::boolean then 'reactivate' else 'change' end,
     coalesce(old_row,'{}')-'email'-'updated_at',new_row-'email'-'updated_at');
 return (new_row->>'updated_at')::timestamptz;
end $$;
revoke all on function unem_private.save_supervisor(text,jsonb,boolean,timestamptz) from public,anon;
grant execute on function unem_private.save_supervisor(text,jsonb,boolean,timestamptz) to authenticated;
create or replace function public.save_supervisor(p_email text,p_grants jsonb,p_suspend boolean,p_expected timestamptz)
returns timestamptz language sql security invoker set search_path='' as $$
 select unem_private.save_supervisor(p_email,p_grants,p_suspend,p_expected)
$$;
revoke all on function public.save_supervisor(text,jsonb,boolean,timestamptz) from public,anon;
grant execute on function public.save_supervisor(text,jsonb,boolean,timestamptz) to authenticated;

create or replace function unem_private.preserve_owner() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.role='admin' and exists(select 1 from auth.users where id=old.user_id and lower(email)='agwfmhmd@gmail.com') then
  if tg_op='DELETE' or new.role is distinct from old.role or new.user_id is distinct from old.user_id then raise exception 'protected_role'; end if;
 end if;
 if tg_op='DELETE' then return old; end if;
 return new;
end $$;
revoke all on function unem_private.preserve_owner() from public,anon,authenticated;
drop trigger if exists preserve_unem_owner on public.user_roles;
create trigger preserve_unem_owner before delete or update on public.user_roles for each row execute function unem_private.preserve_owner();

create or replace function public.community_visibility_set(
  p_year int,
  p_show_at timestamptz,
  p_hide_at timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.has_supervisor_permission('manage_community') then
    raise exception 'forbidden';
  end if;
  if p_year is null or p_year < 2000 or p_year > 2200
    or (p_show_at is null and p_hide_at is null)
    or (p_show_at is not null and p_hide_at is not null and p_hide_at <= p_show_at) then
    raise exception 'bad_schedule';
  end if;

  insert into public.community_visibility_schedule(academic_year, show_at, hide_at, updated_at, updated_by)
  values (p_year, p_show_at, p_hide_at, now(), auth.uid())
  on conflict (academic_year) do update
    set show_at = excluded.show_at,
        hide_at = excluded.hide_at,
        updated_at = now(),
        updated_by = auth.uid();

  return public.community_visibility(p_year);
end;
$$;

-- Extend the installed routines in place so dated student import fixes survive.
-- Refuse to modify a different function body. No registration data rewritten.
do $migration$
declare
 src text;
 old_guard text := $x$if auth.uid() is null or not coalesce(public.has_role(auth.uid(),'admin'), false) then raise exception 'forbidden'; end if;$x$;
 new_guard text := $x$if auth.uid() is null or not (
  public.has_supervisor_permission('manage_students') or
  (p_action in ('list','stats','session_stats','roster_list') and
    (public.has_supervisor_permission('view_student_registrations') or public.has_supervisor_permission('manage_registrations')))
  ) then raise exception 'forbidden'; end if;$x$;
 old_settings text := $x$if not public.has_supervisor_permission('manage_platform_settings') then$x$;
 new_settings text := $x$if not (public.has_supervisor_permission('manage_platform_settings') or public.has_supervisor_permission('manage_registrations')) then$x$;
begin
 src:=pg_get_functiondef('public.student_admin(text,jsonb)'::regprocedure);
 if strpos(src,old_guard)>0 then execute replace(src,old_guard,new_guard);
 elsif strpos(src,new_guard)=0 then raise exception 'Review installed version of student_admin before migration'; end if;
 src:=pg_get_functiondef('public.student_device_admin(text,jsonb)'::regprocedure);
 if strpos(src,old_settings)>0 then execute replace(src,old_settings,new_settings);
 elsif strpos(src,new_settings)=0 then raise exception 'Review installed version of student_device_admin before migration'; end if;
end $migration$;

create or replace function public.membership_visibility_set(p_enabled boolean, p_show_at timestamptz, p_hide_at timestamptz) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_supervisor_permission('manage_cards') then raise exception 'forbidden'; end if;
  if p_show_at is not null and p_hide_at is not null and p_hide_at <= p_show_at then raise exception 'bad_schedule'; end if;
  update membership_visibility_schedule set enabled=coalesce(p_enabled,true),show_at=p_show_at,hide_at=p_hide_at,updated_at=now(),updated_by=auth.uid() where id=true;
  return public.membership_visibility();
end $$;

create or replace function public.student_membership_admin_set(p_regs text[], p_year int, p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r text; a public.student_accounts; out jsonb := '[]'::jsonb;
begin
  if auth.uid() is null or not public.has_supervisor_permission('manage_cards') then raise exception 'forbidden'; end if;
  if p_year < 2000 or p_year > 2200 or p_regs is null or coalesce(array_length(p_regs,1),0) > 3000 then raise exception 'bad_input'; end if;
  foreach r in array p_regs loop
    r := upper(btrim(coalesce(r,''))); continue when r='';
    select * into a from public.student_accounts where upper(reg_no)=r limit 1;
    if a.id is null then out := out || jsonb_build_array(jsonb_build_object('reg_no',r,'found',false,'reason','not_registered'));
    elsif a.status <> 'approved' then out := out || jsonb_build_array(jsonb_build_object('reg_no',a.reg_no,'found',true,'approved',false,'status',a.status,'enabled',coalesce(a.card_enabled,false),'reason','account_not_approved'));
    else
      update public.student_accounts set card_enabled=p_enabled, card_enabled_at=case when p_enabled then now() else null end,
        card_enabled_by=case when p_enabled then auth.uid() else null end, membership_year=case when p_enabled then p_year else membership_year end
        where id=a.id;
      out := out || jsonb_build_array(jsonb_build_object('reg_no',a.reg_no,'found',true,'approved',true,'full_name',a.full_name,'enabled',p_enabled));
    end if;
  end loop; return out;
end $$;
