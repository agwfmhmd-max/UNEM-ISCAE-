-- A seeded enabled=true row is not consent. Keep explicit choices made by an admin.
begin;
alter table public.membership_visibility_schedule alter column enabled set default false;
update public.membership_visibility_schedule set enabled=false
 where enabled and (updated_by is null or not public.has_role(updated_by,'admin'::public.app_role));

create or replace function public.membership_visibility() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  s public.membership_visibility_schedule;
  t timestamptz := now();
  active boolean;
begin
  select * into s from public.membership_visibility_schedule where id;
  active := s.enabled is true and s.updated_by is not null
            and public.has_role(s.updated_by,'admin'::public.app_role);
  return jsonb_build_object('admin_controlled',true,'enabled',active,'server_now',t,
    'show_at',s.show_at,'hide_at',s.hide_at,
    'visible',active and (s.show_at is null or t>=s.show_at) and (s.hide_at is null or t<s.hide_at));
end $$;

create or replace function public.membership_visibility_set(p_enabled boolean, p_show_at timestamptz, p_hide_at timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(),'admin'::public.app_role) then
    raise exception 'forbidden';
  end if;
  if p_show_at is not null and p_hide_at is not null and p_hide_at<=p_show_at then
    raise exception 'bad_schedule';
  end if;
  insert into public.membership_visibility_schedule(id,enabled,show_at,hide_at,updated_by,updated_at)
    values(true,p_enabled is true,p_show_at,p_hide_at,auth.uid(),now())
    on conflict(id) do update set enabled=excluded.enabled,show_at=excluded.show_at,
      hide_at=excluded.hide_at,updated_by=excluded.updated_by,updated_at=excluded.updated_at;
  return public.membership_visibility();
end $$;
revoke all on function public.membership_visibility() from public;
grant execute on function public.membership_visibility() to anon,authenticated;
revoke all on function public.membership_visibility_set(boolean,timestamptz,timestamptz) from public,anon;
grant execute on function public.membership_visibility_set(boolean,timestamptz,timestamptz) to authenticated;

-- Retain the installed enrollment logic and add the guard before the first token check.
do $migration$
declare
  src text:=pg_get_functiondef('public.student_membership(text,text,jsonb)'::regprocedure);
  anchor text:='if p_token is null or char_length(p_token) < 30 then';
  guard text:=$guard$if (public.membership_visibility()->>'visible')::boolean is not true then
    return jsonb_build_object('error','membership_closed');
  end if;
  $guard$;
begin
  if position(guard in src)=0 then
    if position(anchor in src)=0 then
      raise exception 'Unexpected student_membership definition. Review the enrollment function before applying.';
    end if;
    execute replace(src,anchor,guard||anchor);
  end if;
end $migration$;
notify pgrst, 'reload schema';
commit;
