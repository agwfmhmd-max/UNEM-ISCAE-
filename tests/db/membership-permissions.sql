-- Isolated roles and roster. Exercise the same RPCs as the two dashboard panels.
begin;
do $test$
declare
  uploader uuid:=gen_random_uuid(); viewer uuid:=gen_random_uuid(); manager uuid:=gen_random_uuid();
  result jsonb; stamp timestamptz; ticket text;
  device text:=repeat('test-import-student-',3);
begin
  assert not has_function_privilege('anon','public.membership_upload(text[],integer)','execute');
  assert not has_function_privilege('authenticated','public.membership_allowed(text)','execute');
  insert into auth.users(id,email) values (uploader,'import@fixture.invalid'),(viewer,'list@fixture.invalid'),
    (manager,'membership-owner@fixture.invalid');
  insert into public.user_roles(user_id,role) values(manager,'admin');
  insert into public.supervisor_permissions(email,upload_memberships,view_memberships)
    values('import@fixture.invalid',true,false),('list@fixture.invalid',false,true);
  insert into public.student_roster(spec,level,full_name,name_norm,reg_no,reg_no_norm)
    select 'BA','L1','First Student',public.student_norm_name('First Student'),'I'||i,'i'||i from generate_series(97001,97004) i;
  insert into public.student_accounts(reg_no,reg_no_norm,full_name,name_norm,spec,level,status)
    values ('I97001','i97001','First Student','first student','BA','L1','approved'),
           ('I97004','i97004','Other Student','other student','BA','L1','rejected');
  perform set_config('request.jwt.claim.sub',manager::text,true);
  perform public.membership_visibility_set(false,null,null);
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',uploader::text,true);
  perform set_config('request.jwt.claims','{"email":"import@fixture.invalid"}',true);
  assert public.get_my_supervisor_permissions() @> '{"upload_memberships":true,"view_memberships":false}';
  begin
    perform public.membership_admin_directory(); raise exception 'uploader read directory';
  exception when others then if sqlerrm<>'forbidden' then raise; end if; end;
  begin
    perform public.membership_upload(array['I97001'],public.community_academic_year()+1); raise exception 'wrong year';
  exception when others then if sqlerrm<>'forbidden' then raise; end if; end;
  result:=public.membership_upload(array['I97001',' i97001 ','I97002','I97004','I97005']);
  assert result='{"received":4,"matched":2}'::jsonb;
  reset role;
  select card_enabled_at,card_token into strict stamp,ticket from public.student_accounts
    where reg_no_norm='i97001' and card_enabled and card_enabled_by=uploader;
  assert ticket is not null and stamp is not null;
  assert exists(select from public.student_card_grants where reg_no_norm='i97002' and enabled_by=uploader);
  assert not exists(select from public.student_card_grants where reg_no_norm in ('i97003','i97004','i97005'));
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  perform set_config('request.jwt.claims','{"email":"list@fixture.invalid"}',true);
  assert public.membership_admin_directory() @> '[{"reg_no":"I97001"},{"reg_no":"I97002"}]';
  begin
    perform public.membership_upload(array['I97003']); raise exception 'viewer could upload';
  exception when others then if sqlerrm<>'forbidden' then raise; end if; end;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  perform public.membership_upload(array['I97001','I97002'],public.community_academic_year());
  reset role;
  assert exists(select from public.student_accounts where reg_no_norm='i97001' and card_enabled_by=uploader
    and card_token=ticket and card_enabled_at=stamp);
  assert exists(select from public.student_card_grants where reg_no_norm='i97002' and enabled_by=uploader);
  update public.supervisor_permissions set upload_memberships=false where email='import@fixture.invalid';
  perform set_config('request.jwt.claim.sub',uploader::text,true);
  perform set_config('request.jwt.claims','{"email":"import@fixture.invalid"}',true);
  begin
    perform public.membership_upload(array['I97003']); raise exception 'revoked upload';
  exception when others then if sqlerrm<>'forbidden' then raise; end if; end;
  perform set_config('request.jwt.claim.sub','',true);
  set local role anon;
  assert public.student_gate(device,'login',jsonb_build_object('session_id',gen_random_uuid(),'device_type','computer',
      'reg','I97002','name','First Student'))->>'status'='approved';
  assert public.student_membership(device,'status','{}')->>'error'='membership_closed';
  reset role;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  perform set_config('request.jwt.claims','{}',true);
  perform public.membership_visibility_set(true,null,null);
  perform set_config('request.jwt.claim.sub','',true);
  set local role anon;
  result:=public.student_membership(device,'status','{}');
  assert result @> '{"approved":true,"card_enabled":true,"enrollment_status":"approved"}';
  assert result->>'phone' is null and result->>'token' is not null;
  assert public.student_card_verify(result->>'token')->>'valid'='true';
end $test$;
rollback;
