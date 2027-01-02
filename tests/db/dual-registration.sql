-- Disposable fixtures only. Repeated numbers must retain identity and existing access.
begin;
do $test$
declare
 mgr uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); acc uuid; account2 uuid; ids uuid[]:='{}';
 yr integer:=public.community_academic_year(); args jsonb; res jsonb; stats jsonb; snapshot jsonb;
 batch uuid; lvl text; device text:=repeat('dual-registration-',3);
 first_row jsonb:='{"reg":"I97231","name":"Dual Student","spec":"BA","level":"L1"}';
 second_row jsonb:='{"reg":"I97232","name":"Manual Student","spec":"FC","level":"L3"}';
begin
 assert not has_function_privilege('anon','public.student_roster_finish_levels(uuid[])','execute');
 assert not has_function_privilege('authenticated','public.student_level_totals()','execute');
 insert into auth.users(id,email) values(mgr,'dual-owner@fixture.invalid'),(actor,'dual-staff@fixture.invalid');
 insert into public.user_roles(user_id,role) values(mgr,'admin');
 perform set_config('request.jwt.claim.sub',actor::text,true);
 set local role authenticated;
 begin perform public.student_roster_finish_levels(array[gen_random_uuid(),gen_random_uuid()]);raise exception 'unauthorized';
 exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 acc:=(public.student_owner('create',first_row)->>'id')::uuid;
 account2:=(public.student_owner('create',second_row)->>'id')::uuid;
 perform set_config('request.jwt.claim.sub','',true);
 set local role anon;
 args:=first_row||jsonb_build_object('device_type','computer','session_id',gen_random_uuid());
 assert public.student_gate(device,'login',args)->>'status'='approved';
 set local role authenticated;
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 res:=public.student_owner('create',first_row||'{"reg":"i97231","level":"L2"}');
 assert (res->>'id')::uuid=acc and res->>'merged_level'='true',res::text;
 assert res->'enrollments'='[{"spec":"BA","level":"L2"},{"spec":"BA","level":"L1"}]';
 assert public.student_study_status(device,args)->'enrollments'=res->'enrollments';
 perform public.community_api(device,'msgs','{"room":"class:BA:L1"}');
 perform public.community_api(device,'msgs','{"room":"class:BA:L2"}');
 assert public.student_admin('list','{"q":"I97231"}')->0->'enrollments'=res->'enrollments';
 begin perform public.student_owner('create',first_row);raise exception 'duplicate';exception when unique_violation then null;end;
 begin perform public.student_owner('create',first_row||'{"name":"Unrelated Person","level":"L3"}');raise exception 'wrong person';
 exception when others then if sqlerrm<>'roster_conflict' then raise;end if;end;
 begin perform public.student_owner('create',first_row||'{"level":"L3"}');raise exception 'third level';
 exception when others then if sqlerrm<>'multiple_enrollments' then raise;end if;end;
 stats:=public.student_admin('stats','{}')->'level_totals';
 assert stats->'by_level' @> '[{"key":"L1","count":1},{"key":"L2","count":1},{"key":"L3","count":1}]' and stats->>'dual'='1' and stats->>'students'='2',stats::text;
 snapshot:=public.student_owner('get',jsonb_build_object('id',acc));
 perform public.student_owner('update',first_row||jsonb_build_object('id',acc,'original',snapshot));
 assert jsonb_array_length(public.student_study_status(device,args)->'enrollments')=1;
 perform public.student_owner('block',jsonb_build_object('id',acc));
 begin perform public.student_owner('create',first_row||'{"level":"L2"}');raise exception 'blocked account';
 exception when others then if sqlerrm<>'account_unavailable' then raise;end if;end;
 perform public.student_owner('unblock',jsonb_build_object('id',acc));
 -- A manual student on a lower level list. Another number appears on two lists together.
 foreach lvl in array array['L2','L1'] loop
  batch:=(public.student_roster_replace_admin('begin',jsonb_build_object('spec','FC','level',lvl,'expected_rows',2))->>'upload_id')::uuid;
  ids:=array_append(ids,batch);
  perform public.student_roster_replace_admin('chunk',jsonb_build_object('upload_id',batch,'offset',0,'rows',
    case when lvl='L2' then '[{"r":"I97232","n":"Manual Student"},{"r":"I97233","n":"New Student"}]'::jsonb
     else '[{"r":"i97233","n":"New Student"},{"r":"I97233","n":"New Student"}]'::jsonb end));
 end loop;
 res:=public.student_roster_finish_levels(ids);
 assert res=public.student_roster_finish_levels(ids);
 assert res->1->>'dual_students'='2',res::text;
 assert public.student_owner('get',jsonb_build_object('id',account2))->'extra'='[{"spec":"FC","level":"L2"}]';
 reset role;
 assert (select count(*)=1 from public.student_accounts where reg_no_norm='i97232' and level='L3');
 assert (select count(*)=1 from public.student_roster where reg_no_norm='i97233' and level='L2');
 assert (select count(*)=1 from public.student_roster_extra where reg_no_norm='i97233' and level='L1');
 -- A primary official level remains available when the owner adds a lower one before first login.
 insert into public.student_roster(spec,level,academic_year,full_name,name_norm,reg_no,reg_no_norm)
  values('BA','L3',yr,'Pre Login',public.student_norm_name('Pre Login'),'I97234','i97234');
 res:=public.student_owner('create','{"name":"Pre Login","reg":"I97234","spec":"BA","level":"L2"}');
 assert res->'enrollments'='[{"spec":"BA","level":"L3"},{"spec":"BA","level":"L2"}]';
 assert (select count(*)=2 from public.community_account_scopes((res->>'id')::uuid));
 -- Fail the last group. The first group must not replace its old list either.
 ids:='{}';
 foreach lvl in array array['L1','L2'] loop
  batch:=(public.student_roster_replace_admin('begin',jsonb_build_object('spec','FC','level',lvl,'expected_rows',1))->>'upload_id')::uuid;
  ids:=array_append(ids,batch);
  if lvl='L1' then perform public.student_roster_replace_admin('chunk',jsonb_build_object('upload_id',batch,'offset',0,'rows','[{"n":"Not Applied","r":"I97235"}]'::jsonb)); end if;
 end loop;
 begin perform public.student_roster_finish_levels(ids);raise exception 'partial commit';
 exception when others then if sqlerrm<>'incomplete_upload' then raise;end if;end;
 assert not exists(select from public.student_roster where reg_no_norm='i97235');
 assert exists(select from public.student_roster_extra where reg_no_norm='i97233' and level='L1');
end $test$;
rollback;
