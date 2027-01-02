begin;
do $test$
declare
  owner_id uuid:=gen_random_uuid(); uid uuid; pid uuid; r text; got jsonb; cnt int;
  tok text:=repeat('fixture-moderator',3); staff text:=repeat('test-admin',5);
  reg text:='I98011'; mid bigint;
begin
  insert into auth.users(id,email) values(owner_id,'owner-rooms@example.invalid');
  insert into public.user_roles(user_id,role) values(owner_id,'admin');
  insert into public.student_accounts(reg_no,reg_no_norm,full_name,name_norm,spec,level,status)
    values(reg,public.student_norm_reg(reg),'Example Student','example student','BA','L1','approved') returning id into uid;
  insert into public.student_devices(token_hash,account) values(encode(sha256(convert_to(tok,'UTF8')),'hex'),uid);
  set local role anon;
  begin perform public.admin_room_scopes('list');raise exception 'guest access'; exception when insufficient_privilege then null;end;
  set local role authenticated;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  begin perform public.admin_room_scopes('grant',reg,'all',uid);raise exception 'non-admin grant'; exception when insufficient_privilege then null;end;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  got:=public.admin_room_scopes('preview',reg,'class:FC:L2');
  assert got->'rooms'='["class:FC:L2"]'::jsonb and got->>'account'=uid::text;
  assert public.admin_room_scopes('list')->'assignments'='[]'::jsonb;
  foreach r in array array['class:BA:M1','level:L9','one:dm:abc','spec:UNKNOWN','class:FC:L2:extra','one:group:abc'] loop
    begin perform public.admin_room_scopes('grant',reg,r,uid);raise exception 'unexpected scope';
    exception when others then if sqlerrm<>'bad_room' then raise;end if;end;
  end loop;
  begin perform public.admin_room_scopes('grant',reg,'all',gen_random_uuid());raise exception 'missing confirmation';
  exception when others then if sqlerrm<>'verify_student' then raise;end if;end;
  perform public.admin_room_scopes('grant',reg,'class:FC:L2',uid);
  perform public.admin_room_scopes('grant',reg,'class:FC:L2',uid);
  perform set_config('request.jwt.claim.sub','',true);
  got:=public.community_api(tok,'me');
  pid:=(got->>'id')::uuid;
  assert got->'room_moderators'='["class:FC:L2"]'::jsonb and got->>'admin'='false',got::text;
  assert got->'enrollments'='[{"spec":"BA","level":"L1"}]'::jsonb;
  assert public.community_api(tok,'room_state','{"room":"class:FC:L2"}')->>'can_manage'='true';
  perform public.community_api(tok,'room_lock','{"room":"class:FC:L2","locked":true}');
  foreach r in array array['spec:FC','level:L2','class:FC:L1','class:BA:L2'] loop
    begin perform public.community_api(tok,'room_state',jsonb_build_object('room',r)); raise exception 'unexpected access';
    exception when others then if sqlerrm<>'forbidden' then raise;end if;end;
  end loop;
  reset role;
  insert into public.community_messages(author,room,body) values(pid,'general','Unrelated') returning id into mid;
  begin perform public.community_api(tok,'admin_delete',jsonb_build_object('type','message','room','class:FC:L2','id',mid));raise exception 'cross-room action';
  exception when others then if sqlerrm<>'forbidden' then raise;end if;end;
  assert exists(select 1 from public.community_messages where id=mid);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.admin_room_scopes('grant',reg,'level:L2',uid);
  perform public.admin_room_scopes('grant',reg,'spec:IG',uid);
  perform public.community_api(staff,'set_room_moderator',jsonb_build_object('room','class:BA:L2','reg',reg,'enabled',true));
  perform set_config('request.jwt.claim.sub','',true);
  foreach r in array array['level:L2','class:FC:L2','class:BA:L2','spec:IG','class:IG:L1','class:IG:L3'] loop
    assert public.community_api(tok,'room_state',jsonb_build_object('room',r))->>'can_manage'='true',r;
  end loop;
  assert public.community_api(tok,'room_state','{"room":"general"}')->>'can_manage'='false';
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  got:=public.admin_room_scopes('grant',reg,'all',uid);
  cnt:=(got->>'total')::int;
  assert cnt>34;
  assert jsonb_array_length(public.admin_room_scopes('list')->'assignments')=5;
  perform set_config('request.jwt.claim.sub','',true);
  assert jsonb_array_length(public.community_api(tok,'me')->'room_moderators')=cnt;
  for r in select room from public.moderation_catalog() loop
    assert public.community_api(tok,'room_state',jsonb_build_object('room',r))->>'can_manage'='true',r;
  end loop;
  begin perform public.community_api(tok,'admin_list');raise exception 'moderator became staff';
  exception when others then if sqlerrm<>'forbidden' then raise; end if;end;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  foreach r in array array['all','level:L2','spec:IG'] loop
    perform public.admin_room_scopes('revoke',reg,r,uid);
  end loop;
  perform set_config('request.jwt.claim.sub','',true);
  assert public.community_api(tok,'me')->'room_moderators'='["class:BA:L2","class:FC:L2"]'::jsonb;
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  perform public.admin_room_scopes('revoke',reg,'class:FC:L2',uid);
  perform public.community_api(staff,'set_room_moderator',jsonb_build_object('room','class:BA:L2','reg',reg,'enabled',false));
  perform set_config('request.jwt.claim.sub','',true);
  assert public.community_api(tok,'me')->'room_moderators'='[]'::jsonb;
  begin perform public.community_api(tok,'msgs','{"room":"class:FC:L2"}'); raise exception 'revoked moderator';
  exception when others then if sqlerrm<>'forbidden' then raise; end if;end;
end $test$;
rollback;
