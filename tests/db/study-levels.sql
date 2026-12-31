begin;
do $test$
declare
  yr int:=public.community_academic_year();
  manager uuid:=gen_random_uuid();
  batch uuid;
  token text:=repeat('academic-scopes-',3);
  args jsonb:=jsonb_build_object('session_id',gen_random_uuid(),'device_type','computer','reg','I93543','name','Dual Student');
  uid uuid;
  got jsonb;
  expected jsonb:='[{"spec":"BA","level":"L2"},{"spec":"BA","level":"L3"}]';
  scope text;
begin
  insert into auth.users(id,email) values(manager,'multiple-levels@fixture.invalid');
  insert into public.user_roles(user_id,role) values(manager,'admin');
  perform set_config('request.jwt.claim.sub',manager::text,true);
  foreach scope in array array['L3','L2'] loop
    batch := (public.student_roster_replace_admin('begin',jsonb_build_object('spec','BA','level',scope,'expected_rows',1))->>'upload_id')::uuid;
    perform public.student_roster_replace_admin('chunk',jsonb_build_object('upload_id',batch,'offset',0,'rows','[{"n":"Dual Student","r":"I93543"}]'::jsonb));
    perform public.student_roster_replace_admin('finish',jsonb_build_object('upload_id',batch));
    -- Emulate the end of each independent PostgREST import within this transaction.
    drop table pg_temp._sr_affected, pg_temp._sr_scopes, pg_temp._sr_removed_scope;
  end loop;
  perform set_config('request.jwt.claim.sub','',true);
  set local role anon;
  got:=public.student_gate(token,'login',args);
  assert got->>'status'='approved',got::text;
  got:=public.student_study_status(token,args||'{"spec":"IG","level":"L1","reg":"I99000"}');
  assert got->>'reg'='I93543' and got->>'level'='L3' and got->'enrollments' @> expected
    and jsonb_array_length(got->'enrollments')=2,got::text;
  assert not public.student_study_status(token||'wrong',args) ? 'enrollments';
  assert not public.student_study_status(token,'{}') ? 'enrollments';
  reset role;
  select id into strict uid from public.student_accounts where reg_no='I93543';
  assert (select count(*)=1 and bool_and(scopes @> expected) from public.student_login_events where account=uid);
  insert into public.student_account_enrollments(account,spec,level,academic_year)
    values(uid,'BA','L1',yr-1),(uid,'BA','L2',yr) on conflict do nothing;
  got:=public.community_api(token,'me','{}');
  assert jsonb_array_length(got->'enrollments')=2 and got->'enrollments' @> expected,got::text;
  foreach scope in array array['level:L2','level:L3','class:BA:L2','class:BA:L3'] loop
    perform public.community_api(token,'msgs',jsonb_build_object('room',scope));
  end loop;
  foreach scope in array array['level:L1','class:BA:L1','class:FC:L2'] loop
    begin
      perform public.community_api(token,'msgs',jsonb_build_object('room',scope));
      raise exception 'Unexpected room access %',scope;
    exception when others then if sqlerrm <> 'forbidden' then raise; end if; end;
  end loop;
  perform set_config('request.jwt.claim.sub',manager::text,true);
  batch := (public.student_roster_replace_admin('begin','{"spec":"BA","level":"L2","expected_rows":1}')->>'upload_id')::uuid;
  perform public.student_roster_replace_admin('chunk',jsonb_build_object('upload_id',batch,'offset',0,'rows','[{"n":"Other Student","r":"I93544"}]'::jsonb));
  perform public.student_roster_replace_admin('finish',jsonb_build_object('upload_id',batch));
  perform set_config('request.jwt.claim.sub','',true);
  got:=public.student_study_status(token,args);
  assert got->'enrollments'='[{"spec":"BA","level":"L3"}]'::jsonb,got::text;
  assert public.community_api(token,'me','{}')->'enrollments'=got->'enrollments';
  perform public.community_api(token,'msgs','{"room":"class:BA:L3"}');
  begin
    perform public.community_api(token,'msgs','{"room":"class:BA:L2"}');
    raise exception 'Removed room still accessible';
  exception when others then if sqlerrm <> 'forbidden' then raise; end if; end;
  assert (select count(*)=1 and bool_and(scopes @> expected) from public.student_login_events where account=uid),'Lost historical scope or counted a heartbeat';
  perform public.student_gate(token,'logout',args);
  assert not public.student_study_status(token,args) ? 'enrollments';
end $test$;
rollback;
