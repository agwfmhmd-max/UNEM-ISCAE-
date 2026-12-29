-- Public success-statistics publication is stored separately from student-level rows.
-- Only the main administrator can publish/change settings; anonymous visitors can read
-- the aggregate snapshot only while it is enabled.
create table if not exists public.success_statistics_publication (
  id smallint primary key default 1 check (id = 1),
  enabled boolean not null default false,
  allow_downloads boolean not null default false,
  payload jsonb not null default '{"version":1,"groups":[]}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  constraint success_statistics_publication_payload_object check (jsonb_typeof(payload) = 'object')
);

alter table public.success_statistics_publication enable row level security;

revoke all on table public.success_statistics_publication from public, anon, authenticated;
grant select on table public.success_statistics_publication to anon, authenticated;
grant insert, update on table public.success_statistics_publication to authenticated;

drop policy if exists success_statistics_publication_visible_or_main_admin_read on public.success_statistics_publication;
create policy success_statistics_publication_visible_or_main_admin_read
  on public.success_statistics_publication
  for select
  to anon, authenticated
  using (
    enabled = true
    or lower(coalesce(auth.jwt() ->> 'email', '')) = 'agwfmhmd@gmail.com'
  );

drop policy if exists success_statistics_publication_main_admin_insert on public.success_statistics_publication;
create policy success_statistics_publication_main_admin_insert
  on public.success_statistics_publication
  for insert
  to authenticated
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) = 'agwfmhmd@gmail.com');

drop policy if exists success_statistics_publication_main_admin_update on public.success_statistics_publication;
create policy success_statistics_publication_main_admin_update
  on public.success_statistics_publication
  for update
  to authenticated
  using (lower(coalesce(auth.jwt() ->> 'email', '')) = 'agwfmhmd@gmail.com')
  with check (lower(coalesce(auth.jwt() ->> 'email', '')) = 'agwfmhmd@gmail.com');
