-- Use a device subscription, not page visibility, for new moderator alerts.
begin;
set local lock_timeout='4s';
-- Webhook delivery is asynchronous after COMMIT. PostgreSQL installations without
-- pg_net use the existing signed application dispatch. Never change an existing extension.
do $extension$
begin
 if exists(select from pg_available_extensions where name='pg_net' and installed_version is null)
    and not exists(select from pg_namespace where nspname='net') then
   create extension pg_net with schema extensions;
   revoke usage on schema net from public,anon,authenticated;
   revoke execute on all functions in schema net from public,anon,authenticated;
   revoke all on all tables in schema net from public,anon,authenticated;
 end if;
end $extension$;

-- Only moderators receive the generic background notice. Private student replies
-- retain their existing active-session requirement. Explicit logout/revoke removes
-- student_devices and cascades to portal_push_devices; pagehide only ends activity.
create or replace function public.voice_moderator_devices(p_account uuid)
returns table(payload jsonb) language sql stable security definer set search_path='' as $$
 select case when b.channel='web' then
    jsonb_build_object('endpoint',w.endpoint,'auth',w.auth,'p256dh',w.p256dh,'id',w.id)
   else jsonb_build_object('token',f.token) end
 from public.portal_push_devices b
 join public.student_devices d on d.token_hash=b.device_hash and d.account=b.account
 join public.student_accounts a on a.id=b.account and a.status='approved'
 left join public.push_subscriptions w on b.channel='web' and w.id=b.subscription
 left join public.fcm_tokens f on b.channel='android' and f.id=b.subscription
    and f.platform='android' and f.app_id='mr.unem.iscae'
 where b.account=p_account and (w.id is not null or f.id is not null)
   and not exists(select from public.student_device_bans z where z.active and z.device_hash=b.device_hash)
   and not exists(select from public.student_control_flags c where c.account=b.account and (c.voice_hidden or c.blocked))
 order by d.last_seen desc nulls last, b.channel desc, b.subscription
$$;
revoke all on function public.voice_moderator_devices(uuid) from public,anon,authenticated;

alter table public.student_voice_tests add column if not exists moderator_probe boolean not null default false;
create or replace function public.voice_test_delivery(p_receipt uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid;
begin
 delete from public.student_voice_tests where ticket_hash=encode(sha256(convert_to(p_receipt::text,'UTF8')),'hex')
  and not moderator_probe and issued_at>now()-interval '2 minutes' returning account into student;
 if student is null then return '[]'::jsonb;end if;
 return public.voice_targets(student);
end $$;

create or replace function public.voice_moderator_delivery(p_receipt uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare msg bigint; targets jsonb; probe uuid;
begin
 -- A separate operator-authorized check can reach only a single moderator's single device.
 delete from public.student_voice_tests where moderator_probe
    and ticket_hash=encode(sha256(convert_to(p_receipt::text,'UTF8')),'hex')
    and issued_at>now()-interval '2 minutes' returning account into probe;
 if probe is not null then
  if not exists(select from public.voice_all_moderators() e where e.recipient=probe) then return '[]'::jsonb;end if;
  select jsonb_build_array(d.payload||'{"moderator_probe":true}'::jsonb) into targets
   from public.voice_moderator_devices(probe) d limit 1;
  return coalesce(targets,'[]'::jsonb);
 end if;
 -- Both dispatch paths use the same atomic claim; only one can reach a provider.
 update public.student_voice_messages m set moderator_receipt=null
 where m.moderator_receipt=p_receipt and m.sent_at>=now()-interval '5 minutes'
   and not exists(select from public.student_control_flags f where f.account=m.account and (f.voice_hidden or f.blocked))
 returning m.id into msg;
 if msg is null then return '[]'::jsonb;end if;
 select coalesce(jsonb_agg(distinct d.payload),'[]'::jsonb) into targets
 from public.voice_moderator_alerts n join public.voice_all_moderators() eligible using(recipient)
 cross join lateral public.voice_moderator_devices(n.recipient) d
 where n.message_id=msg;
 return targets;
end $$;
revoke all on function public.voice_moderator_delivery(uuid),public.voice_test_delivery(uuid) from public,anon,authenticated;
grant execute on function public.voice_moderator_delivery(uuid),public.voice_test_delivery(uuid) to service_role;

-- The callback carries only an expiring, single-use random receipt. It accepts
-- no address, text, token, registration, session, image, student ID or endpoint.
create or replace function public.voice_enqueue_moderator(p_receipt uuid) returns bigint
language plpgsql security definer set search_path='' as $$
declare request_id bigint;
begin
 if p_receipt is null or to_regnamespace('net') is null then return null;end if;
 select net.http_post(
   url:='https://unem-iscae2-test.vercel.app/api/feedback',
   headers:='{"Content-Type":"application/json"}'::jsonb,
   body:=jsonb_build_object('action','dispatch-moderation','receipt',p_receipt),
   timeout_milliseconds:=22000) into request_id;
 return request_id;
end $$;
revoke all on function public.voice_enqueue_moderator(uuid) from public,anon,authenticated,service_role;

create or replace function public.voice_after_moderator_receipt() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform public.voice_enqueue_moderator(new.moderator_receipt);
 return null;
exception when others then
 -- Preserve the student message and the direct API path on queue failure.
 raise warning 'Voice device dispatch queue unavailable (%)',sqlstate;
 return null;
end $$;
revoke all on function public.voice_after_moderator_receipt() from public,anon,authenticated;
create or replace trigger voice_queue_after_commit after update of moderator_receipt on public.student_voice_messages
 for each row when (new.moderator_receipt is not null and old.moderator_receipt is distinct from new.moderator_receipt)
 execute function public.voice_after_moderator_receipt();

-- Report the current device's binding only to its verified all-room moderator.
do $patch$
declare src text:=pg_get_functiondef('public.student_voice(text,uuid,text,bigint,text,text,text,uuid,boolean)'::regprocedure);
 anchor text:=$a$  return jsonb_build_object('unread',(select count(*) from public.student_voice_messages$a$;
begin
 if strpos(src,'moderator_device')=0 then
  if strpos(src,anchor)=0 then raise exception 'Unexpected voice badge implementation';end if;
  execute replace(src,anchor,$replacement$  return (case when exists(select from public.voice_all_moderators() e where e.recipient=student)
    then jsonb_build_object('moderator_device',exists(
      select from public.portal_push_devices b
      left join public.push_subscriptions w on b.channel='web' and w.id=b.subscription
      left join public.fcm_tokens f on b.channel='android' and f.id=b.subscription and f.platform='android' and f.app_id='mr.unem.iscae'
      where b.account=student and b.device_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')
       and (w.id is not null or f.id is not null)))
    else '{}'::jsonb end) || jsonb_build_object('unread',(select count(*) from public.student_voice_messages$replacement$);
 end if;
end $patch$;
notify pgrst,'reload schema';
commit;
