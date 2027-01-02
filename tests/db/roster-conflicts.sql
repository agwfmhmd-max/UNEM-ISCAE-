-- Only synthetic, rolled-back records. The helper stages an upload as the active user.
begin;
create function pg_temp.stage_conflicts(sp text,lv text,items jsonb) returns uuid language plpgsql as $$
declare id uuid;
begin
 id:=(public.student_roster_replace_admin('begin',jsonb_build_object(
    'spec',sp,'level',lv,'expected_rows',jsonb_array_length(items)))->>'upload_id')::uuid;
 perform public.student_roster_replace_admin('chunk',jsonb_build_object('upload_id',id,'offset',0,'rows',items));
 return id;
end $$;

do $test$
declare
 mgr uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); batch uuid; id2 uuid; report jsonb; acc uuid;
 yr int:=public.community_academic_year(); rn text:='i96103';
begin
 assert not has_function_privilege('anon','public.student_roster_conflicts(uuid[],jsonb)','execute');
 assert not has_function_privilege('authenticated','public.student_roster_conflicts(uuid[],jsonb)','execute');
 insert into auth.users(id,email) values(mgr,'report-a@fixture.invalid'),(other,'report-b@fixture.invalid');
 insert into public.user_roles(user_id,role) values (mgr,'admin'),(other,'admin');
 insert into public.student_roster(spec,level,academic_year,full_name,name_norm,reg_no,reg_no_norm)
 values('FC','L2',yr,'Stored Student',public.student_norm_name('Stored Student'),'I96101','i96101'),
       ('BA','L3',yr,'Second Student',public.student_norm_name('Second Student'),'I96102','i96102');
 insert into public.student_roster_extra(reg_no_norm,spec,level,academic_year) values('i96102','BA','L2',yr);
 insert into public.student_accounts(reg_no,reg_no_norm,full_name,name_norm,spec,level,status,source)
 values('I96101','i96101','Stored Student Example',public.student_norm_name('Stored Student Example'),'FC','L2','approved','roster'),
       ('I96103',rn,'Manual Student',public.student_norm_name('Manual Student'),'IG','L2','approved','manual');
 select id into acc from public.student_accounts where reg_no_norm=rn;
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 set local role authenticated;
 batch:=pg_temp.stage_conflicts('FC','L2','[
   {"n":"Wrong Person","r":"i96101"},{"n":"Second Student","r":"I96102"},
   {"n":"Manual Student","r":"I96103"},{"n":"Fresh Student","r":"I96104"},
   {"n":"First Name","r":"I96105"},{"n":"Another Person","r":"i96105"}]');
 perform set_config('request.jwt.claim.sub',other::text,true);
 begin
   perform public.student_roster_replace_admin('finish',jsonb_build_object('upload_id',batch,'report_conflicts',true));
   raise exception 'batch from another admin exposed';
 exception when others then if sqlerrm<>'upload_not_found' then raise;end if;end;
 perform set_config('request.jwt.claim.sub',mgr::text,true);
 report:=public.student_roster_replace_admin('finish',jsonb_build_object('upload_id',batch,'report_conflicts',true));
 assert report->>'error'='duplicate_name_conflict' and report->>'conflicts'='4',report::text;
 assert report->'issues' @> '[
  {"reg":"I96101","name_conflict":true,"entries":[{"source":"upload","name":"Wrong Person"},
     {"source":"roster","name":"Stored Student"},{"source":"account","name":"Stored Student Example"}]},
  {"reg":"I96102","level_conflict":true,"entries":[{"spec":"BA","level":"L2"},{"spec":"FC","level":"L2"}]},
  {"reg":"I96103","level_conflict":true,"entries":[{"source":"account","spec":"IG","level":"L2"}]},
  {"reg":"I96105","name_conflict":true,"entries":[{"name":"Another Person"},{"name":"First Name"}]}
 ]'::jsonb,report::text;
 assert position('I96104' in report::text)=0;
 reset role;
 assert not exists(select from public.student_roster where reg_no_norm in ('i96103','i96104','i96105'));
 assert exists(select from public.student_roster_import_batches where id=batch and status='open' and result is null);
 assert (select count(*)=1 from public.community_account_scopes(acc));
 -- New numbers in two different groups must be checked together before either is written.
 batch:=pg_temp.stage_conflicts('BA','L1','[{"n":"New Person","r":"I96106"},{"n":"One Name","r":"I96107"}]');
 id2:=pg_temp.stage_conflicts('FC','L1','[{"n":"New Person","r":"I96106"},{"n":"Different Student","r":"I96107"}]');
 report:=public.student_roster_finish_levels(array[id2,batch]);
 assert report->>'conflicts'='2' and report->'issues' @> '[{"reg":"I96106","level_conflict":true},
   {"reg":"I96107","name_conflict":true}]'::jsonb,report::text;
 assert not exists(select from public.student_roster where reg_no_norm in ('i96106','i96107'));
 -- Existing API for older clients may not silently create a second specialization.
 report:=public.student_admin('import','{"level":"L2","spec":"IG","rows":[{"r":"I96102","n":"Second Student"}]}');
 assert report->>'error'='roster_level_conflict',report::text;
 -- Reordering the same name is not a conflict. Repeated uploads preserve both real levels.
 batch:=pg_temp.stage_conflicts('BA','L2','[{"n":"Student Second","r":"i96102"},{"n":"Second Student","r":"I96102"}]');
 report:=public.student_roster_replace_admin('finish',jsonb_build_object('upload_id',batch,'report_conflicts',true));
 assert report @> '{"existing_students":1,"added_students":0,"duplicates_ignored":1,"dual_students":1}'::jsonb,report::text;
 assert (select count(*)=1 from public.student_roster_extra where reg_no_norm='i96102' and academic_year=yr);
 assert (select count(*)=1 from public.student_roster where reg_no_norm='i96102' and level='L3');
end $test$;
rollback;
