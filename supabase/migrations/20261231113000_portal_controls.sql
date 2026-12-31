-- Version 2027 · apply after room_moderator_scopes. Keep all current grants by default.
begin;
alter table public.supervisor_permissions
  add column if not exists view_student_logins boolean not null default false,
  add column if not exists manage_room_scopes boolean not null default false,
  add column if not exists manage_footer boolean not null default false;

-- Shared subject groups are managed from the curriculum editor, not the upload form.
drop policy if exists curriculum_group_editor on public.shared_subject_groups;
create policy curriculum_group_editor on public.shared_subject_groups for all to authenticated
  using ((select public.has_supervisor_permission('manage_curriculum_subjects')))
  with check ((select public.has_supervisor_permission('manage_curriculum_subjects')));
drop policy if exists curriculum_member_editor on public.shared_subject_members;
create policy curriculum_member_editor on public.shared_subject_members for all to authenticated
  using ((select public.has_supervisor_permission('manage_curriculum_subjects')))
  with check ((select public.has_supervisor_permission('manage_curriculum_subjects')));

-- Extend the audited permission editor if installed. Older sites have an owner-only
-- editor backed by RLS and get_my_supervisor_permissions returns the complete row.
do $migration$
declare def text; fn regprocedure;
begin
  fn:=to_regprocedure('unem_private.grant_keys()');
  if fn is not null then
    def:=pg_get_functiondef(fn);
    if strpos(def,'view_student_logins')=0 then
      def:=replace(def,'''manage_automations'']','''manage_automations'',''view_student_logins'',''manage_room_scopes'',''manage_footer'']');
      if strpos(def,'manage_footer')=0 then raise exception 'unknown permission catalogue'; end if;
      execute def;
    end if;
    def:=pg_get_functiondef('unem_private.save_supervisor(text,jsonb,boolean,timestamptz)'::regprocedure);
    if strpos(def,'view_student_logins')=0 then
      def:=replace(def,'view_audit, manage_automations)','view_audit, manage_automations, view_student_logins, manage_room_scopes, manage_footer)');
      def:=replace(def,$old$coalesce((p_grants->>'manage_automations')::boolean,false))$old$,
        $new$coalesce((p_grants->>'manage_automations')::boolean,false),
          coalesce((p_grants->>'view_student_logins')::boolean,false),
          coalesce((p_grants->>'manage_room_scopes')::boolean,false),
          coalesce((p_grants->>'manage_footer')::boolean,false))$new$);
      def:=replace(def,'manage_automations=excluded.manage_automations',
        'manage_automations=excluded.manage_automations,view_student_logins=excluded.view_student_logins,
         manage_room_scopes=excluded.manage_room_scopes,manage_footer=excluded.manage_footer');
      if strpos(def,'manage_automations, view_student_logins')=0 or strpos(def,'excluded.manage_footer')=0
         or strpos(def,'p_grants->>''manage_footer''')=0 then raise exception 'unknown supervisor editor'; end if;
      execute def;
    end if;
  end if;
end $migration$;

-- Do not rely on browser role flags or editable user metadata.
create or replace function public.portal_allowed(p_right text) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and p_right in ('view_student_logins','manage_room_scopes','manage_footer','send_notifications')
    and (coalesce(public.has_role(auth.uid(),'admin'),false) or exists(
      select 1 from auth.users u join public.supervisor_permissions s on lower(s.email)=lower(u.email)
       where u.id=auth.uid() and u.email_confirmed_at is not null
       and coalesce((to_jsonb(s)->>'suspended')::boolean,false)=false and (to_jsonb(s)->>p_right)::boolean));
$$;
revoke all on function public.portal_allowed(text) from public,anon;
grant execute on function public.portal_allowed(text) to authenticated;

do $guards$
declare fn regprocedure; k text; def text;
begin
  for fn,k in select * from (values
   ('public.admin_student_logins(date,date,time,time,text,text,text,timestamptz,bigint)'::regprocedure,'view_student_logins'),
   ('public.admin_room_scopes(text,text,text,uuid)'::regprocedure,'manage_room_scopes')) v loop
    def:=pg_get_functiondef(fn);
    if strpos(def,'public.portal_allowed(')=0 then
      def:=replace(def,'public.has_role(auth.uid(),''admin''::public.app_role) is not true then',
        format('public.portal_allowed(%L) is not true then',k));
      if strpos(def,'public.portal_allowed(')=0 then raise exception 'unexpected access guard'; end if;
      execute def;
    end if;
  end loop;
end $guards$;

create table if not exists public.portal_footer(
  singleton boolean primary key default true check(singleton),
  mode text not null check(mode in ('name','whatsapp','link')),
  value text not null default ''
);
alter table public.portal_footer enable row level security;
revoke all on public.portal_footer from public,anon,authenticated;
insert into public.portal_footer(mode) values('name') on conflict do nothing;
create or replace function public.mda_footer() returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('mode',mode,'value',value) from public.portal_footer where singleton
$$;
create or replace function public.save_mda_footer(p_mode text,p_value text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v text:=btrim(coalesce(p_value,''));
begin
  if public.portal_allowed('manage_footer') is not true then raise exception 'forbidden' using errcode='42501'; end if;
  if p_mode='name' then v:='';
  elsif p_mode='whatsapp' and v ~ '^\+?[1-9][0-9]{7,14}$' then v:=ltrim(v,'+');
  elsif p_mode='link' and length(v)<=2048 and v ~ '^https://[a-zA-Z0-9.-]+(:[0-9]{1,5})?([/?#][^[:space:]\\]*)?$' then null;
  else raise exception 'invalid_destination'; end if;
  update public.portal_footer set mode=p_mode,value=v where singleton;
  return jsonb_build_object('mode',p_mode,'value',v);
end $$;
revoke all on function public.mda_footer(),public.save_mda_footer(text,text) from public,anon,authenticated;
grant execute on function public.mda_footer() to anon,authenticated;
grant execute on function public.save_mda_footer(text,text) to authenticated;

-- The active device and session identify the student. No client-supplied registration number.
create or replace function public.portal_account(p_token text,p_session uuid) returns uuid
language sql stable security definer set search_path='' as $$
  select a.id from public.student_devices d join public.student_accounts a on a.id=d.account
  join public.student_sessions s on s.device_hash=d.token_hash and s.account=a.id
  where length(p_token) between 30 and 256 and d.token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')
    and a.status='approved' and s.session_id=p_session and s.logout_at is null
    and not exists(select 1 from public.student_device_bans b where b.active and b.device_hash=d.token_hash)
$$;
revoke all on function public.portal_account(text,uuid) from public,anon,authenticated;

create or replace function public.student_space_photo(p_token text,p_session uuid,p_image text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare a public.student_accounts%rowtype; photo text;
begin
  select * into a from public.student_accounts where id=public.portal_account(p_token,p_session);
  if a.id is null then raise exception 'invalid_session' using errcode='42501'; end if;
  if p_image is not null then
    if length(p_image)>120000 or (p_image<>'' and
      (p_image !~ '^data:image/jpeg;base64,/9j/[a-zA-Z0-9+/]+={0,2}$' or
       right(encode(decode(substr(p_image,24),'base64'),'hex'),4)<>'ffd9')) then raise exception 'bad_avatar'; end if;
    insert into public.community_profiles(token_hash,account,name,spec,level)
     values(encode(sha256(convert_to('acct:'||a.id::text,'UTF8')),'hex'),a.id,left(a.full_name,80),a.spec,a.level)
     on conflict do nothing;
    update public.community_profiles set avatar_data=nullif(p_image,'') where account=a.id and not coalesce(banned,false);
    if not found then raise exception 'forbidden' using errcode='42501'; end if;
  end if;
  select avatar_data into photo from public.community_profiles where account=a.id;
  return jsonb_build_object('reg',a.reg_no,'avatar_data',photo);
end $$;
revoke all on function public.student_space_photo(text,uuid,text) from public;
grant execute on function public.student_space_photo(text,uuid,text) to anon,authenticated;

-- A normal tab close ends a session but keeps the registered device. Explicit logout,
-- device removal or account change revokes the targeted delivery binding.
create table if not exists public.portal_push_devices(
  channel text not null check(channel in ('web','android')), subscription uuid not null,
  account uuid not null references public.student_accounts(id) on delete cascade,
  device_hash text not null references public.student_devices(token_hash) on delete cascade,
  primary key(channel,subscription)
);
alter table public.portal_push_devices enable row level security;
revoke all on public.portal_push_devices from public,anon,authenticated;
create index if not exists portal_push_owner on public.portal_push_devices(account);
create index if not exists portal_push_device on public.portal_push_devices(device_hash);
alter table public.push_notifications_log add column if not exists audience_spec text,add column if not exists audience_level text;
create or replace function public.portal_bind_push(p_token text,p_session uuid,p_channel text,p_address text) returns boolean
language plpgsql security definer set search_path='' as $$
declare a uuid:=public.portal_account(p_token,p_session); sub uuid;
begin
  if a is null or p_address is null or length(p_address)>4096 then return false; end if;
  if p_channel='web' then select id into sub from public.push_subscriptions where endpoint=p_address;
  elsif p_channel='android' then select id into sub from public.fcm_tokens where token=p_address and platform='android' and app_id='mr.unem.iscae';
  end if;
  if sub is null then return false; end if;
  insert into public.portal_push_devices as d(channel,subscription,account,device_hash)
    values(p_channel,sub,a,encode(sha256(convert_to(p_token,'UTF8')),'hex'))
  on conflict(channel,subscription) do update set account=excluded.account,device_hash=excluded.device_hash
    where d.account<>excluded.account or d.device_hash<>excluded.device_hash;
  return true;
end $$;
revoke all on function public.portal_bind_push(text,uuid,text,text) from public;
grant execute on function public.portal_bind_push(text,uuid,text,text) to anon,authenticated;

-- One row per subscription, matching BOTH fields on the SAME current enrollment.
create or replace function public.portal_push_batch(p_channel text,p_spec text,p_level text,p_after uuid default null)
returns setof jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if public.portal_allowed('send_notifications') is not true then raise exception 'forbidden' using errcode='42501'; end if;
  if p_channel is null or p_channel not in ('web','android')
     or (p_spec is not null and p_spec not in ('BA','FC','IG','GRH','TCM','SAE','MASTER_FC','MASTER_IG'))
     or (p_level is not null and p_level not in ('L1','L2','L3','M1','M2'))
    then raise exception 'invalid_target'; end if;
  return query with devices as (
    select w.id,jsonb_build_object('id',w.id,'endpoint',w.endpoint,'p256dh',w.p256dh,'auth',w.auth) as payload
      from public.push_subscriptions w where p_channel='web' and w.id>coalesce(p_after,'00000000-0000-0000-0000-000000000000'::uuid)
    union all
    select f.id,jsonb_build_object('id',f.id,'token',f.token)
      from public.fcm_tokens f where p_channel='android' and f.platform='android' and f.app_id='mr.unem.iscae'
       and f.id>coalesce(p_after,'00000000-0000-0000-0000-000000000000'::uuid))
   select x.payload from devices x where (p_spec is null and p_level is null)
    or exists(select 1 from public.portal_push_devices b
      join public.student_devices d on d.token_hash=b.device_hash and d.account=b.account
      join public.student_accounts a on a.id=b.account and a.status='approved'
      where b.channel=p_channel and b.subscription=x.id
       and not exists(select 1 from public.student_device_bans z where z.active and z.device_hash=b.device_hash)
       and exists(select 1 from public.community_account_scopes(b.account) s
        where (p_spec is null or p_spec=s.spec) and (p_level is null or p_level=s.level)))
   order by x.id limit 500;
end $$;
revoke all on function public.portal_push_batch(text,text,text,uuid) from public,anon;
grant execute on function public.portal_push_batch(text,text,text,uuid) to authenticated;
commit;
