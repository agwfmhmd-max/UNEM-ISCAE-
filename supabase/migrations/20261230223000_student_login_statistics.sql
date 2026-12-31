-- Apply on the platform DB only. No changes to student_gate, sessions or existing records.
begin;
create table if not exists public.student_login_events (
  id bigint generated always as identity primary key,
  account uuid not null references public.student_accounts(id) on delete cascade,
  signed_in_at timestamptz not null default clock_timestamp(),
  scopes jsonb not null check (jsonb_typeof(scopes)='array' and jsonb_array_length(scopes)>0)
);
alter table public.student_login_events enable row level security;
revoke all on public.student_login_events from public, anon, authenticated;
revoke all on sequence public.student_login_events_id_seq from public, anon, authenticated;
create index if not exists student_login_events_time_idx on public.student_login_events (signed_in_at desc, id desc);
create index if not exists student_login_events_scope_idx on public.student_login_events using gin (scopes jsonb_path_ops);
create index if not exists student_login_events_account_idx on public.student_login_events (account,signed_in_at desc);

-- Only a successful login/create binds a device. ON CONFLICT SET account is a new
-- sign-in even for the same device. The status heartbeat sets last_seen only.
-- Run with the invoking gate's permissions. Never store device or session identifiers.
create or replace function public.record_student_sign_in() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.student_login_events(account,scopes)
    select a.id, coalesce((
      select jsonb_agg(jsonb_build_object('spec',s.spec,'level',s.level)
                      order by (a.level=s.level and a.spec=s.spec) desc,s.spec,s.level)
        from public.community_account_scopes(a.id) s
    ),jsonb_build_array(jsonb_build_object('spec',coalesce(a.spec,''),'level',
        case when a.promo is not null then 'Sortants · Promo '||a.promo else coalesce(a.level,'') end)))
    from public.student_accounts a where a.id=new.account and a.status='approved';
  return new;
exception when others then
  -- Accounting must not block students if the reporting table becomes unavailable.
  raise warning 'Could not record student sign-in (%)', sqlstate;
  return new;
end $$;
revoke all on function public.record_student_sign_in() from public, anon, authenticated;
drop trigger if exists student_login_event on public.student_devices;
create trigger student_login_event after insert or update of account on public.student_devices
  for each row execute function public.record_student_sign_in();

-- Inclusive days and minute filters in Nouakchott. Each subsequent page is a
-- keyset lookup, without re-running the summary or exposing account identifiers.
create or replace function public.admin_student_logins(
  p_start date, p_end date, p_from time default '00:00', p_to time default '23:59',
  p_spec text default null, p_level text default null, p_search text default null,
  p_before_at timestamptz default null, p_before_id bigint default null
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q text := lower(btrim(coalesce(p_search,'')));
  zone_name constant text := 'Africa/Nouakchott';
  result jsonb;
begin
  if auth.uid() is null or public.has_role(auth.uid(),'admin'::public.app_role) is not true then
    raise exception 'forbidden' using errcode='42501';
  end if;
  if p_start is null or p_end is null or not isfinite(p_start) or not isfinite(p_end)
     or p_start > p_end or p_end-p_start > 92
     or p_from is null or p_to is null or p_from>p_to or p_to>time '23:59'
     or extract(second from p_from)<>0 or extract(second from p_to)<>0
     or length(q)>80 or length(p_spec)>60 or length(p_level)>30
     or (p_before_at is null)<>(p_before_id is null) then
    raise exception 'invalid_filters' using errcode='22023';
  end if;

  -- A single event can belong to two exact (spec,level) pairs. Count it
  -- once across the whole report and once in each matching breakdown.
  with filtered as not materialized (
    select e.id, e.account, e.signed_in_at, e.scopes,
           e.signed_in_at at time zone zone_name as local_at
    from public.student_login_events e
    where e.signed_in_at >= (p_start::timestamp at time zone zone_name)
      and e.signed_in_at < ((p_end+1)::timestamp at time zone zone_name)
      and (p_spec is null and p_level is null
           or e.scopes @> jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('spec',p_spec,'level',nullif(p_level,'Sortants')))))
      and (p_level is distinct from 'Sortants' or e.scopes#>>'{0,level}' like 'Sortants · Promo %')
      and (p_from=time '00:00' and p_to=time '23:59'
           or date_trunc('minute',e.signed_in_at at time zone zone_name)::time between p_from and p_to)
      and (q='' or exists (
        select 1 from public.student_accounts a where a.id=e.account and
          (strpos(lower(a.full_name),q)>0 or strpos(lower(a.reg_no),q)>0)
      ))
  ), totals as (
    select grouping(local_at::date,extract(hour from local_at),spec,level) as bucket,
           local_at::date as day, extract(hour from local_at)::int as hour, spec, level,
           count(distinct id) as visits, count(distinct account) as students
    from filtered cross join lateral jsonb_to_recordset(scopes) as s(spec text, level text)
    where p_before_at is null and (p_spec is null or s.spec=p_spec)
      and (p_level is null or s.level=p_level or (p_level='Sortants' and s.level like 'Sortants · Promo %'))
    group by grouping sets ((),(local_at::date),(extract(hour from local_at)),(spec,level))
  ), chunk as materialized (
    select id,account,signed_in_at,scopes from filtered
    where p_before_at is null or (signed_in_at,id)<(p_before_at,p_before_id)
    order by signed_in_at desc,id desc limit 26
  ), entries as (
    select a.full_name as name,a.reg_no as reg,c.signed_in_at as at,c.scopes,c.id
    from (select * from chunk order by signed_in_at desc,id desc limit 25) c
    join public.student_accounts a on a.id=c.account
  )
  select jsonb_build_object(
    'summary',case when p_before_at is null then
       (select jsonb_build_object(
         'visits',max(visits) filter(where bucket=15),
         'students',max(students) filter(where bucket=15),
         'days',coalesce(jsonb_agg(jsonb_build_object('day',day,'visits',visits,'students',students)
                        order by day) filter(where bucket=7),'[]'::jsonb),
         'hours',coalesce(jsonb_agg(jsonb_build_object('hour',hour,'visits',visits,'students',students)
                         order by hour) filter(where bucket=11),'[]'::jsonb),
         'groups',coalesce(jsonb_agg(jsonb_build_object('spec',spec,'level',level,'visits',visits,'students',students)
                          order by visits desc,spec,level) filter(where bucket=12),'[]'::jsonb)
       ) from totals) end,
    'rows',coalesce((select jsonb_agg(to_jsonb(r)-'id' order by r.at desc,r.id desc) from entries r),'[]'::jsonb),
    'next',case when (select count(*) from chunk)>25 then
       (select jsonb_build_object('at',at,'id',id::text) from entries order by at,id limit 1) end
  ) into result;
  return result;
end $$;
revoke all on function public.admin_student_logins(date,date,time,time,text,text,text,timestamptz,bigint) from public,anon,authenticated;
grant execute on function public.admin_student_logins(date,date,time,time,text,text,text,timestamptz,bigint) to authenticated;
notify pgrst, 'reload schema';
commit;
