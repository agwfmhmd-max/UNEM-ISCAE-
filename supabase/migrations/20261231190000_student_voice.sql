-- Student voice. Requires portal_controls. No public attachments or direct table access.
begin;
set local lock_timeout='3s';
alter table public.supervisor_permissions add column if not exists manage_feedback boolean not null default false;
-- Keep the audited, optimistic-concurrency permission editor on deployments that have it.
do $m$
declare fn regprocedure:=to_regprocedure('unem_private.grant_keys()'); src text;
begin
 if fn is not null then
  src:=pg_get_functiondef(fn);
  if strpos(src,'manage_feedback')=0 then
   src:=replace(src,'''manage_footer'']','''manage_footer'',''manage_feedback'']');
   if strpos(src,'manage_feedback')=0 then raise exception 'unexpected grant catalogue';end if;
   execute src;
  end if;
  src:=pg_get_functiondef('unem_private.save_supervisor(text,jsonb,boolean,timestamptz)'::regprocedure);
  if strpos(src,'manage_feedback')=0 then
   src:=replace(src,'manage_room_scopes, manage_footer)','manage_room_scopes, manage_footer, manage_feedback)');
   src:=replace(src,$a$coalesce((p_grants->>'manage_footer')::boolean,false))$a$,
       $b$coalesce((p_grants->>'manage_footer')::boolean,false),coalesce((p_grants->>'manage_feedback')::boolean,false))$b$);
   src:=replace(src,'manage_footer=excluded.manage_footer','manage_footer=excluded.manage_footer,manage_feedback=excluded.manage_feedback');
   if strpos(src,'manage_footer, manage_feedback)')=0 or strpos(src,'excluded.manage_feedback')=0 or
      strpos(src,'p_grants->>''manage_feedback''')=0 then raise exception 'unexpected grant editor';end if;
   execute src;
  end if;
 end if;
end $m$;

create or replace function public.can_review_voice() returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and (coalesce(public.has_role(auth.uid(),'admin'),false) or exists(
  select from auth.users u join public.supervisor_permissions p on lower(u.email)=lower(p.email)
  where u.id=auth.uid() and u.email_confirmed_at is not null and p.manage_feedback
   and not coalesce((to_jsonb(p)->>'suspended')::boolean,false)))
$$;

create table if not exists public.student_voice_messages(
 id bigint generated always as identity primary key,
 account uuid not null references public.student_accounts(id) on delete cascade,
 request_id uuid not null, unique(account,request_id),
 category text not null check(category in ('issue','note','idea')),
 message text not null check(char_length(message) between 1 and 2000),
 sent_at timestamptz not null default now(),
 photo bytea check(octet_length(photo) between 4 and 480000),
 answer text check(char_length(answer) between 1 and 2000),
 answered_by uuid, answered_at timestamptz, seen_at timestamptz,
 delivery_receipt uuid unique,
 check((answer is null)=(answered_at is null) and (answer is null)=(answered_by is null))
);
alter table public.student_voice_messages enable row level security;
revoke all on public.student_voice_messages from public,anon,authenticated;
create index if not exists voice_account_history on public.student_voice_messages(account,id desc);
create index if not exists voice_account_unread on public.student_voice_messages(account,id desc) where answered_at is not null and seen_at is null;
create index if not exists voice_waiting on public.student_voice_messages(id desc) where answered_at is null;

create or replace function public.student_voice(p_token text,p_session uuid,p_action text,
 p_id bigint default null,p_category text default null,p_message text default null,p_photo text default null,
 p_request uuid default null,p_unread boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare student uuid:=public.portal_account(p_token,p_session); img bytea; ticket bigint; result jsonb;
begin
 if student is null then raise exception 'invalid_session' using errcode='42501';end if;
 if p_action='badge' then
  return jsonb_build_object('unread',(select count(*) from public.student_voice_messages
   where account=student and answered_at is not null and seen_at is null));
 elsif p_action='create' then
  p_message:=btrim(p_message,E' \t\r\n');
  if p_category is null or p_category not in ('issue','note','idea') or p_request is null or
     p_message is null or char_length(p_message) not between 1 and 2000 or p_message !~ '[^[:space:]]' then
    raise exception 'bad_message' using errcode='22023';end if;
  -- Serialize a single student's retries and rate checks, never the entire inbox.
  perform pg_advisory_xact_lock(hashtextextended(student::text,71035));
  select id into ticket from public.student_voice_messages where account=student and request_id=p_request;
  if ticket is not null then return jsonb_build_object('id',ticket::text);end if;
  if (select count(*) from public.student_voice_messages where account=student and sent_at>now()-interval '1 hour')>=10
   then raise exception 'voice_limit' using errcode='P0001';end if;
  if p_photo is not null then
   if octet_length(p_photo)>640023 or left(p_photo,23)<>'data:image/jpeg;base64,' then
    raise exception 'bad_photo' using errcode='22023';end if;
   img:=decode(substr(p_photo,24),'base64');
   if octet_length(img) not between 4 and 480000 or substring(img from 1 for 3)<>decode('ffd8ff','hex')
     or substring(img from octet_length(img)-1 for 2)<>decode('ffd9','hex') then
    raise exception 'bad_photo' using errcode='22023';end if;
  end if;
  insert into public.student_voice_messages(account,request_id,category,message,photo)
    values(student,p_request,p_category,p_message,img) returning id into ticket;
  return jsonb_build_object('id',ticket::text);
 elsif p_action='list' then
  select coalesce(jsonb_agg(q.row_data order by q.id desc),'[]'::jsonb) into result from (
   select m.id,jsonb_build_object('id',m.id::text,'category',category,'message',message,'sent_at',sent_at,
    'has_photo',photo is not null,'answer',answer,'answered_at',answered_at,'seen_at',seen_at) row_data
   from public.student_voice_messages m where account=student and (p_id is null or id<p_id)
    and (not p_unread or (answered_at is not null and seen_at is null)) order by id desc limit 16
  ) q;
  return result;
 elsif p_action='image' then
  select photo into img from public.student_voice_messages where account=student and id=p_id;
  if img is not null then return jsonb_build_object('image','data:image/jpeg;base64,'||replace(encode(img,'base64'),E'\n',''));end if;
 elsif p_action='read' then
  update public.student_voice_messages set seen_at=coalesce(seen_at,now())
    where account=student and id=p_id and answered_at is not null;
  if found then return jsonb_build_object('ok',true);end if;
 end if;
 raise exception 'unavailable' using errcode='42501';
end $$;

create or replace function public.review_voice(p_action text,p_id bigint default null,p_reply text default null,
 p_filter text default 'all',p_category text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb; img bytea; receipt uuid;
begin
 if public.can_review_voice() is not true then raise exception 'forbidden' using errcode='42501';end if;
 if p_action='list' then
  select coalesce(jsonb_agg(q.row_data order by q.id desc),'[]'::jsonb) into result from (
   select m.id,jsonb_build_object('id',m.id::text,'name',a.full_name,'reg',a.reg_no,'spec',a.spec,'level',a.level,
    'category',m.category,'message',m.message,'sent_at',m.sent_at,'has_photo',m.photo is not null,
    'answer',m.answer,'answered_at',m.answered_at,'seen_at',m.seen_at) row_data
   from public.student_voice_messages m join public.student_accounts a on a.id=m.account
   where (p_id is null or m.id<p_id) and (p_category is null or m.category=p_category)
    and (p_filter='all' or (p_filter='waiting' and m.answered_at is null) or (p_filter='answered' and m.answered_at is not null))
   order by m.id desc limit 26
  ) q;
  return result;
 elsif p_action='image' then
  select photo into img from public.student_voice_messages where id=p_id;
  if img is not null then return jsonb_build_object('image','data:image/jpeg;base64,'||replace(encode(img,'base64'),E'\n',''));end if;
 elsif p_action='reply' then
  p_reply:=btrim(p_reply,E' \t\r\n');
  if p_reply is null or char_length(p_reply) not between 1 and 2000 or p_reply !~ '[^[:space:]]' then
   raise exception 'bad_message' using errcode='22023';end if;
  update public.student_voice_messages set answer=p_reply,answered_at=now(),answered_by=auth.uid(),delivery_receipt=gen_random_uuid()
    where id=p_id and answered_at is null returning delivery_receipt into receipt;
  if not found then raise exception 'already_answered' using errcode='P0001';end if;
  return jsonb_build_object('receipt',receipt,'answered_at',now());
 end if;
 raise exception 'unavailable' using errcode='22023';
end $$;

-- Only the server may redeem this one-time receipt. Never use a user-supplied recipient or a broadcast.
create or replace function public.voice_delivery(p_receipt uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid; targets jsonb;
begin
 update public.student_voice_messages set delivery_receipt=null
 where delivery_receipt=p_receipt and answered_at is not null and seen_at is null returning account into student;
 if student is null then return '[]'::jsonb;end if;
 select coalesce(jsonb_agg(v.payload),'[]'::jsonb) into targets from (
  select case when b.channel='web' then jsonb_build_object('endpoint',w.endpoint,'auth',w.auth,'p256dh',w.p256dh,'id',w.id)
    else jsonb_build_object('token',f.token) end payload
  from public.portal_push_devices b
   join public.student_devices d on d.token_hash=b.device_hash and d.account=b.account
   join public.student_accounts a on a.id=b.account and a.status='approved'
   left join public.push_subscriptions w on b.channel='web' and w.id=b.subscription
   left join public.fcm_tokens f on b.channel='android' and f.id=b.subscription and f.platform='android' and f.app_id='mr.unem.iscae'
  where b.account=student and (w.id is not null or f.id is not null)
   and exists(select from public.student_sessions s where s.account=b.account and s.device_hash=b.device_hash and s.logout_at is null)
   and not exists(select from public.student_device_bans z where z.active and z.device_hash=b.device_hash)
 ) v;
 return targets;
end $$;
revoke all on function public.can_review_voice(), public.review_voice(text,bigint,text,text,text),
 public.student_voice(text,uuid,text,bigint,text,text,text,uuid,boolean),public.voice_delivery(uuid) from public,anon,authenticated;
grant execute on function public.can_review_voice(),public.review_voice(text,bigint,text,text,text) to authenticated;
grant execute on function public.student_voice(text,uuid,text,bigint,text,text,text,uuid,boolean) to anon,authenticated;
grant execute on function public.voice_delivery(uuid) to service_role;
notify pgrst,'reload schema';
commit;
