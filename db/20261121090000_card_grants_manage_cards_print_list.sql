-- 1) إتاحة بطاقة الانتساب لطالب لم يسجل بعد (تُطبَّق عند اعتماد حسابه) مع حفظ وقت الإضافة ومن أضافه.
-- 2) صلاحية manage_cards يمنحها المشرف الرئيسي لمشرفين آخرين (إتاحة البطاقات وطباعة اللوائح).
-- 3) لائحة كاملة مرتبة بتاريخ ووقت الإضافة، مع تصفية بيوم محدد (للطباعة).
-- (مطبّق فعلاً على قاعدة Supabase عبر migration: card_grants_manage_cards_print_list)
alter table public.supervisor_permissions add column if not exists manage_cards boolean not null default false;
alter table public.student_accounts add column if not exists card_enabled_by uuid;

create table if not exists public.student_card_grants (
  reg_no_norm text primary key,
  reg_no text not null,
  enabled_at timestamptz not null default now(),
  enabled_by uuid
);
alter table public.student_card_grants enable row level security;
drop policy if exists student_card_grants_none on public.student_card_grants;
create policy student_card_grants_none on public.student_card_grants for all to anon, authenticated using (false) with check (false);

create or replace function public.student_accounts_apply_card_grant() returns trigger
language plpgsql security definer set search_path = public as $$
declare g public.student_card_grants;
begin
  if new.status = 'approved' and not coalesce(new.card_enabled, false) then
    select * into g from student_card_grants where reg_no_norm = lower(btrim(new.reg_no));
    if g.reg_no_norm is not null then
      new.card_enabled := true;
      new.card_enabled_at := g.enabled_at;
      new.card_enabled_by := g.enabled_by;
      new.card_notified_at := null;
      delete from student_card_grants where reg_no_norm = g.reg_no_norm;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists student_accounts_apply_card_grant_trg on public.student_accounts;
create trigger student_accounts_apply_card_grant_trg before insert or update of status on public.student_accounts
  for each row execute function public.student_accounts_apply_card_grant();

create or replace function public.student_card_admin_check() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not (public.has_role(auth.uid(), 'admin'::app_role) or public.has_supervisor_permission('manage_cards')) then
    raise exception 'forbidden';
  end if;
end $$;
revoke all on function public.student_card_admin_check() from public, anon;

-- student_card_admin_lookup / student_card_set / student_card_admin_list(date): انظر الترحيل المطبّق في Supabase
-- (تدعم: الطالب غير المسجل بعد، pending، الترتيب بوقت الإضافة، التصفية بيوم محدد).
-- وتم تعديل has_supervisor_permission و get_my_supervisor_permissions لإضافة manage_cards.

-- Restore the missing RPC definitions from the applied migration 20261122123403.
create or replace function public.student_card_admin_lookup(p_reg text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.student_accounts; g public.student_card_grants; v_reg text := upper(btrim(coalesce(p_reg,''))); v_name text;
begin
  perform public.student_card_admin_check();
  select * into a from student_accounts where upper(reg_no) = v_reg limit 1;
  if a.id is null then
    select * into g from student_card_grants where reg_no_norm = lower(v_reg);
    select full_name into v_name from student_roster where reg_no_norm = lower(v_reg) limit 1;
    return jsonb_build_object('found', false, 'reg_no', v_reg, 'pending', g.reg_no_norm is not null, 'roster_name', v_name, 'enabled_at', g.enabled_at);
  end if;
  return jsonb_build_object('found', true, 'reg_no', a.reg_no, 'full_name', a.full_name, 'spec', a.spec, 'level', a.level,
    'promo', a.promo, 'status', a.status, 'enabled', a.card_enabled, 'enabled_at', a.card_enabled_at,
    'card_code', public.student_card_code(a.card_year, a.card_no),
    'devices', (select count(*) from push_subscriptions s where s.account = a.id));
end $$;
revoke all on function public.student_card_admin_lookup(text) from public, anon;
grant execute on function public.student_card_admin_lookup(text) to authenticated;

create or replace function public.student_card_set(p_regs text[], p_enabled boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_reg text; a public.student_accounts; out jsonb := '[]'::jsonb; v_changed boolean; v_name text;
begin
  perform public.student_card_admin_check();
  if p_regs is null or array_length(p_regs, 1) is null or array_length(p_regs, 1) > 300 then raise exception 'bad_input'; end if;
  foreach v_reg in array p_regs loop
    v_reg := upper(btrim(coalesce(v_reg, '')));
    continue when v_reg = '' or v_reg !~ '^I[0-9]{5}$';
    select * into a from student_accounts where upper(reg_no) = v_reg limit 1;
    if a.id is not null and a.status = 'approved' then
      v_changed := false;
      if a.card_enabled is distinct from p_enabled then
        update student_accounts set card_enabled = p_enabled,
          card_enabled_at = case when p_enabled then now() else null end,
          card_enabled_by = case when p_enabled then auth.uid() else null end,
          card_notified_at = case when p_enabled then null else card_notified_at end
          where id = a.id;
        v_changed := true;
      end if;
      out := out || jsonb_build_array(jsonb_build_object('reg_no', a.reg_no, 'found', true, 'registered', true, 'full_name', a.full_name,
        'approved', true, 'enabled', p_enabled, 'changed', v_changed));
    else
      select full_name into v_name from student_roster where reg_no_norm = lower(v_reg) limit 1;
      v_changed := false;
      if p_enabled then
        insert into student_card_grants(reg_no_norm, reg_no, enabled_by) values (lower(v_reg), v_reg, auth.uid()) on conflict (reg_no_norm) do nothing;
        get diagnostics v_changed = row_count;
      else
        delete from student_card_grants where reg_no_norm = lower(v_reg);
        get diagnostics v_changed = row_count;
      end if;
      out := out || jsonb_build_array(jsonb_build_object('reg_no', v_reg, 'found', a.id is not null, 'registered', false,
        'full_name', coalesce(a.full_name, v_name), 'approved', false, 'pending', p_enabled, 'enabled', false, 'changed', v_changed));
    end if;
  end loop;
  return out;
end $$;
revoke all on function public.student_card_set(text[], boolean) from public, anon;
grant execute on function public.student_card_set(text[], boolean) to authenticated;

drop function if exists public.student_card_admin_list();
create or replace function public.student_card_admin_list(p_day date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform public.student_card_admin_check();
  return jsonb_build_object(
    'enabled_count', (select count(*) from student_accounts where card_enabled),
    'pending_count', (select count(*) from student_card_grants),
    'total_approved', (select count(*) from student_accounts where status = 'approved'),
    'items', coalesce((select jsonb_agg(x order by x.enabled_at, x.reg_no) from (
        select a.reg_no, a.full_name, a.spec, a.level, a.promo, a.card_enabled_at as enabled_at,
               public.student_card_code(a.card_year, a.card_no) as card_code, true as registered,
               (select u.email from auth.users u where u.id = a.card_enabled_by) as added_by
          from student_accounts a
         where a.card_enabled and (p_day is null or (a.card_enabled_at at time zone 'UTC')::date = p_day)
        union all
        select g.reg_no, (select r.full_name from student_roster r where r.reg_no_norm = g.reg_no_norm limit 1), null, null, null, g.enabled_at,
               null, false, (select u.email from auth.users u where u.id = g.enabled_by)
          from student_card_grants g
         where (p_day is null or (g.enabled_at at time zone 'UTC')::date = p_day)
        ) x), '[]'::jsonb));
end $$;
revoke all on function public.student_card_admin_list(date) from public, anon;
grant execute on function public.student_card_admin_list(date) to authenticated;


