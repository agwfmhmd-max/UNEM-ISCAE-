-- Only simulated accounts inside an isolated, rolled-back transaction.
begin;
insert into auth.users(id,email) values
 ('27000000-0000-4000-8100-000000000001','report-owner@fixture.invalid'),
 ('27000000-0000-4000-8100-000000000002','report-delegate@fixture.invalid');
insert into public.user_roles(user_id,role) values ('27000000-0000-4000-8100-000000000001','admin');
update public.platform_settings set value_boolean=true where key='student_registration_enabled';
do $test$
declare
  tok text := repeat('login-fixture',4);
  args jsonb := jsonb_build_object('name','Fixture Login','reg','I98321','spec','BA','level','L2',
                                  'session_id',gen_random_uuid(),'device_type','phone');
  student uuid;
  other uuid;
  payload jsonb;
begin
  set local role anon;
  begin
    perform public.admin_student_logins(current_date,current_date);
    raise exception 'Guest could read login events';
  exception when insufficient_privilege then null; end;
  payload:=public.student_gate(tok,'create',args);
  assert payload->>'status'='approved',payload::text;
  perform public.student_gate(tok,'lookup',args);
  perform public.student_gate(tok,'status',args);
  perform public.student_gate(tok,'status',args||jsonb_build_object('session_id',gen_random_uuid()));
  payload:=public.student_gate(tok,'login',args||'{"name":"Wrong Person"}');
  assert payload ? 'error',payload::text;
  payload:=public.student_gate(tok||'other','login',args||jsonb_build_object('session_id',gen_random_uuid()));
  assert payload->>'error'='device_in_use',payload::text;
  reset role;
  select id into strict student from public.student_accounts where reg_no='I98321';
  assert (select count(*)=1 from public.student_login_events where account=student),'heartbeat, lookup or rejected attempt counted';
  -- Changing level must not reclassify old events. Login on an already known device counts again.
  update public.student_accounts set level='L3' where id=student;
  payload:=public.student_gate(tok,'login',args-'level'-'spec');
  assert payload->>'status'='approved',payload::text;
  perform public.student_gate(tok,'logout',args);
  assert (select count(*)=2 from public.student_login_events where account=student);
  assert (select count(*)=1 from public.student_login_events where account=student and scopes#>>'{0,level}'='L2');
  insert into public.student_accounts(reg_no,reg_no_norm,full_name,name_norm,spec,level,status)
    values('I98322','i98322','Fixture Two','fixture two','IG','L3','pending') returning id into other;
  insert into public.student_devices(token_hash,account) values('pending-fixture',other);
  assert not exists(select 1 from public.student_login_events where account=other);
  update public.student_accounts set status='approved',promo=24 where id=other;
  update public.student_devices set account=other where token_hash='pending-fixture';
  assert (select scopes#>>'{0,level}'='Sortants · Promo 24' from public.student_login_events where account=other);
  update public.student_login_events set signed_in_at=case when account=other then timestamptz '2031-01-31 23:59:59.999+00'
    when scopes#>>'{0,level}'='L2' then timestamptz '2031-01-30 00:00+00' else timestamptz '2031-01-31 12:05:59+00' end
    where account in (student,other);
  insert into public.student_login_events(account,scopes,signed_in_at)
    select student,'[{"spec":"BA","level":"L3"},{"spec":"FC","level":"L2"}]'::jsonb,'2031-02-01 00:00+00' from generate_series(1,28);

  set local role authenticated;
  perform set_config('request.jwt.claim.sub','27000000-0000-4000-8100-000000000001',true);
  perform public.save_supervisor('report-delegate@fixture.invalid',public.get_my_supervisor_permissions()-'view_student_logins',false,null);
  perform set_config('request.jwt.claim.sub','27000000-0000-4000-8100-000000000002',true);
  assert public.has_supervisor_permission('view_analytics');
  begin
    perform public.admin_student_logins('2031-01-30','2031-01-31');
    raise exception 'A supervisor with delegated permissions could read login history';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from public.student_login_events;
    raise exception 'Direct table access';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','27000000-0000-4000-8100-000000000001',true);
  set local timezone='Asia/Tokyo';
  payload:=public.admin_student_logins('2031-01-30','2031-01-31');
  assert payload->'summary' @> '{"visits":3,"students":2}',payload::text;
  assert jsonb_array_length(payload#>'{summary,groups}')=3 and jsonb_array_length(payload#>'{summary,days}')=2;
  assert payload#>>'{summary,hours,0,hour}'='0' and payload#>>'{summary,hours,2,hour}'='23';
  assert payload#>>'{rows,0,reg}'='I98322' and payload#>>'{rows,1,name}'='Fixture Login';
  assert not ((payload#>'{rows,0}') ?| array['device_hash','token_hash','account','session_id','id']);
  payload:=public.admin_student_logins('2031-01-30','2031-01-31','12:05','12:05','BA','L3','login');
  assert payload#>>'{summary,visits}'='1' and payload#>>'{rows,0,reg}'='I98321',payload::text;
  payload:=public.admin_student_logins('2031-01-30','2031-01-31','22:00','23:59','IG','Sortants','i98322');
  assert payload#>>'{summary,visits}'='1';
  payload:=public.admin_student_logins('2031-01-30','2031-01-31',p_level=>'M2');
  assert payload#>>'{summary,students}'='0' and payload->'rows'='[]'::jsonb;
  payload:=public.admin_student_logins('2031-02-01','2031-02-01');
  assert payload#>>'{summary,visits}'='28' and jsonb_array_length(payload->'rows')=25;
  payload:=public.admin_student_logins('2031-02-01','2031-02-01',
      p_before_at=>(payload#>>'{next,at}')::timestamptz,p_before_id=>(payload#>>'{next,id}')::bigint);
  assert jsonb_array_length(payload->'rows')=3 and payload->>'next' is null;
  payload:=public.admin_student_logins('2031-02-01','2031-02-01',p_spec=>'BA',p_level=>'L2');
  assert payload#>>'{summary,visits}'='0','Mixed two different study tracks';
  payload:=public.admin_student_logins('2031-02-01','2031-02-01',p_spec=>'FC',p_level=>'L2');
  assert payload#>>'{summary,visits}'='28' and payload#>>'{summary,students}'='1';
  assert jsonb_array_length(payload#>'{summary,groups}')=1 and jsonb_array_length(payload#>'{rows,0,scopes}')=2;
  begin
    perform public.admin_student_logins('2031-01-01','2031-06-01');
    raise exception 'Date limit ignored';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.admin_student_logins('2031-01-01','2031-01-01','23:00','01:00');
    raise exception 'Reversed time';
  exception when invalid_parameter_value then null; end;
  reset role;
  delete from public.student_accounts where id=student;
  assert not exists(select 1 from public.student_login_events where account=student);
end $test$;
rollback;
