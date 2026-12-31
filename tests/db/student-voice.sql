begin;
do $test$
declare sid uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); login uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid();
 a uuid;b uuid; req uuid:=gen_random_uuid();tok text:=repeat('demo-voice-device',3);t2 text:=repeat('other-device',4);
 pic text:='data:image/jpeg;base64,/9j/4P/Z'; ticket bigint; r jsonb; receipt uuid; v timestamptz;
begin
 insert into auth.users(id,email) values(login,'owner@voice.invalid'),(staff,'staff@voice.invalid');
 insert into public.user_roles(user_id,role) values(login,'admin');
 insert into public.student_accounts(reg_no,reg_no_norm,full_name,name_norm,spec,level,status)
 values('I98874','i98874','Voice Demo','voice demo','BA','L3','approved') returning id into a;
 insert into public.student_accounts(reg_no,reg_no_norm,full_name,name_norm,spec,level,status)
 values('I98875','i98875','Other Student','other student','BA','L3','approved') returning id into b;
 insert into public.student_devices(token_hash,account) values(encode(sha256(convert_to(tok,'UTF8')),'hex'),a),(encode(sha256(convert_to(t2,'UTF8')),'hex'),b);
 insert into public.student_sessions(session_id,account,device_type,device_hash)
 values(sid,a,'phone',encode(sha256(convert_to(tok,'UTF8')),'hex')),(other,b,'phone',encode(sha256(convert_to(t2,'UTF8')),'hex'));
 insert into public.push_subscriptions(endpoint,p256dh,auth) values('https://fixture.invalid/student-a','key','test'),('https://fixture.invalid/student-b','key','test');
 insert into public.fcm_tokens(token,platform,app_id) values('voice-android','android','mr.unem.iscae');
 set local role anon;
 begin perform public.student_voice(tok,other,'create',null,'issue','wrong',null,req);raise exception 'guest';exception when insufficient_privilege then null;end;
 begin perform * from public.student_voice_messages;raise exception 'direct access';exception when insufficient_privilege then null;end;
 begin perform public.student_voice(tok,sid,'create',null,'issue',' ',null,req);raise exception 'blank';exception when invalid_parameter_value then null;end;
 begin perform public.student_voice(tok,sid,'create',null,'note','hello','data:image/svg+xml,foo',req);raise exception 'invalid';exception when invalid_parameter_value then null;end;
 assert public.portal_bind_push(tok,sid,'web','https://fixture.invalid/student-a');
 assert public.portal_bind_push(t2,other,'web','https://fixture.invalid/student-b');
 assert public.portal_bind_push(tok,sid,'android','voice-android');
 ticket:=(public.student_voice(tok,sid,'create',null,'idea','مقترح',pic,req)->>'id')::bigint;
 assert (public.student_voice(tok,sid,'create',null,'idea','مقترح',pic,req)->>'id')::bigint=ticket;
 assert jsonb_array_length(public.student_voice(tok,sid,'list'))=1;
 assert public.student_voice(tok,sid,'image',ticket)->>'image'=pic;
 assert public.student_voice(t2,other,'list')='[]'::jsonb;
 begin perform public.student_voice(t2,other,'image',ticket);raise exception 'foreign image';exception when insufficient_privilege then null;end;
 perform public.student_voice(t2,other,'create',null,'note','note',null,gen_random_uuid());
 set local role authenticated;perform set_config('request.jwt.claim.sub',staff::text,true);
 begin perform public.review_voice('image',ticket);raise exception 'staff bypass';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',login::text,true);
 r:=public.review_voice('list',null,null,'waiting','idea')->0;
 assert r->>'reg'='I98874' and r->>'message'='مقترح' and r->>'name'='Voice Demo' and r->>'sent_at' is not null;
 assert r->>'has_photo'='true' and not r?'image';
 if to_regprocedure('public.save_supervisor(text,jsonb,boolean,timestamptz)') is not null then
  v:=public.save_supervisor('staff@voice.invalid','{"manage_feedback":true}',false,null);
 else reset role;insert into public.supervisor_permissions(email,manage_feedback) values('staff@voice.invalid',true);set local role authenticated;end if;
 perform set_config('request.jwt.claim.sub',staff::text,true);
 perform set_config('request.jwt.claims','{"email":"staff@voice.invalid"}',true);
 assert public.can_review_voice() and public.get_my_supervisor_permissions()->>'manage_feedback'='true';
 assert public.review_voice('image',ticket)->>'image'=pic;
 receipt:=(public.review_voice('reply',ticket,'شكرًا')->>'receipt')::uuid;
 begin perform public.review_voice('reply',ticket,'overwrite');raise exception 'duplicate';exception when others then if sqlerrm<>'already_answered' then raise;end if;end;
 begin perform public.voice_delivery(receipt);raise exception 'private tokens';exception when insufficient_privilege then null;end;
 set local role service_role;
 r:=public.voice_delivery(receipt);
 assert jsonb_array_length(r)=2 and r @> '[{"endpoint":"https://fixture.invalid/student-a"},{"token":"voice-android"}]'::jsonb;
 assert public.voice_delivery(receipt)='[]'::jsonb;
 set local role anon;
 assert public.student_voice(tok,sid,'badge')->>'unread'='1' and public.student_voice(t2,other,'badge')->>'unread'='0';
 assert public.student_voice(tok,sid,'list')->0->>'answer'='شكرًا';
 begin perform public.student_voice(t2,other,'read',ticket);raise exception 'foreign read';exception when insufficient_privilege then null;end;
 perform public.student_voice(tok,sid,'read',ticket);
 assert public.student_voice(tok,sid,'badge')->>'unread'='0';
 ticket:=(public.student_voice(tok,sid,'create',null,'issue','follow up',null,gen_random_uuid())->>'id')::bigint;
 for j in 1..8 loop
  perform public.student_voice(tok,sid,'create',null,'note','note',null,gen_random_uuid());
 end loop;
 begin
  perform public.student_voice(tok,sid,'create',null,'note','too many',null,gen_random_uuid());
  raise exception 'missing rate limit';
 exception when others then if sqlerrm<>'voice_limit' then raise;end if;end;
 set local role authenticated;
 receipt:=(public.review_voice('reply',ticket,'reply')->>'receipt')::uuid;
 reset role;
 delete from public.supervisor_permissions where email='staff@voice.invalid';
 update public.student_sessions set logout_at=now() where session_id=sid;
 set local role service_role;
 assert public.voice_delivery(receipt)='[]'::jsonb;
 set local role authenticated;
 assert not public.can_review_voice();
 begin perform public.review_voice('list');raise exception 'revoked';exception when insufficient_privilege then null;end;
 begin perform public.student_voice(tok,sid,'list');raise exception 'logout';exception when insufficient_privilege then null;end;
end $test$;
rollback;
