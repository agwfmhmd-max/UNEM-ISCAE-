begin;
do $fixture$
declare
 owner_id uuid:=gen_random_uuid(); delegate_id uuid:=gen_random_uuid(); sid uuid; a uuid; tok text; reg text;
 actors uuid[]:='{}'; sessions uuid[]:='{}'; tokens text[]:='{}';
 first_msg bigint; another bigint; res jsonb; receipt uuid; request_id uuid:=gen_random_uuid();
begin
 insert into auth.users(id,email) values(owner_id,'room-owner@fixture.invalid');
 insert into auth.users(id,email) values(delegate_id,'room-delegate@fixture.invalid');
 insert into public.supervisor_permissions(email,manage_room_scopes) values('room-delegate@fixture.invalid',true);
 insert into public.user_roles(user_id,role) values(owner_id,'admin');
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 -- Sender, two all-room appointees, class only, general only, banned, unlinked, regular student.
 for i in 1..8 loop
  sid:=gen_random_uuid();tok:=repeat('alert-device-',3)||i;reg:='I9890'||i;
  insert into public.student_accounts(reg_no,reg_no_norm,full_name,name_norm,spec,level,status)
   values(reg,public.student_norm_reg(reg),'Demo Student','demo student','BA','L2','approved') returning id into a;
  actors:=array_append(actors,a);sessions:=array_append(sessions,sid);tokens:=array_append(tokens,tok);
  insert into public.student_devices(token_hash,account) values(encode(sha256(convert_to(tok,'UTF8')),'hex'),a);
  insert into public.student_sessions(session_id,device_hash,account,device_type)
    values(sid,encode(sha256(convert_to(tok,'UTF8')),'hex'),a,'phone');
  insert into public.push_subscriptions(endpoint,p256dh,auth) values('https://fixture.invalid/mod-'||i,'demo','example');
  assert public.portal_bind_push(tok,sid,'web','https://fixture.invalid/mod-'||i);
  if i between 2 and 7 then
   perform public.admin_room_scopes('grant',reg,case i when 4 then 'class:BA:L2' when 5 then 'one:general' else 'all' end,a);
  end if;
 end loop;
 -- A direct grant by the owner must not turn a delegate's all-room appointment into an owner grant.
 perform public.admin_room_scopes('grant','I98908','one:general',actors[8]);
 perform set_config('request.jwt.claim.sub',delegate_id::text,true);
 perform public.admin_room_scopes('grant','I98908','all',actors[8]);
 assert not exists(select from public.voice_all_moderators() where recipient=actors[8]);
 -- Conversely, a delegate adding a direct scope cannot remove a legitimate all-room appointment.
 perform public.admin_room_scopes('grant','I98902','one:general',actors[2]);
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.admin_room_scopes('grant','I98902','level:L2',actors[2]);
 insert into public.fcm_tokens(token,platform,app_id) values('alert-device-native','android','mr.unem.iscae');
 assert public.portal_bind_push(tokens[3],sessions[3],'android','alert-device-native');
 update public.community_profiles set banned=true where account=actors[6];
 delete from public.portal_push_devices where account=actors[7];
 update public.student_sessions set logout_at=now() where account=actors[7];
 -- A closed tab is not an explicit logout, and does not keep an interactive session alive.
 perform public.student_gate(tokens[2],'end_session',jsonb_build_object('session_id',sessions[2]));
 assert public.portal_account(tokens[2],sessions[2]) is null;
 assert jsonb_array_length(public.voice_targets(actors[2]))=0;
 assert (select count(*)=1 from public.voice_moderator_devices(actors[2]));
 assert (select count(*)=0 from public.voice_moderator_devices(actors[7]));
 perform set_config('request.jwt.claim.sub','',true);
 set local role anon;
 res:=public.student_voice(tokens[1],sessions[1],'create',null,'note','test',null,request_id);
 first_msg:=(res->>'id')::bigint;receipt:=(res->>'moderator_receipt')::uuid;
 assert receipt is not null;
 assert public.student_voice(tokens[1],sessions[1],'create',null,'note','test',null,request_id)=jsonb_build_object('id',first_msg::text);
 begin perform public.voice_moderator_delivery(receipt);raise exception 'target exposure';exception when insufficient_privilege then null;end;
 begin perform * from public.voice_moderator_alerts;raise exception 'table exposure';exception when insufficient_privilege then null;end;
 begin perform public.voice_enqueue_moderator(receipt);raise exception 'anon webhook';exception when insufficient_privilege then null;end;
 begin perform * from public.voice_moderator_devices(actors[2]);raise exception 'anon target';exception when insufficient_privilege then null;end;
 perform public.student_gate(tokens[2],'status',jsonb_build_object('session_id',sessions[2],'device_type','phone'));
 for i in 1..8 loop
  if i=7 then continue;end if;
  res:=public.student_voice(tokens[i],sessions[i],'badge');
  if i in (2,3) then
   assert res->>'moderator_device'='true';
   assert res->'moderation'->>'count'='1' and res->>'unread'='0',res::text;
   assert not (res->'moderation' ?| array['name','message','answer','photo','reg']);
   assert public.student_voice(tokens[i],sessions[i],'list')='[]'::jsonb;
  else assert not res?'moderation' and not res?'moderator_device', res::text;end if;
 end loop;
 set local role authenticated;
 begin perform public.voice_moderator_delivery(receipt);raise exception 'token exposure';exception when insufficient_privilege then null;end;
 set local role service_role;
 res:=public.voice_moderator_delivery(receipt);
 assert jsonb_array_length(res)=3 and res @> '[{"endpoint":"https://fixture.invalid/mod-2"},{"endpoint":"https://fixture.invalid/mod-3"},{"token":"alert-device-native"}]',res::text;
 assert public.voice_moderator_delivery(receipt)='[]'::jsonb;
 reset role;
 assert (select count(*)=3 from public.voice_moderator_alerts where message_id=first_msg);
 update public.student_sessions set logout_at=null where account=actors[7];
 assert public.student_voice(tokens[7],sessions[7],'badge')->>'moderator_device'='false';
 assert public.student_voice(tokens[7],sessions[7],'badge')->'moderation'->>'count'='1';
 res:=public.student_voice(tokens[1],sessions[1],'create',null,'idea','next',null,gen_random_uuid());
 another:=(res->>'id')::bigint; receipt:=(res->>'moderator_receipt')::uuid;
 perform public.student_voice(tokens[3],sessions[3],'ack_moderation',first_msg);
 assert public.student_voice(tokens[3],sessions[3],'badge')->'moderation'->>'count'='1';
 assert public.student_voice(tokens[2],sessions[2],'badge')->'moderation'->>'count'='2';
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.admin_room_scopes('revoke','I98902','all',actors[2]);
 perform public.student_owner('block',jsonb_build_object('id',actors[7]));
 assert not public.student_voice(tokens[2],sessions[2],'badge')?'moderation';
 res:=public.voice_moderator_delivery(receipt);
 assert jsonb_array_length(res)=2 and res @> '[{"endpoint":"https://fixture.invalid/mod-3"},{"token":"alert-device-native"}]',res::text;
 perform public.student_owner('delete_voice',jsonb_build_object('id',another));
 assert not public.student_voice(tokens[3],sessions[3],'badge')?'moderation';
 res:=public.student_voice(tokens[1],sessions[1],'create',null,'issue','private',null,gen_random_uuid());
 perform public.student_owner('hide_voice',jsonb_build_object('id',actors[1]));
 assert public.voice_moderator_delivery((res->>'moderator_receipt')::uuid)='[]'::jsonb;
 assert not public.student_voice(tokens[3],sessions[3],'badge')?'moderation';
 assert not exists(select from public.voice_moderator_alerts);
 perform public.admin_room_scopes('revoke','I98908','all',actors[8]);
 perform public.admin_room_scopes('grant','I98908','all',actors[8]);
 assert exists(select from public.voice_all_moderators() where recipient=actors[8]);
 receipt:=gen_random_uuid();
 insert into public.student_voice_tests(ticket_hash,account,moderator_probe)
   values(encode(sha256(convert_to(receipt::text,'UTF8')),'hex'),actors[3],true);
 assert public.voice_test_delivery(receipt)='[]'::jsonb;
 res:=public.voice_moderator_delivery(receipt);
 assert jsonb_array_length(res)=1 and res->0->>'moderator_probe'='true';
 assert public.voice_moderator_delivery(receipt)='[]'::jsonb;
 perform public.student_gate(tokens[3],'logout',jsonb_build_object('session_id',sessions[3]));
 assert not exists(select from public.voice_moderator_devices(actors[3]));
end $fixture$;
rollback;
