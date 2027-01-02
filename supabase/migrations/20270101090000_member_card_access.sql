-- Existing cardholders keep their own cards when applications are closed.
-- Registration grants are transferred on account approval by student_accounts_apply_card_grant.
begin;
set local lock_timeout='4s';
-- The historical community route generated a QR token only on a visit to the
-- community. The membership page must also work when that feature is hidden.
-- Run after the pre-registration grant trigger, preserving every existing token.
create or replace function public.student_membership_issue_token()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.status='approved' and new.card_enabled and new.card_token is null then
    new.card_token:=upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
  end if;
  return new;
end $$;
revoke all on function public.student_membership_issue_token() from public,anon,authenticated;
create or replace trigger student_membership_issue_token_trg
  before insert or update of card_enabled,status on public.student_accounts
  for each row execute function public.student_membership_issue_token();
update public.student_accounts set card_token=upper(substr(replace(gen_random_uuid()::text,'-',''),1,16))
 where status='approved' and card_enabled and card_token is null;

create or replace function public.membership_card_access(p_token text, p_action text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists (
    select 1 from public.student_devices d
    join public.student_accounts a on a.id=d.account
    where char_length(p_token)>=30 and d.token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex')
      and a.status='approved' and a.card_enabled
      and not exists (select from public.student_device_bans b where b.device_hash=d.token_hash and b.active)
      and not exists (select from public.student_control_flags f where f.account=a.id and f.blocked)
      and (p_action='status' or (p_action='apply' and
        (nullif(btrim(a.membership_phone),'') is null or a.membership_year is distinct from public.community_academic_year())))
  )
$$;
revoke all on function public.membership_card_access(text,text) from public,anon,authenticated;

-- The zero-argument RPC is still the owner's public schedule. Only the token-bearing
-- overload also reports access for the caller, without returning any card data.
create or replace function public.membership_visibility(p_token text)
returns jsonb language sql stable security definer set search_path='' as $$
  select public.membership_visibility() ||
    jsonb_build_object('card_access',public.membership_card_access(p_token,'status'))
$$;
revoke all on function public.membership_visibility(text) from public,anon,authenticated;
grant execute on function public.membership_visibility(text) to anon,authenticated;

-- Preserve the installed request/approval logic and original schedule guard.
-- Neither an approved application alone nor a student-supplied number grants card access.
do $patch$
declare
  src text:=pg_get_functiondef('public.student_membership(text,text,jsonb)'::regprocedure);
  guard text:=$gate$if (public.membership_visibility()->>'visible')::boolean is not true then
    return jsonb_build_object('error','membership_closed');
  end if;
  $gate$;
  replacement text:=$before$if not public.membership_card_access(p_token,p_action) then
    $before$ || guard || $after$end if;
  $after$;
begin
  if strpos(src,replacement)=0 then
    if strpos(src,guard)=0 then raise exception 'Unexpected enrollment guard';end if;
    execute replace(src,guard,replacement);
  end if;
end $patch$;
notify pgrst, 'reload schema';
commit;
