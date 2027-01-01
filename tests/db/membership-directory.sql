-- Disposable transactions only. Mock over 300 grant holders, an active account and a pending request.
begin;
do $test$
declare
  manager uuid:=gen_random_uuid(); delegate_id uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid();
  student uuid; result jsonb; baseline int; yr int:=public.community_academic_year();
begin
  assert not has_function_privilege('anon','public.membership_admin_directory()','execute');
  insert into auth.users(id,email) values(manager,'directory-admin@fixture.invalid'),
    (delegate_id,'directory-cards@fixture.invalid'),(other_id,'directory-other@fixture.invalid');
  insert into public.user_roles(user_id,role) values(manager,'admin');
  insert into public.supervisor_permissions(email,manage_cards) values('directory-cards@fixture.invalid',true);
  perform set_config('request.jwt.claim.sub',manager::text,true);
  baseline:=jsonb_array_length(public.membership_admin_directory());
  insert into public.student_accounts(reg_no,reg_no_norm,full_name,name_norm,spec,level,status,card_enabled,card_enabled_at)
    values('I96000','i96000','First Member','first member','BA','L1','approved',true,'2010-01-01') returning id into student;
  insert into public.student_account_enrollments(account,spec,level,academic_year)
    values(student,'FC','L2',yr),(student,'BA','L3',yr-1);
  insert into public.student_roster(spec,level,full_name,name_norm,reg_no,reg_no_norm)
    select 'BA','L2','Test Student','test student','I'||i,'i'||i from generate_series(96001,96310) i;
  insert into public.student_card_grants(reg_no,reg_no_norm,enabled_at)
    select 'I'||i,'i'||i,'2020-01-01'::timestamptz+i*interval '1 second' from generate_series(96000,96310) i;
  insert into public.student_accounts(reg_no,reg_no_norm,full_name,name_norm,spec,level,status)
    values('I96400','i96400','Pending Member','pending member','FC','L1','approved') returning id into student;
  insert into public.student_membership_requests(account,academic_year) values(student,yr);
  set local role authenticated;
  result:=public.membership_admin_directory();
  assert jsonb_array_length(result)=baseline+311;
  assert result->0->>'reg_no'='I96000';
  assert result->0->'studies'='[{"spec":"BA","level":"L1"},{"spec":"FC","level":"L2"}]'::jsonb;
  assert not (result->0 ?| array['account','membership_phone','membership_photo','card_token']);
  assert result @> '[{"reg_no":"I96310","full_name":"Test Student"}]'::jsonb;
  assert not result @> '[{"reg_no":"I96400"}]'::jsonb;
  perform set_config('request.jwt.claim.sub',delegate_id::text,true);
  perform set_config('request.jwt.claims','{"email":"directory-cards@fixture.invalid"}',true);
  assert public.membership_admin_directory()=result;
  perform set_config('request.jwt.claim.sub',other_id::text,true);
  perform set_config('request.jwt.claims','{"email":"directory-other@fixture.invalid"}',true);
  begin
    perform public.membership_admin_directory();
    raise exception 'directory without permission';
  exception when others then if sqlerrm<>'forbidden' then raise; end if;end;
end $test$;
rollback;
