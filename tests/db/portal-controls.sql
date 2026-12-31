begin;
do $test$
declare
 sid uuid:=gen_random_uuid(); owner_id uuid:=gen_random_uuid(); helper uuid:=gen_random_uuid(); a uuid;
 tok text:=repeat('fixture-device-',3); jpeg text:='data:image/jpeg;base64,/9j/4P/Z';
 settings jsonb; v timestamptz;
begin
 insert into auth.users(id,email) values(owner_id,'main@controls.invalid'),(helper,'staff@controls.invalid');
 insert into public.user_roles(user_id,role) values(owner_id,'admin');
 insert into public.student_accounts(reg_no,reg_no_norm,full_name,name_norm,spec,level,status)
 values('I98877','i98877','Photo Test','photo test','BA','L1','approved') returning id into a;
 insert into public.student_account_enrollments(account,spec,level,academic_year) values(a,'FC','L2',public.community_academic_year());
 insert into public.student_devices(token_hash,account) values(encode(sha256(convert_to(tok,'UTF8')),'hex'),a);
 insert into public.student_sessions(session_id,account,device_type,device_hash)
 values(sid,a,'phone',encode(sha256(convert_to(tok,'UTF8')),'hex'));
 insert into public.push_subscriptions(endpoint,p256dh,auth) values('https://fixture.invalid/student','key','test'),('https://fixture.invalid/guest','key','test');
 insert into public.fcm_tokens(token) values('fixture-android');
 set local role anon;
 begin perform public.student_space_photo(tok,gen_random_uuid(),jpeg);raise exception 'bad session accepted'; exception when insufficient_privilege then null;end;
 assert public.student_space_photo(tok,sid,jpeg)->>'avatar_data'=jpeg;
 assert public.student_space_photo(tok,sid)->>'avatar_data'=jpeg;
 begin perform public.student_space_photo(tok,sid,'<svg>');raise exception 'invalid image'; exception when others then if sqlerrm<>'bad_avatar' then raise; end if;end;
 assert public.student_space_photo(tok,sid,'')->>'avatar_data' is null;
 assert public.portal_bind_push(tok,sid,'web','https://fixture.invalid/student');
 assert public.portal_bind_push(tok,sid,'android','fixture-android');
 assert not public.portal_bind_push(tok,gen_random_uuid(),'web','https://fixture.invalid/guest');
 begin perform public.save_mda_footer('name','');raise exception 'guest footer write';exception when insufficient_privilege then null;end;
 set local role authenticated;
 perform set_config('request.jwt.claim.sub',helper::text,true);
 begin perform public.portal_push_batch('web','BA',null);raise exception 'unauthorized send';exception when insufficient_privilege then null;end;
 begin perform public.save_mda_footer('name','');raise exception 'unauthorized edit';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 assert public.save_mda_footer('whatsapp','+22220479962')->>'value'='22220479962';
 assert public.mda_footer()->>'mode'='whatsapp';
 assert public.save_mda_footer('link','https://example.org/a?q=2')->>'mode'='link';
 begin perform public.save_mda_footer('link','javascript:bad');raise exception 'unsafe link';exception when others then if sqlerrm<>'invalid_destination' then raise; end if;end;
 assert (select count(*)=2 from public.portal_push_batch('web',null,null));
 assert (select count(*)=1 from public.portal_push_batch('web','BA',null));
 assert (select count(*)=1 from public.portal_push_batch('web',null,'L2'));
 assert (select count(*)=1 from public.portal_push_batch('web','FC','L2'));
 assert (select count(*)=1 from public.portal_push_batch('android','FC','L2'));
 assert (select count(*)=0 from public.portal_push_batch('web','BA','L2'));
 assert (select count(*)=0 from public.portal_push_batch('web','FC','L1'));
 begin perform public.portal_push_batch('web','',null);raise exception 'empty filter';exception when others then if sqlerrm<>'invalid_target' then raise; end if;end;
 if to_regprocedure('public.save_supervisor(text,jsonb,boolean,timestamptz)') is not null then
  v:=public.save_supervisor('staff@controls.invalid','{"view_student_logins":true,"manage_footer":true,"manage_room_scopes":true}',false,null);
 else
  reset role;
  insert into public.supervisor_permissions(email,view_student_logins,manage_footer,manage_room_scopes) values('staff@controls.invalid',true,true,true);
  set local role authenticated;
 end if;
 perform set_config('request.jwt.claim.sub',helper::text,true);
 perform set_config('request.jwt.claims','{"email":"staff@controls.invalid"}',true);
 assert public.get_my_supervisor_permissions()->>'manage_footer'='true';
 assert public.portal_allowed('view_student_logins') and not public.portal_allowed('send_notifications');
 perform public.admin_student_logins(current_date,current_date);
 perform public.admin_room_scopes('list');
 assert public.save_mda_footer('name','discard')->>'value'='';
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 if v is not null then perform public.save_supervisor('staff@controls.invalid','{}',true,v);
 else reset role; delete from public.supervisor_permissions where email='staff@controls.invalid'; set local role authenticated; end if;
 perform set_config('request.jwt.claim.sub',helper::text,true);
 assert not public.portal_allowed('view_student_logins') and not public.portal_allowed('manage_room_scopes');
 begin perform public.admin_student_logins(current_date,current_date);raise exception 'revoked';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 perform public.student_gate(tok,'logout',jsonb_build_object('session_id',sid,'device_type','phone'));
 assert (select count(*)=0 from public.portal_push_batch('web','FC','L2'));
 assert (select count(*)=0 from public.portal_push_batch('android','FC','L2'));
end $test$;
rollback;
