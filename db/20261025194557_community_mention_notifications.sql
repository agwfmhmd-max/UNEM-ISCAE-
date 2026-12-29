-- Recovered from the applied migration 20261025194557. Replay only during a clean bootstrap.
alter table public.push_subscriptions add column if not exists account uuid references public.student_accounts(id) on delete cascade;
create index if not exists push_subscriptions_account_idx on public.push_subscriptions(account) where account is not null;
alter table public.community_message_mentions add column if not exists notified_at timestamptz;
alter table public.community_message_mentions add column if not exists read_at timestamptz;
update public.community_message_mentions set notified_at = coalesce(notified_at, now()), read_at = coalesce(read_at, now()) where notified_at is null or read_at is null;
create index if not exists community_message_mentions_unread_idx on public.community_message_mentions(profile, created_at desc) where read_at is null;

create or replace function public.community_token_profile(p_token text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_hash text; v_p uuid;
begin
  if p_token is null or char_length(p_token) < 30 then return null; end if;
  v_hash := encode(sha256(convert_to(p_token,'UTF8')),'hex');
  select cp.id into v_p from student_devices d join student_accounts a on a.id=d.account and a.status='approved'
    join community_profiles cp on cp.account=a.id where d.token_hash=v_hash;
  if v_p is null then select cp.id into v_p from community_profiles cp where cp.token_hash=v_hash; end if;
  return v_p;
end $$;
revoke all on function public.community_token_profile(text) from public, anon, authenticated;

create or replace function public.community_link_push(p_token text, p_endpoint text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_hash text; v_acc uuid;
begin
  if p_token is null or char_length(p_token) < 30 or p_endpoint is null or char_length(p_endpoint) < 10 then return false; end if;
  v_hash := encode(sha256(convert_to(p_token,'UTF8')),'hex');
  select d.account into v_acc from student_devices d join student_accounts a on a.id=d.account and a.status='approved' where d.token_hash=v_hash;
  if v_acc is null then return false; end if;
  update push_subscriptions set account = v_acc where endpoint = p_endpoint;
  return found;
end $$;
revoke all on function public.community_link_push(text,text) from public;
grant execute on function public.community_link_push(text,text) to anon, authenticated;

create or replace function public.community_unlink_push(p_token text, p_endpoint text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_hash text;
begin
  if p_token is null or char_length(p_token) < 30 or p_endpoint is null then return false; end if;
  v_hash := encode(sha256(convert_to(p_token,'UTF8')),'hex');
  update push_subscriptions s set account = null where s.endpoint = p_endpoint
    and s.account in (select d.account from student_devices d where d.token_hash = v_hash);
  return found;
end $$;
revoke all on function public.community_unlink_push(text,text) from public;
grant execute on function public.community_unlink_push(text,text) to anon, authenticated;

create or replace function public.community_mention_push_targets(p_token text, p_message_id bigint) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_me uuid; v_room text; v_author uuid; v_body text; v_sender text; v_label text; v_subs jsonb;
begin
  v_me := public.community_token_profile(p_token);
  if v_me is null then raise exception 'forbidden'; end if;
  select m.room, m.author, m.body into v_room, v_author, v_body from community_messages m where m.id = p_message_id;
  if not found or v_author <> v_me then raise exception 'forbidden'; end if;
  select name into v_sender from community_profiles where id = v_me;
  v_label := case
    when v_room = 'general' then 'الغرفة العامة'
    when v_room like 'sortants:%' then 'UNEM ISCAE Sortants Promo ' || substring(v_room from 10)
    when v_room like 'level:%' then substring(v_room from 7) || ' UNEM ISCAE'
    when v_room like 'class:%' then replace(substring(v_room from 7), ':', ' · ')
    when v_room like 'spec:%' then substring(v_room from 6)
    when v_room like 'group:%' then coalesce((select g.name from community_groups g where g.id::text = substring(v_room from 7)), 'مجموعة دراسة')
    when v_room like 'dm:%' then 'رسالة خاصة'
    else 'المجتمع' end;
  with mm as (
    update community_message_mentions x set notified_at = now()
      where x.message_id = p_message_id and x.notified_at is null returning x.profile
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
    into v_subs
  from mm join community_profiles cp on cp.id = mm.profile join push_subscriptions s on s.account = cp.account;
  return jsonb_build_object(
    'title', left(coalesce(v_sender,'UNEM ISCAE'), 60) || ' أشار إليك',
    'body', left('«' || v_label || '» ' || regexp_replace(coalesce(v_body,''), '\s+', ' ', 'g'), 180),
    'url', '/community?room=' || v_room || '&mid=' || p_message_id::text,
    'subs', v_subs);
end $$;
revoke all on function public.community_mention_push_targets(text,bigint) from public;
grant execute on function public.community_mention_push_targets(text,bigint) to anon, authenticated;

create or replace function public.unem_patch_text(p_src text, p_old text, p_new text, p_count int) returns text
language plpgsql immutable as $$
declare v_c int;
begin
  v_c := (length(p_src) - length(replace(p_src, p_old, ''))) / greatest(length(p_old),1);
  if v_c <> p_count then raise exception 'patch mismatch (% found, % expected): %', v_c, p_count, left(p_old,80); end if;
  return replace(p_src, p_old, p_new);
end $$;

do $patch$
declare v text;
begin
  v := replace(pg_get_functiondef('public.community_api(text,text,jsonb)'::regprocedure), E'\r', '');
  v := public.unem_patch_text(v, $q$      for v_reg in select distinct x[1] from regexp_matches(v_body, '@([^\s@,;:!?()\[\]{}]{1,80})', 'g') x loop$q$, $q$      for v_reg in select distinct q.x from (
        select mt[1] as x from regexp_matches(v_body, '@([^\s@,;:!?()\[\]{}]{1,80})', 'g') mt
        union
        select sa2.full_name as x from regexp_matches(v_body, '@([^@\n]{1,100})', 'g') mt2
        join student_accounts sa2 on sa2.status='approved' and left(lower(mt2[1]), char_length(sa2.full_name)) = lower(sa2.full_name)
          and (char_length(mt2[1]) = char_length(sa2.full_name) or substr(mt2[1], char_length(sa2.full_name)+1, 1) !~ '[[:alnum:]_]')
      ) q loop$q$, 1);
  v := public.unem_patch_text(v, $q$          insert into community_message_mentions(message_id,profile,reg_no) values(v_message_id,v_tmp,coalesce(v_reg,'')) on conflict do nothing;$q$, $q$          insert into community_message_mentions(message_id,profile,reg_no) select v_message_id,v_tmp,coalesce(v_reg,'') where v_tmp is distinct from me.id on conflict do nothing;$q$, 1);
  v := public.unem_patch_text(v, $q$      return jsonb_build_object('ok',true,'id',v_message_id);$q$, $q$      return jsonb_build_object('ok',true,'id',v_message_id,'mentions',(select count(*) from community_message_mentions where message_id=v_message_id));$q$, 1);
  v := public.unem_patch_text(v, $q$g.edited_at as ed, g.pinned as pin, g.media_kind,$q$, $q$(select coalesce(jsonb_agg(jsonb_build_object('id',mm.profile,'name',mp.name)),'[]'::jsonb) from community_message_mentions mm join community_profiles mp on mp.id=mm.profile where mm.message_id=g.id) as mn, g.edited_at as ed, g.pinned as pin, g.media_kind,$q$, 1);
  v := public.unem_patch_text(v, $q$  elsif p_action = 'groups' then$q$, $q$  elsif p_action = 'mentions' then
    return coalesce((select jsonb_agg(x order by x.t desc) from (
      select mm.message_id as mid, m.room, left(regexp_replace(coalesce(m.body,''), '\s+', ' ', 'g'), 140) as body, m.created_at as t, p.name as an
      from community_message_mentions mm join community_messages m on m.id=mm.message_id join community_profiles p on p.id=m.author
      where mm.profile=me.id and mm.read_at is null and (m.pinned or m.expires_at>now())
      order by m.created_at desc limit 20) x), '[]'::jsonb);

  elsif p_action = 'mentions_read' then
    update community_message_mentions mm set read_at = now() from community_messages m
      where m.id=mm.message_id and mm.profile=me.id and mm.read_at is null and (coalesce(a->>'room','')='' or m.room=a->>'room');
    return '{}'::jsonb;

  elsif p_action = 'groups' then$q$, 1);
  execute v;
end $patch$;

drop function public.unem_patch_text(text,text,text,int);
notify pgrst, 'reload schema';
