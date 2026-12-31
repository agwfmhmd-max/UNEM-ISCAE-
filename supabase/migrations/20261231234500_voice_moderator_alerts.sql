-- Send one generic notification per new Student Voice message to explicit all-room appointees.
begin;
set local lock_timeout='3s';

-- The first direct appointing admin may differ from the one granting 'all'.
-- Keep the attribution of that source independently, without changing room permissions.
alter table public.community_room_moderators add column if not exists all_granted_by uuid;
update public.community_room_moderators set all_granted_by=assigned_by
 where room='general' and 'all'=any(grant_sources) and all_granted_by is null;
create or replace function public.voice_grant_origin() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not ('all'=any(new.grant_sources)) then
  new.all_granted_by:=null;
 elsif tg_op='INSERT' or not ('all'=any(old.grant_sources)) then
  new.all_granted_by:=coalesce(auth.uid(),new.assigned_by);
 end if;
 return new;
end $$;
revoke all on function public.voice_grant_origin() from public,anon,authenticated;
create or replace trigger voice_grant_origin before insert or update of grant_sources on public.community_room_moderators
 for each row when (new.room='general') execute function public.voice_grant_origin();

-- Only the owner-granted 'all' source qualifies, even if the delegate can also manage rooms.
create or replace function public.voice_all_moderators() returns table(recipient uuid)
language sql stable security definer set search_path='' as $$
 select distinct cp.account
 from public.community_room_moderators r
 join public.community_profiles cp on cp.id=r.profile
 join public.student_accounts a on a.id=cp.account
 where r.room='general' and 'all'=any(r.grant_sources)
   and public.has_role(r.all_granted_by,'admin'::public.app_role) is true
   and not coalesce(cp.banned,false) and a.status='approved'
   and not exists(select from public.student_control_flags f where f.account=a.id and (f.voice_hidden or f.blocked))
$$;
revoke all on function public.voice_all_moderators() from public,anon,authenticated;

alter table public.student_voice_messages add column if not exists moderator_receipt uuid;
create unique index if not exists voice_moderator_receipt on public.student_voice_messages(moderator_receipt)
 where moderator_receipt is not null;
create table if not exists public.voice_moderator_alerts(
 message_id bigint not null references public.student_voice_messages(id) on delete cascade,
 recipient uuid not null references public.student_accounts(id) on delete cascade,
 primary key(message_id,recipient)
);
create index if not exists voice_alert_inbox on public.voice_moderator_alerts(recipient,message_id desc);
alter table public.voice_moderator_alerts enable row level security;
revoke all on public.voice_moderator_alerts from public,anon,authenticated;

-- Revoke outstanding notices with the grant. Reassigning it later must not restore them.
create or replace function public.voice_clear_moderator_alerts() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='student_control_flags' then
  if new.blocked or new.voice_hidden then
   delete from public.voice_moderator_alerts where recipient=new.account;
   delete from public.voice_moderator_alerts n using public.student_voice_messages m
    where m.id=n.message_id and m.account=new.account;
   update public.student_voice_messages set moderator_receipt=null
     where account=new.account and moderator_receipt is not null;
  end if;
 elsif old.room='general' and 'all'=any(old.grant_sources) then
  if tg_op='DELETE' or not ('all'=any(new.grant_sources)) then
   delete from public.voice_moderator_alerts n using public.community_profiles cp
    where cp.id=old.profile and n.recipient=cp.account;
  end if;
 end if;
 return null;
end $$;
revoke all on function public.voice_clear_moderator_alerts() from public,anon,authenticated;
create or replace trigger voice_revoke_moderator after update of grant_sources or delete on public.community_room_moderators
 for each row when (old.room='general') execute function public.voice_clear_moderator_alerts();
create or replace trigger voice_restrict_account after insert or update of blocked,voice_hidden on public.student_control_flags
 for each row execute function public.voice_clear_moderator_alerts();

-- A server can claim a receipt once. Intersect the original audience with current grants
-- and resolve the devices at dispatch, so stale sessions and removed grants cannot receive a push.
create or replace function public.voice_moderator_delivery(p_receipt uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare msg bigint; targets jsonb;
begin
 update public.student_voice_messages m set moderator_receipt=null
 where m.moderator_receipt=p_receipt and m.sent_at>=now()-interval '5 minutes'
   and not exists(select from public.student_control_flags f where f.account=m.account and (f.voice_hidden or f.blocked))
 returning m.id into msg;
 if msg is null then return '[]'::jsonb;end if;
 select coalesce(jsonb_agg(distinct d.value),'[]'::jsonb) into targets
 from public.voice_moderator_alerts n join public.voice_all_moderators() eligible using(recipient)
 cross join lateral jsonb_array_elements(public.voice_targets(n.recipient)) d
 where n.message_id=msg;
 return targets;
end $$;
revoke all on function public.voice_moderator_delivery(uuid) from public,anon,authenticated;
grant execute on function public.voice_moderator_delivery(uuid) to service_role;

create or replace function public.student_voice(p_token text,p_session uuid,p_action text,
 p_id bigint default null,p_category text default null,p_message text default null,p_photo text default null,
 p_request uuid default null,p_unread boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare student uuid:=public.portal_account(p_token,p_session); img bytea; ticket bigint; result jsonb; notice jsonb; alert_receipt uuid;
begin
 if student is null or exists(select from public.student_control_flags f where f.account=student and (f.voice_hidden or f.blocked)) then raise exception 'invalid_session' using errcode='42501';end if;
 if p_action='ack_moderation' and p_id is not null then
  delete from public.voice_moderator_alerts n where n.recipient=student and n.message_id<=p_id
    and exists(select from public.voice_moderator_alerts latest where latest.recipient=student and latest.message_id=p_id);
  return jsonb_build_object('ok',true);
 elsif p_action='badge' then
  -- Never return the author, content, attachments or supervisor permissions here.
  if exists(select from public.voice_moderator_alerts n where n.recipient=student)
    and exists(select from public.voice_all_moderators() e where e.recipient=student) then
   select jsonb_build_object('count',count(*),'latest',max(n.message_id)::text,'at',max(m.sent_at))
     into notice from public.voice_moderator_alerts n join public.student_voice_messages m on m.id=n.message_id
     where n.recipient=student having count(*)>0;
  end if;
  if p_message is not null and octet_length(p_message)<=6000 then
   select coalesce(jsonb_agg(id::text),'[]'::jsonb) into result from public.student_voice_messages
    where account=student and id in (select value::bigint from jsonb_array_elements_text(p_message::jsonb) limit 200);
  end if;
  return jsonb_build_object('unread',(select count(*) from public.student_voice_messages
   where account=student and answered_at is not null and seen_at is null)) || case when notice is null then '{}'::jsonb else jsonb_build_object('moderation',notice) end
   || case when result is null then '{}'::jsonb else jsonb_build_object('visible',result) end;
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
  insert into public.voice_moderator_alerts(message_id,recipient)
    select ticket,e.recipient from public.voice_all_moderators() e;
  if found then
   update public.student_voice_messages set moderator_receipt=gen_random_uuid() where id=ticket
     returning moderator_receipt into alert_receipt;
  end if;
  return jsonb_strip_nulls(jsonb_build_object('id',ticket::text,'moderator_receipt',alert_receipt));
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

revoke all on function public.student_voice(text,uuid,text,bigint,text,text,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.student_voice(text,uuid,text,bigint,text,text,text,uuid,boolean) to anon,authenticated;
notify pgrst,'reload schema';
commit;
