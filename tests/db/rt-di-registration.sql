-- Exercise the public student flows on disposable fixtures only.
begin;
do $test$
declare
 mgr uuid:=gen_random_uuid(); b uuid; uid uuid; sp text; n int:=0;
 reg text; nm text; device text; args jsonb; got jsonb; expected jsonb;
begin
 insert into auth.users(id,email) values(mgr,'tracks@fixture.invalid');
 insert into public.user_roles(user_id,role) values(mgr,'admin');
 assert (select count(*)=7 from public.moderation_catalog() where spec in ('RT','DI'));
 foreach sp in array array['RT','DI'] loop
   n:=n+1;
   reg:='I9831'||n; nm:='Roster Student '||sp;
   perform set_config('request.jwt.claim.sub',mgr::text,true);
   set local role authenticated;
   assert public.community_is_valid_class_room('class:'||sp||':L1')=(sp='DI');
   assert public.community_is_valid_class_room('class:'||sp||':L2');
   assert public.community_is_valid_class_room('class:'||sp||':L3');
   if sp='RT' then
     begin
       perform public.student_roster_replace_admin('begin',jsonb_build_object('spec',sp,'level','L1','expected_rows',1));
       raise exception 'Rejected level accepted';
     exception when others then if sqlerrm<>'bad_level' then raise; end if; end;
     begin
       perform public.student_admin('import',jsonb_build_object('spec',sp,'level','L1','rows','[]'::jsonb));
       raise exception 'Legacy import accepted L1';
     exception when others then if sqlerrm<>'bad_level' then raise; end if; end;
   else
     b:=(public.student_roster_replace_admin('begin','{"spec":"DI","level":"L1","expected_rows":1}')->>'upload_id')::uuid;
     perform public.student_roster_replace_admin('chunk',jsonb_build_object('upload_id',b,'offset',0,
       'rows','[{"r":"I98340","n":"First Year Student"}]'::jsonb));
     got:=public.student_roster_replace_admin('finish',jsonb_build_object('upload_id',b,'report_conflicts',true));
     assert got @> '{"added_students":1}',got::text;
   end if;
   b:=(public.student_roster_replace_admin('begin',jsonb_build_object('spec',sp,'level','L2','expected_rows',1))->>'upload_id')::uuid;
   perform public.student_roster_replace_admin('chunk',jsonb_build_object('upload_id',b,'offset',0,
     'rows',jsonb_build_array(jsonb_build_object('r',reg,'n',nm))));
   got:=public.student_roster_replace_admin('finish',jsonb_build_object('upload_id',b,'report_conflicts',true));
   assert got @> '{"added_students":1}',got::text;
   args:=jsonb_build_object('reg','I9832'||n,'name','Owner Student '||sp,'spec',sp,'level','L3',
      'secondary',jsonb_build_object('spec',sp,'level','L2'));
   if sp='RT' then
     begin
       perform public.student_owner('create',args||'{"level":"L1"}');
       raise exception 'Accepted L1 as primary';
     exception when invalid_parameter_value then null; end;
     begin
       perform public.student_owner('create',jsonb_set(args,'{secondary,level}','"L1"'));
       raise exception 'Accepted L1 as secondary';
     exception when invalid_parameter_value then null; end;
   else
     got:=public.student_owner('create','{"reg":"I98341","name":"First Manual Student","spec":"DI","level":"L1"}');
     assert got->>'id' is not null,got::text;
     got:=public.student_owner('create','{"reg":"I98342","name":"Two Year Student","spec":"DI","level":"L2","secondary":{"spec":"DI","level":"L1"}}');
     assert got->>'id' is not null,got::text;
     got:=public.student_admin('list','{"q":"I98342"}')->0;
     assert got->'enrollments' @> '[{"spec":"DI","level":"L1"},{"spec":"DI","level":"L2"}]',got::text;
   end if;
   got:=public.student_owner('create',args);
   assert got->>'id' is not null,got::text;
   perform set_config('request.jwt.claim.sub','',true);
   set local role anon;
   device:=repeat('rt-di-roster-'||sp,3);
   args:=jsonb_build_object('session_id',gen_random_uuid(),'device_type','computer','reg',reg,'name',nm);
   got:=public.student_gate(device,'lookup',args);
   assert got @> '{"found":true}',got::text;
   got:=public.student_gate(device,'login',args);
   assert got @> jsonb_build_object('status','approved','spec',sp,'level','L2'),got::text;
   expected:=jsonb_build_array(jsonb_build_object('spec',sp,'level','L2'));
   got:=public.student_study_status(device,args);
   assert got->'enrollments'=expected,got::text;
   perform public.community_api(device,'msgs',jsonb_build_object('room','class:'||sp||':L2'));
   begin
     perform public.community_api(device,'msgs',jsonb_build_object('room','class:'||sp||':L1'));
     raise exception 'Unexpected class access';
   exception when others then if sqlerrm<>(case when sp='RT' then 'bad_room' else 'forbidden' end) then raise; end if; end;
   reset role;
   select id into strict uid from public.student_accounts where reg_no=reg;
   assert (select count(*)=1 and bool_and(scopes @> expected) from public.student_login_events where account=uid);
   set local role anon;
   device:=repeat('rt-di-owner-'||sp,3);
   args:=jsonb_build_object('session_id',gen_random_uuid(),'device_type','computer','reg','I9832'||n,'name','Owner Student '||sp);
   got:=public.student_gate(device,'login',args);
   assert got @> jsonb_build_object('status','approved','spec',sp,'level','L3'),got::text;
   got:=public.student_study_status(device,args);
   assert jsonb_array_length(got->'enrollments')=2 and got->'enrollments' @> expected,got::text;
   perform public.community_api(device,'msgs',jsonb_build_object('room','class:'||sp||':L2'));
   perform public.community_api(device,'msgs',jsonb_build_object('room','class:'||sp||':L3'));
   device:=repeat('rt-di-create-'||sp,3);
   args:=jsonb_build_object('session_id',gen_random_uuid(),'device_type','computer','reg','I9833'||n,'name','New Student '||sp,'spec',sp);
   got:=public.student_gate(device,'create',args||'{"level":"M1"}');
   assert got @> '{"error":"bad_scope"}',got::text;
   got:=public.student_gate(device,'create',args||'{"level":"L1"}');
   if sp='RT' then
     assert got @> '{"error":"bad_scope"}',got::text;
     got:=public.student_gate(device,'create',args||'{"level":"L3"}');
     assert got @> '{"status":"approved","spec":"RT","level":"L3"}',got::text;
   else
     assert got @> '{"status":"approved","spec":"DI","level":"L1"}',got::text;
     device:=repeat('first-year-device-',3);
     args:=jsonb_build_object('session_id',gen_random_uuid(),'device_type','computer','reg','I98340','name','First Year Student');
     got:=public.student_gate(device,'login',args);
     assert got @> '{"status":"approved","spec":"DI","level":"L1"}',got::text;
     got:=public.student_study_status(device,args);
     assert got->'enrollments'='[{"spec":"DI","level":"L1"}]'::jsonb,got::text;
     perform public.community_api(device,'msgs','{"room":"class:DI:L1"}');
     begin
       perform public.community_api(device,'msgs','{"room":"class:DI:L2"}');
       raise exception 'First year student received L2';
     exception when others then if sqlerrm<>'forbidden' then raise; end if; end;
   end if;
   reset role;
 end loop;
end $test$;
rollback;
