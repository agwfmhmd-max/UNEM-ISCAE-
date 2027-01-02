-- Platform project only. No writes to student_results or marks.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('iscae-originals','iscae-originals',false,31457280,array['application/pdf'])
 on conflict(id) do nothing;
create table if not exists public.iscae_publications (
 digest text primary key check (digest ~ '^[a-f0-9]{64}$'),
 kind text not null check(kind in ('results','schedules')),
 source_url text not null check(source_url ~ '^https://www[.]iscae[.]mr/(storage/(avis|resultats)|sites/default/files)/[A-Za-z0-9_./%-]+[.]pdf$' and source_url not like '%..%'),
 notice_url text not null check(notice_url ~ '^https://www[.]iscae[.]mr/(avis|resultats)(/|$)'),
 academic_year text, track text, level text, semester text, group_name text, publication_date text,
 pages int not null check(pages between 1 and 250),
 state text default 'review' not null check(state in ('review','published','rejected')),
 reason text not null check(length(reason)<=100),
 detected_at timestamptz not null default now(),
 reviewed_by uuid, reviewed_at timestamptz,
 constraint valid_category check(state<>'published' or
   (academic_year is not null and academic_year ~ '^[0-9]{4}-[0-9]{4}$'
   and right(academic_year,4)::int=left(academic_year,4)::int+1
   and ((kind='schedules' and coalesce(level,'')='ALL' and coalesce(track,'')='ALL' and coalesce(semester,'')='ALL')
    or (track is not null and level is not null and semester is not null
    and ((track in ('BA','FC','FC-FP','DI','IG','IG-FP','RT','GRH','SAE','TCM') and level in ('L1','L2','L3'))
      or (track in ('M-FC','M-MPIAG') and level in ('M1','M2')))
    and ((level in ('L1','M1') and semester in ('S1','S2')) or (level in ('L2','M2') and semester in ('S3','S4'))
      or (level='L3' and semester in ('S5','S6')))))))
);
create index if not exists iscae_by_feed on public.iscae_publications(kind,state,detected_at desc);
create index if not exists iscae_by_url on public.iscae_publications(source_url,detected_at desc);
create table if not exists public.iscae_runs(
 id bigint generated always as identity primary key, ran_at timestamptz default now() not null,
 kind text not null check(kind in ('results','schedules')),
 outcome text not null check(outcome in ('ok','error','queued','processing','done')),
 details text not null check(length(details)<=160)
);
create index if not exists iscae_recent on public.iscae_runs(ran_at desc);
create unique index if not exists iscae_one_pending on public.iscae_runs(kind) where outcome='queued';
create table if not exists public.iscae_outbox (
 event_id text primary key, digest text references public.iscae_publications,
 kind text not null, event_type text not null, created_at timestamptz default now() not null,
 sent_at timestamptz, attempts int not null default 0
);
alter table public.iscae_publications enable row level security;
alter table public.iscae_runs enable row level security;
alter table public.iscae_outbox enable row level security;
revoke all on public.iscae_publications,public.iscae_runs,public.iscae_outbox from public,anon,authenticated;
grant select on public.iscae_publications, public.iscae_runs to authenticated;
grant all on public.iscae_publications,public.iscae_runs,public.iscae_outbox to service_role;
grant usage on sequence public.iscae_runs_id_seq to service_role;
drop policy if exists iscae_reviewers on public.iscae_publications;
create policy iscae_reviewers on public.iscae_publications for select to authenticated
 using ((select public.has_supervisor_permission('manage_automations')));
drop policy if exists iscae_logs on public.iscae_runs;
create policy iscae_logs on public.iscae_runs for select to authenticated
 using ((select public.has_supervisor_permission('manage_automations')));
-- Limit the public feed to official links and category fields. No reviewer UUID, notes or private bucket.
create or replace function unem_private.official_feed(p_kind text,p_offset int) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(f)),'[]') from (
  select kind,source_url,academic_year,level,track,semester,group_name,publication_date,detected_at
  from public.iscae_publications where state='published' and kind=p_kind
  order by detected_at desc,digest limit 12 offset greatest(0,least(10000,p_offset))
 ) f
$$;
grant usage on schema unem_private to anon;
revoke all on function unem_private.official_feed(text,int) from public;
grant execute on function unem_private.official_feed(text,int) to anon,authenticated;
create or replace function public.official_feed(p_kind text,p_offset int default 0) returns jsonb
language sql stable security invoker set search_path='' as $$select unem_private.official_feed(p_kind,p_offset)$$;
revoke all on function public.official_feed(text,int) from public;
grant execute on function public.official_feed(text,int) to anon,authenticated;

create or replace function unem_private.queue_notice() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='iscae_runs' then
  if new.outcome='error' then
   insert into public.iscae_outbox(event_id,kind,event_type)
    values(new.kind||':failure:'||date_trunc('hour',now())::text,new.kind,'failure') on conflict do nothing;
  end if;
 elsif (tg_op='INSERT' or new.state is distinct from old.state) then
  insert into public.iscae_outbox(event_id,digest,kind,event_type)
   values(new.digest||':'||new.state,new.digest,new.kind,new.state) on conflict do nothing;
 end if;
 return new;
end $$;
revoke all on function unem_private.queue_notice() from public,anon,authenticated;
drop trigger if exists iscae_state_notice on public.iscae_publications;
create trigger iscae_state_notice after insert or update of state on public.iscae_publications for each row execute function unem_private.queue_notice();
drop trigger if exists iscae_error_notice on public.iscae_runs;
create trigger iscae_error_notice after insert on public.iscae_runs for each row execute function unem_private.queue_notice();

create or replace function unem_private.review_publication(p_action text,p_key text,p_fields jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare doc public.iscae_publications; caller uuid:=auth.uid();
begin
 if caller is null or not public.has_supervisor_permission('manage_automations') then raise exception 'forbidden'; end if;
 if p_action='retry' and p_key in ('schedules','results') then
  perform pg_advisory_xact_lock(1849074722);
  if exists(select from public.iscae_runs where kind=p_key and details='manual' and ran_at>now()-interval '5 min') then raise exception 'rate_limit'; end if;
  insert into public.iscae_runs(kind,outcome,details) values(p_key,'queued','manual') on conflict do nothing;
  return;
 end if;
 select * into doc from public.iscae_publications where digest=p_key for update;
 if not found or doc.state<>'review' then raise exception 'stale_review'; end if;
 if not public.has_supervisor_permission(case when doc.kind='results' then 'manage_results' else 'manage_schedules' end)
    then raise exception 'forbidden'; end if;
 if p_action='approve' then
  update public.iscae_publications set academic_year=p_fields->>'academic_year',track=p_fields->>'track',
    level=p_fields->>'level',semester=p_fields->>'semester',state='published', reviewed_at=now(),reviewed_by=caller
    where digest=p_key;
 elsif p_action='reject' then
  update public.iscae_publications set state='rejected',reviewed_at=now(),reviewed_by=caller where digest=p_key;
 else raise exception 'invalid_action'; end if;
end $$;
revoke all on function unem_private.review_publication(text,text,jsonb) from public,anon;
grant execute on function unem_private.review_publication(text,text,jsonb) to authenticated;
create or replace function public.review_publication(p_action text,p_key text,p_fields jsonb default '{}') returns void
language sql security invoker set search_path='' as $$select unem_private.review_publication(p_action,p_key,p_fields)$$;
revoke all on function public.review_publication(text,text,jsonb) from public,anon;
grant execute on function public.review_publication(text,text,jsonb) to authenticated;
notify pgrst,'reload schema';
