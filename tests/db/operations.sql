-- Synthetic identities and empty notices exist only inside this rolled-back fixture.
begin;
insert into auth.users(id,email) values
 ('10000000-0000-4000-8100-000000000001','owner@fixture.invalid'),
 ('10000000-0000-4000-8100-000000000002','supervisor@fixture.invalid'),
 ('10000000-0000-4000-8100-000000000003','assistant@fixture.invalid');
insert into public.user_roles(user_id,role) values ('10000000-0000-4000-8100-000000000001','admin');
set local role authenticated;
do $test$
declare v timestamptz; p jsonb;
begin
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8100-000000000001',true);
 p:=public.get_my_supervisor_permissions();
 assert (select count(*) from jsonb_each(p))=28;
 assert p @> '{"upload_memberships":true,"view_memberships":true}';
 assert (p->>'manage_feedback')::boolean;
 v:=public.save_supervisor('supervisor@fixture.invalid',p,false,null);
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8100-000000000002',true);
 assert public.has_supervisor_permission('manage_cards');
 begin
  perform public.membership_visibility_set(false,null,null);
  raise exception 'A delegated card manager changed the global membership switch';
 exception when others then
  if sqlerrm<>'forbidden' then raise; end if;
 end;
 assert public.has_supervisor_permission('manage_supervisors');
 assert public.has_supervisor_permission('upload_memberships') and public.has_supervisor_permission('view_memberships');
 begin
  perform public.save_supervisor('assistant@fixture.invalid','{"upload_memberships":true}',false,null);
  raise exception 'upload right delegated by a non-owner';
 exception when others then if sqlerrm<>'forbidden' then raise; end if; end;
 assert (select count(*) from public.supervisor_events)=1;
 perform public.student_admin('stats','{}');
 perform public.save_supervisor('assistant@fixture.invalid','{"manage_schedules":true}',false,null);
 perform public.review_publication('retry','schedules','{}');
 assert (select count(*) from public.iscae_runs where outcome='queued')=1;
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8100-000000000003',true);
 assert public.has_supervisor_permission('manage_schedules');
 assert not public.has_supervisor_permission('manage_results');
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8100-000000000001',true);
 v:=public.save_supervisor('supervisor@fixture.invalid','{}',true,v);
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8100-000000000002',true);
 assert public.get_my_supervisor_permissions()='{}'::jsonb;
 perform set_config('request.jwt.claim.sub','10000000-0000-4000-8100-000000000001',true);
 perform public.save_supervisor('supervisor@fixture.invalid','{"manage_automations":true,"manage_schedules":true}',false,v);
 assert (select count(*) from public.supervisor_events)=4;
end $test$;
reset role;
-- This fixture references an actual timetable and no student or marks.
insert into public.iscae_publications(digest,kind,source_url,notice_url,pages,reason)
 values('6cada7b1ee6b5584856e409b54ea5d9c8ece7e98f1ab659c8b7b92aa34bb100b','schedules','https://www.iscae.mr/storage/avis/tgara44r0AaBgeU2mjoIFYDIZGgpI1jitLXDBmkw.pdf','https://www.iscae.mr/avis/emplois-du-temps-a-partir-du-02-novembre-2026',36,'ambiguous');
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8100-000000000002',true);
do $$ begin
 assert public.official_feed('schedules')='[]'::jsonb;
 perform public.review_publication('approve','6cada7b1ee6b5584856e409b54ea5d9c8ece7e98f1ab659c8b7b92aa34bb100b','{"level":"ALL","semester":"ALL","track":"ALL","academic_year":"2026-2027"}');
 assert jsonb_array_length(public.official_feed('schedules'))=1;
 assert public.official_feed('results')='[]'::jsonb;
end $$;
reset role;
do $$ begin assert (select count(*) from public.iscae_outbox)=2; end $$;
rollback;
