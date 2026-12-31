-- Same verified device and session as student_gate. Keep lookup/login and the
-- anonymous student_view formatter unchanged. No user-supplied ID or scope.
begin;
create or replace function public.student_study_status(p_token text,p_args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  student jsonb;
  scopes jsonb;
begin
  student := public.student_gate(p_token,'status',p_args);
  if student->>'status' is distinct from 'approved' or student ? 'error' then
    return student;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('spec',s.spec,'level',s.level)
      order by (s.spec=a.spec and s.level=a.level) desc,s.spec,s.level),'[]'::jsonb)
    into scopes from public.student_accounts a
    cross join lateral public.community_account_scopes(a.id) s
   where a.reg_no_norm=public.student_norm_reg(student->>'reg') and a.status='approved';
  return student || jsonb_build_object('enrollments',scopes);
end $$;
revoke all on function public.student_study_status(text,jsonb) from public;
grant execute on function public.student_study_status(text,jsonb) to anon,authenticated;
notify pgrst, 'reload schema';
commit;
