-- Owner controls. The public portal keeps its existing session and permission checks.
begin;
set local lock_timeout='3s';
create table if not exists public.student_control_flags(
 account uuid primary key references public.student_accounts(id) on delete cascade,
 voice_hidden boolean not null default false,
 blocked boolean not null default false,
 previous_status text check(previous_status in ('approved','pending','rejected'))
);
alter table public.student_control_flags enable row level security;
revoke all on public.student_control_flags from public,anon,authenticated;

-- An import, approval or deletion through a delegated screen cannot bypass a ban.
create or replace function public.student_block_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='student_accounts' then
  if exists(select from public.student_control_flags where account=old.id and blocked) then
    if tg_op='DELETE' then raise exception 'blocked_account' using errcode='42501';end if;
    if new.status is distinct from 'rejected' then return null;end if;
  end if;
  if tg_op='DELETE' then return old;end if;
 else
  -- Serialize login with revocation, including a login which started just before a ban.
  perform 1 from public.student_accounts where id=new.account for key share;
  if exists(select from public.student_control_flags where account=new.account and blocked) then
    raise exception 'blocked_account' using errcode='42501';
  end if;
 end if;
 return new;
end $$;
revoke all on function public.student_block_guard() from public,anon,authenticated;
create or replace trigger account_block_guard before update of status or delete on public.student_accounts
 for each row execute function public.student_block_guard();
create or replace trigger device_block_guard before insert or update of account on public.student_devices
 for each row execute function public.student_block_guard();

create or replace function public.student_owner(p_action text,p_args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 a public.student_accounts; ro public.student_roster; flags public.student_control_flags;
 nm text; rn text; reg text; sp text; lv text; sp2 text; lv2 text;
 yr int:=public.community_academic_year(); extra jsonb; snapshot jsonb;
 changed boolean:=false; renumber boolean:=false; answer_id bigint;
begin
 if auth.uid() is null or public.has_role(auth.uid(),'admin') is not true then
  raise exception 'forbidden' using errcode='42501';
 end if;
 if p_action='flags' then
  return coalesce((select jsonb_object_agg(f.account::text,jsonb_build_object('blocked',f.blocked,'hidden',f.voice_hidden))
   from public.student_control_flags f where f.account in
   (select value::uuid from jsonb_array_elements_text(p_args->'ids') limit 300)), '{}'::jsonb);
 end if;
 if p_action='delete_voice' then
  delete from public.student_voice_messages where id=(p_args->>'id')::bigint returning id into answer_id;
  return jsonb_build_object('deleted',answer_id is not null);
 end if;
 if p_action is distinct from 'create' then
  select * into a from public.student_accounts where id=(p_args->>'id')::uuid for update;
  if not found then raise exception 'not_found';end if;
  select * into flags from public.student_control_flags where account=a.id;
  select coalesce(jsonb_agg(to_jsonb(s) order by s.spec,s.level),'[]'::jsonb) into extra
   from public.community_account_scopes(a.id) s where (s.spec,s.level) is distinct from (a.spec,a.level);
  snapshot:=jsonb_build_object('id',a.id,'reg',a.reg_no,'name',a.full_name,'spec',a.spec,'level',a.level,
   'promo',a.promo,'extra',extra,'blocked',coalesce(flags.blocked,false),'voice_hidden',coalesce(flags.voice_hidden,false));
  if p_action='get' then return snapshot;end if;
  if p_action='update' and p_args->'original' is distinct from snapshot then raise exception 'stale_record';end if;
 end if;
 if p_action in ('hide_voice','show_voice') then
  insert into public.student_control_flags(account,voice_hidden) values(a.id,p_action='hide_voice')
   on conflict(account) do update set voice_hidden=excluded.voice_hidden;
  if p_action='hide_voice' then
   update public.student_voice_messages set delivery_receipt=null where account=a.id and delivery_receipt is not null;
  end if;
 elsif p_action='block' then
  if not coalesce(flags.blocked,false) then
   insert into public.student_control_flags(account,blocked,previous_status) values(a.id,true,a.status)
    on conflict(account) do update set blocked=true,previous_status=excluded.previous_status;
   update public.student_accounts set status='rejected' where id=a.id;
  end if;
 elsif p_action='unblock' then
  if flags.blocked then
   update public.student_control_flags set blocked=false,previous_status=null where account=a.id;
   update public.student_accounts set status=flags.previous_status where id=a.id;
  end if;
 elsif p_action in ('create','update') then
  nm:=btrim(regexp_replace(p_args->>'name','[[:space:]]+',' ','g'));
  reg:=upper(btrim(p_args->>'reg'));rn:=public.student_norm_reg(reg);
  sp:=p_args->>'spec';lv:=p_args->>'level';sp2:=p_args->'secondary'->>'spec';lv2:=p_args->'secondary'->>'level';
  if nm is null or char_length(nm) not between 3 and 80 or char_length(public.student_norm_name(nm))<2
    or not public.student_reg_allowed(reg) then raise exception 'bad_identity' using errcode='22023';end if;
  if a.promo is not null then
   if (sp,lv) is distinct from (a.spec,a.level) or p_args->>'secondary' is not null then raise exception 'graduate';end if;
  else
   if (sp2 is null)<>(lv2 is null) or (p_args->>'secondary' is not null and sp2 is null) or lv=lv2 then
     raise exception 'bad_scope' using errcode='22023';end if;
   if exists(select from (values(sp,lv),(sp2,lv2)) as v(s,l)
      where (s is not null or l is not null) and
       ((s in ('BA','FC','TCM','GRH','SAE','IG') and l in ('L1','L2','L3'))
         or (s in ('MASTER_IG','MASTER_FC') and l in ('M1','M2'))) is not true)
     or sp is null or lv is null then raise exception 'bad_scope' using errcode='22023';end if;
  end if;
  perform pg_advisory_xact_lock(hashtext('student-reg:'||rn),1001);
  renumber:=a.id is not null and a.reg_no_norm<>rn;
  if exists(select from public.student_accounts where reg_no_norm=rn and id is distinct from a.id)
    or (renumber and exists(select from public.student_roster where reg_no_norm=rn)) then
    raise exception 'duplicate_registration' using errcode='23505';end if;
  select * into ro from public.student_roster where reg_no_norm=coalesce(a.reg_no_norm,rn) for update;
  if a.id is null then
   if ro.id is not null and (ro.promo is not null or not public.student_names_match(ro.name_norm,public.student_norm_name(nm)))
    then raise exception 'roster_conflict';end if;
   insert into public.student_accounts(reg_no,reg_no_norm,full_name,name_norm,spec,level,status,source,decided_at)
    values(reg,rn,nm,public.student_norm_name(nm),sp,lv,'approved',case when ro.id is null then 'manual' else 'roster' end,now())
    returning * into a;
   changed:=true;
  else
   changed:=renumber or (a.spec,a.level) is distinct from (sp,lv) or
    extra is distinct from case when sp2 is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('spec',sp2,'level',lv2)) end;
   if changed and jsonb_array_length(extra)>1 then raise exception 'multiple_enrollments';end if;
  end if;
  if changed then
   delete from public.student_account_enrollments where account=a.id and academic_year=yr;
   delete from public.student_roster_extra where reg_no_norm=a.reg_no_norm and academic_year=yr;
   if sp2 is not null then
    insert into public.student_account_enrollments(account,spec,level,academic_year)
     values(a.id,sp2,lv2,yr) on conflict(account,spec,level) do update set academic_year=excluded.academic_year;
    if ro.id is not null then
     insert into public.student_roster_extra(reg_no_norm,spec,level,academic_year) values(rn,sp2,lv2,yr);
    end if;
   end if;
  end if;
  if ro.id is not null then
   update public.student_roster set full_name=nm,name_norm=public.student_norm_name(nm),reg_no=reg,reg_no_norm=rn,
    spec=sp,level=lv,updated_at=now() where id=ro.id;
  end if;
  update public.student_accounts set full_name=nm,name_norm=public.student_norm_name(nm),reg_no=reg,
    reg_no_norm=rn,spec=sp,level=lv where id=a.id;
  update public.community_profiles set name=nm,spec=sp,level=lv where account=a.id;
 else raise exception 'unknown_action' using errcode='22023';
 end if;
 if p_action='block' or renumber then
  update public.student_sessions set logout_at=now() where account=a.id and logout_at is null;
  delete from public.student_devices where account=a.id;
  update public.community_profiles set token_hash=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex') where account=a.id;
  update public.student_voice_messages set delivery_receipt=null where account=a.id and delivery_receipt is not null;
 end if;
 return jsonb_build_object('ok',true,'id',a.id);
end $$;
revoke all on function public.student_owner(text,jsonb) from public,anon,authenticated;
grant execute on function public.student_owner(text,jsonb) to authenticated;

-- Only the operator can authorize a private delivery check. No arbitrary destination or text.
create table if not exists public.student_voice_tests(
 ticket_hash text primary key, account uuid not null references public.student_accounts(id) on delete cascade,
 issued_at timestamptz not null default now()
);
alter table public.student_voice_tests enable row level security;
revoke all on public.student_voice_tests from public,anon,authenticated;

create or replace function public.student_voice(p_token text,p_session uuid,p_action text,
 p_id bigint default null,p_category text default null,p_message text default null,p_photo text default null,
 p_request uuid default null,p_unread boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare student uuid:=public.portal_account(p_token,p_session); img bytea; ticket bigint; result jsonb;
begin
 if student is null or exists(select from public.student_control_flags f where f.account=student and (f.voice_hidden or f.blocked)) then raise exception 'invalid_session' using errcode='42501';end if;
 if p_action='badge' then
  if p_message is not null and octet_length(p_message)<=6000 then
   select coalesce(jsonb_agg(id::text),'[]'::jsonb) into result from public.student_voice_messages
    where account=student and id in (select value::bigint from jsonb_array_elements_text(p_message::jsonb) limit 200);
  end if;
  return jsonb_build_object('unread',(select count(*) from public.student_voice_messages
   where account=student and answered_at is not null and seen_at is null)) || case when result is null then '{}'::jsonb else jsonb_build_object('visible',result) end;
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
declare result jsonb; img bytea; receipt uuid; main boolean:=coalesce(public.has_role(auth.uid(),'admin'),false);
begin
 if public.can_review_voice() is not true then raise exception 'forbidden' using errcode='42501';end if;
 if p_action='visible' and octet_length(p_reply)<=6000 then
  select coalesce(jsonb_agg(m.id::text),'[]'::jsonb) into result from public.student_voice_messages m
   where m.id in (select value::bigint from jsonb_array_elements_text(p_reply::jsonb) limit 200)
   and (main or not exists(select from public.student_control_flags f where f.account=m.account and f.voice_hidden));
  return result;
 elsif p_action='list' then
  select coalesce(jsonb_agg(q.row_data order by q.id desc),'[]'::jsonb) into result from (
   select m.id,jsonb_build_object('id',m.id::text,'name',a.full_name,'reg',a.reg_no,'spec',a.spec,'level',a.level,
    'inactive',exists(select from public.student_control_flags f where f.account=m.account and (f.voice_hidden or f.blocked)),
    'category',m.category,'message',m.message,'sent_at',m.sent_at,'has_photo',m.photo is not null,
    'answer',m.answer,'answered_at',m.answered_at,'seen_at',m.seen_at) row_data
   from public.student_voice_messages m join public.student_accounts a on a.id=m.account
   where (main or not exists(select from public.student_control_flags f where f.account=m.account and f.voice_hidden))
    and (p_id is null or m.id<p_id) and (p_category is null or m.category=p_category)
    and (p_filter='all' or (p_filter='waiting' and m.answered_at is null) or (p_filter='answered' and m.answered_at is not null))
   order by m.id desc limit 26
  ) q;
  return result;
 elsif p_action='image' then
  select photo into img from public.student_voice_messages where id=p_id
   and (main or not exists(select from public.student_control_flags f where f.account=student_voice_messages.account and f.voice_hidden));
  if img is not null then return jsonb_build_object('image','data:image/jpeg;base64,'||replace(encode(img,'base64'),E'\n',''));end if;
 elsif p_action='reply' then
  p_reply:=btrim(p_reply,E' \t\r\n');
  if p_reply is null or char_length(p_reply) not between 1 and 2000 or p_reply !~ '[^[:space:]]' then
   raise exception 'bad_message' using errcode='22023';end if;
  if exists(select from public.student_voice_messages m join public.student_control_flags f on f.account=m.account
      where m.id=p_id and (f.voice_hidden or f.blocked)) then raise exception 'voice_inactive' using errcode='22023';end if;
  update public.student_voice_messages set answer=p_reply,answered_at=now(),answered_by=auth.uid(),delivery_receipt=gen_random_uuid()
    where id=p_id and answered_at is null returning delivery_receipt into receipt;
  if not found then raise exception 'already_answered' using errcode='P0001';end if;
  return jsonb_build_object('receipt',receipt,'answered_at',now());
 end if;
 raise exception 'unavailable' using errcode='22023';
end $$;

create or replace function public.voice_targets(student uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare targets jsonb;
begin
 select coalesce(jsonb_agg(v.payload),'[]'::jsonb) into targets from (
  select case when b.channel='web' then jsonb_build_object('endpoint',w.endpoint,'auth',w.auth,'p256dh',w.p256dh,'id',w.id)
    else jsonb_build_object('token',f.token) end payload
  from public.portal_push_devices b
   join public.student_devices d on d.token_hash=b.device_hash and d.account=b.account
   join public.student_accounts a on a.id=b.account and a.status='approved'
   left join public.push_subscriptions w on b.channel='web' and w.id=b.subscription
   left join public.fcm_tokens f on b.channel='android' and f.id=b.subscription and f.platform='android' and f.app_id='mr.unem.iscae'
  where b.account=student and not exists(select from public.student_control_flags c where c.account=student and (c.voice_hidden or c.blocked))
   and (w.id is not null or f.id is not null)
   and exists(select from public.student_sessions s where s.account=b.account and s.device_hash=b.device_hash and s.logout_at is null)
   and not exists(select from public.student_device_bans z where z.active and z.device_hash=b.device_hash)
 ) v;
 return targets;
end $$;
revoke all on function public.voice_targets(uuid) from public,anon,authenticated;
-- Only the server may redeem this one-time receipt. Never use a user-supplied recipient or a broadcast.
create or replace function public.voice_delivery(p_receipt uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid;
begin
 update public.student_voice_messages set delivery_receipt=null
 where delivery_receipt=p_receipt and answered_at is not null and seen_at is null returning account into student;
 if student is null then return '[]'::jsonb;end if;
 return public.voice_targets(student);
end $$;
create or replace function public.voice_test_delivery(p_receipt uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare student uuid;
begin
 delete from public.student_voice_tests where ticket_hash=encode(sha256(convert_to(p_receipt::text,'UTF8')),'hex')
  and issued_at>now()-interval '2 minutes' returning account into student;
 if student is null then return '[]'::jsonb;end if;
 return public.voice_targets(student);
end $$;
revoke all on function public.voice_test_delivery(uuid) from public,anon,authenticated;
grant execute on function public.voice_test_delivery(uuid) to service_role;
revoke all on function public.can_review_voice(), public.review_voice(text,bigint,text,text,text),
 public.student_voice(text,uuid,text,bigint,text,text,text,uuid,boolean),public.voice_delivery(uuid) from public,anon,authenticated;
grant execute on function public.can_review_voice(),public.review_voice(text,bigint,text,text,text) to authenticated;
grant execute on function public.student_voice(text,uuid,text,bigint,text,text,text,uuid,boolean) to anon,authenticated;
grant execute on function public.voice_delivery(uuid) to service_role;
notify pgrst,'reload schema';
commit;
