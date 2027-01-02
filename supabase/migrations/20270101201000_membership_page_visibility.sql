-- The owner controls the whole student membership page, including issued cards.
-- Preserve grants, existing card codes, the verification service and admin access.
begin;
set local lock_timeout='4s';

-- Older pages use card_access as a shortcut. Never return true outside the window.
create or replace function public.membership_visibility(p_token text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  schedule jsonb:=public.membership_visibility();
begin
  return schedule || jsonb_build_object('card_access',
    case when schedule @> '{"visible":true,"enabled":true,"admin_controlled":true}'::jsonb
      then public.membership_card_access(p_token,'status') else false end);
end $$;
revoke all on function public.membership_visibility(text) from public;
grant execute on function public.membership_visibility(text) to anon,authenticated;

-- Restore the unconditional guard for status, request and apply. Preserve every
-- subsequent check and fail the migration if the installed definition has drifted.
do $patch$
declare
  src text:=pg_get_functiondef('public.student_membership(text,text,jsonb)'::regprocedure);
  guard text:=$gate$if (public.membership_visibility()->>'visible')::boolean is not true then
    return jsonb_build_object('error','membership_closed');
  end if;
  $gate$;
  old_guard text:='if not public.membership_card_access(p_token,p_action) then' || E'\n    ' || guard || E'end if;\n  ';
  token_check text:='if p_token is null or char_length(p_token) < 30 then';
begin
  if strpos(src,old_guard||token_check)>0 then
    execute replace(src,old_guard||token_check,guard||token_check);
  elsif strpos(src,guard||token_check)=0 or strpos(src,'membership_card_access(')>0 then
    raise exception 'Unexpected student_membership guard';
  end if;
end $patch$;

notify pgrst, 'reload schema';
commit;
