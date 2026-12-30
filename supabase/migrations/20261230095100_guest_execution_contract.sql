-- Narrow guest execution without dropping tables, changing RLS or replacing student RPCs.
-- PUBLIC includes anon. Preserve authenticated access to existing application helpers.
begin;
do $contract$
declare routine regprocedure;
begin
  for routine in
    select p.oid::regprocedure
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.prokind='f' and p.proname=any(array[
      'community_cleanup_deleted_message_media','community_current_promo',
      'community_has_mention_all','community_is_valid_class_room',
      'community_post_media_cleanup','community_profile_enrollments',
      'community_profile_has_level','community_profile_has_scope','community_profile_has_spec',
      'community_remove_message_media_trigger','excellence_media_cleanup','excellence_purge',
      'excellence_touch','student_accounts_assign_card','student_accounts_scope_year',
      'student_card_code','student_shift_scope','unem_today','community_push_linked'
    ])
  loop
    if has_function_privilege('authenticated',routine,'execute') then
      execute format('grant execute on function %s to authenticated',routine);
    end if;
    execute format('revoke execute on function %s from public,anon',routine);
  end loop;
end $contract$;
-- Push delivery and pruning only run on the backend. The client supplies no recipient list.
revoke all on function public.community_activity_push_targets(text,text,text),
 public.community_mention_push_targets(text,bigint),public.community_push_test_targets(text),
 public.community_prune_push(text[]) from public,anon,authenticated;
grant execute on function public.community_activity_push_targets(text,text,text),
 public.community_mention_push_targets(text,bigint),public.community_push_test_targets(text),
 public.community_prune_push(text[]) to service_role;
-- Explicit signatures used by the portal, enrollment, QR checks, community and public documents.
-- community_academic_year() is also the default argument of community_visibility().
revoke execute on function public.community_academic_year(),public.community_visibility(int),
 public.membership_visibility(),public.excellence_list(),public.student_card_verify(text),
 public.student_membership(text,text,jsonb),public.community_link_push(text,text),
 public.community_unlink_push(text,text),public.community_remove_message_media(text,bigint),
 public.official_feed(text,int) from public;
grant execute on function public.community_academic_year(),public.community_visibility(int),
 public.membership_visibility(),public.excellence_list(),public.student_card_verify(text),
 public.student_membership(text,text,jsonb),public.community_link_push(text,text),
 public.community_unlink_push(text,text),public.community_remove_message_media(text,bigint),
 public.official_feed(text,int) to anon,authenticated;
commit;
