-- A pre-granted student logs in while the owner switch is off. No admin action on login.
begin;
do $test$
declare
  token text:=repeat('pre-granted-device-',3);
  other_token text:=repeat('other-device-',3);
  args jsonb:=jsonb_build_object('session_id',gen_random_uuid(),'device_type','computer',
    'reg','I95401','name','Granted Student');
  member_id uuid;
  owner_id uuid:=gen_random_uuid();
  code text; response jsonb;
begin
  assert not has_function_privilege('anon','public.membership_card_access(text,text)','execute');
  assert not has_function_privilege('authenticated','public.membership_card_access(text,text)','execute');
  insert into auth.users(id,email) values(owner_id,'card-owner@example.invalid');
  insert into public.user_roles(user_id,role) values(owner_id,'admin');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.membership_visibility_set(false,null,null);
  insert into public.student_roster(spec,level,full_name,name_norm,reg_no,reg_no_norm)
    values('BA','L1','Granted Student',public.student_norm_name('Granted Student'),'I95401','i95401'),
          ('BA','L2','Other Student',public.student_norm_name('Other Student'),'I95402','i95402');
  perform public.student_card_set(array['I95401'],true);
  assert exists(select from public.student_card_grants where reg_no_norm='i95401');
  perform set_config('request.jwt.claim.sub','',true);
  set local role anon;
  assert (public.student_gate(token,'login',args)->>'status')='approved';
  assert (public.student_gate(other_token,'login',args||jsonb_build_object('reg','I95402','name','Other Student','session_id',gen_random_uuid()))->>'status')='approved';
  assert not (public.membership_visibility() ? 'card_access');
  assert public.membership_visibility(token) @> '{"visible":false,"card_access":true}';
  assert public.membership_visibility(other_token)->>'card_access'='false';
  assert public.membership_visibility('invalid')->>'card_access'='false';
  assert public.student_membership(other_token,'status','{"reg_no":"I95401"}')->>'error'='membership_closed';
  assert public.student_membership(other_token,'apply','{"phone":"23456789"}')->>'error'='membership_closed';
  assert public.student_membership(token,'request','{}')->>'error'='membership_closed';
  response:=public.student_membership(token,'status','{}');
  code:=response->>'card_code';
  assert response @> '{"reg_no":"I95401","card_enabled":true,"approved":true}' and code is not null;
  assert response->>'phone' is null and response->>'token' is not null;
  assert public.student_card_verify(response->>'token') @> '{"valid":true,"reg_no":"I95401"}';
  assert public.student_membership(token,'apply','{"phone":"23456789"}')->>'card_code'=code;
  assert public.student_membership(token,'apply','{"phone":"33456789"}')->>'error'='membership_closed';
  assert public.student_membership(token,'status','{}')->>'phone'='23456789';
  assert public.student_membership(token,'status','{}')->>'token'=response->>'token';
  reset role;
  select id into strict member_id from public.student_accounts where reg_no_norm='i95401';
  assert not exists(select from public.student_membership_requests where account=member_id);
  assert not exists(select from public.student_card_grants where reg_no_norm='i95401');
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.membership_visibility_set(true,null,now()-interval '1 day');
  assert public.membership_visibility(token) @> '{"visible":false,"card_access":true}';
  perform public.membership_visibility_set(true,now()+interval '1 day',null);
  assert public.membership_visibility(token) @> '{"visible":false,"card_access":true}';
  insert into public.student_device_bans(device_hash) values(encode(sha256(convert_to(token,'UTF8')),'hex'));
  assert public.membership_visibility(token)->>'card_access'='false';
  delete from public.student_device_bans where device_hash=encode(sha256(convert_to(token,'UTF8')),'hex');
  perform public.student_membership_admin_set(array['I95401'],public.community_academic_year(),false);
  assert public.student_card_verify(response->>'token')->>'valid'='false';
  assert public.membership_visibility(token)->>'card_access'='false';
  assert public.student_membership(token,'status','{}')->>'error'='membership_closed';
  perform public.membership_visibility_set(true,null,null);
  assert public.membership_visibility(token) @> '{"visible":true,"card_access":false}';
  assert public.student_membership(token,'status','{}')->>'enrollment_status'='not_requested';
end $test$;
rollback;
