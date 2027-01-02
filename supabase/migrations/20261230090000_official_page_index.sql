-- Only a page map and a date. Never store text extracted from student files here.
alter table public.iscae_publications
  add column if not exists effective_date date,
  add column if not exists page_index jsonb not null default '[]'::jsonb
    check (jsonb_typeof(page_index)='array'
        and (page_index='[]'::jsonb or (kind='schedules' and jsonb_array_length(page_index)=pages)));

-- A different PDF at the same URL supersedes the old link. Old originals stay private.
create index if not exists iscae_latest_files on public.iscae_publications
  (kind,source_url,detected_at desc,digest);
create or replace function unem_private.official_feed(p_kind text,p_offset int) returns jsonb
language sql stable security definer set search_path='' as $$
  with latest as (
    select distinct on (source_url) * from public.iscae_publications
    where kind=p_kind
    order by source_url,detected_at desc,digest
  ), page as (
    select kind,source_url,academic_year,level,track,semester,group_name,publication_date,
      case when reviewed_by is null then page_index else '[]'::jsonb end as page_index,
      effective_date,detected_at
    from latest where state='published'
    order by coalesce(effective_date,(detected_at at time zone 'UTC')::date) desc,detected_at desc,source_url
    limit 12 offset greatest(0,least(10000,p_offset))
  )
  select coalesce(jsonb_agg(to_jsonb(p) order by
     coalesce(effective_date,(detected_at at time zone 'UTC')::date) desc,detected_at desc,source_url),'[]'::jsonb)
  from page p
$$;
