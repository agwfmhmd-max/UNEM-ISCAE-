// Offline only. Generate one transaction for a platform that already has the
// student updates through restore_di_l1 but lacks delegation and official feeds.
// Never connects to Supabase. Default output ends in ROLLBACK.
import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";

const args = process.argv.slice(2);
assert(args.length === 0 || (args.length === 1 && args[0] === "--commit"), "Unexpected argument");
const read = (name) =>
  readFileSync(new URL("../supabase/migrations/" + name + ".sql", import.meta.url), "utf8")
    .replaceAll("\r\n", "\n")
    .trim();

function part(file, start, end) {
  const sql = read(file);
  const first = sql.indexOf(start);
  const last = sql.indexOf(end, first + start.length);
  assert(
    first >= 0 && last > first && first === sql.lastIndexOf(start) && last === sql.lastIndexOf(end),
    "Review migration boundaries in " + file,
  );
  return sql.slice(first, last + end.length);
}

// The old migration also replaced the membership switch and the card routine.
// Keep the current owner-only switch and roster-aware card logic instead.
const permissions = part(
  "20261229160413_delegated_access",
  "create schema if not exists unem_private;",
  "end $migration$;",
);
const steps = [
  permissions,
  // Only extend the permission editor, never replay student/voice/card data migrations.
  part("20261231113000_portal_controls", "do $migration$", "end $migration$;"),
  part("20261231190000_student_voice", "do $m$", "end $m$;"),
  part("20270101100000_membership_permissions", "do $permissions$", "end $permissions$;"),
  read("20261229160415_official_publications"),
  read("20261230090000_official_page_index"),
];
for (const sql of steps) {
  assert(!/^\s*(begin|commit|rollback|end transaction)\s*;/im.test(sql), "Nested transaction");
  assert(
    !/function public\.(membership_visibility_set|student_membership_admin_set)\s*\(/i.test(sql),
  );
}

const before = `
begin;
set local lock_timeout='4s';
set local statement_timeout='30s';
do $check$
begin
  if to_regclass('public.student_roster_extra') is null
    or to_regclass('public.student_voice_messages') is null
    or to_regprocedure('public.student_study_status(text,jsonb)') is null
    or to_regprocedure('public.student_roster_replace_admin(text,jsonb)') is null
    or to_regnamespace('unem_private') is not null
    or to_regclass('public.supervisor_events') is not null
    or to_regclass('public.iscae_publications') is not null
    or to_regclass('public.iscae_outbox') is not null
    or to_regclass('public.iscae_runs') is not null
    or to_regprocedure('public.save_supervisor(text,jsonb,boolean,timestamptz)') is not null
    or to_regprocedure('public.official_feed(text,integer)') is not null
    or to_regprocedure('public.review_publication(text,text,jsonb)') is not null then
    raise exception 'Wrong database or operations already installed';
  end if;
  if public.community_is_valid_class_room('class:DI:L1') is not true
    or public.community_is_valid_class_room('class:RT:L1') is not false
    or exists(select from storage.buckets where id='iscae-originals' and public is not false)
    or exists(select from public.student_roster_import_batches where status='open') then
    raise exception 'Review prerequisites and pending student uploads';
  end if;
  if (select count(*) from information_schema.columns where table_schema='public' and
     table_name='supervisor_permissions' and column_name in
     ('view_student_logins','manage_room_scopes','manage_footer','manage_feedback',
      'view_memberships','upload_memberships'))<>6 then
    raise exception 'Install missing platform features first';
  end if;
  if strpos(pg_get_functiondef('public.membership_visibility_set(boolean,timestamptz,timestamptz)'::regprocedure),
    'public.has_role(auth.uid(),''admin''')=0 then raise exception 'Review membership owner check'; end if;
end $check$;`;

// Preserve pre-login grants for official students. Do not copy the old card
// function, which only recognized students who had already created accounts.
const after = `
do $verify$
declare
  f regprocedure:='public.student_membership_admin_set(text[],integer,boolean)'::regprocedure;
  src text:=pg_get_functiondef(f);
  guard text:=$g$not public.has_role(auth.uid(),'admin'::app_role)$g$;
  keys text[]:=unem_private.grant_keys();
begin
  if strpos(src,'student_card_grants')=0 or strpos(src,'student_roster')=0 or
    (length(src)-length(replace(src,guard,'')))<>length(guard) then
    raise exception 'Unexpected official roster card function';
  end if;
  execute replace(src,guard,$g$not public.has_supervisor_permission('manage_cards')$g$);
  if cardinality(keys)<>28 or
    (select count(distinct column_name) from information_schema.columns
     where table_schema='public' and table_name='supervisor_permissions'
       and data_type='boolean' and column_name=any(keys))<>28
    or has_function_privilege('anon','public.save_supervisor(text,jsonb,boolean,timestamptz)','execute')
    or has_function_privilege('anon','public.review_publication(text,text,jsonb)','execute')
    or not has_function_privilege('anon','public.official_feed(text,integer)','execute')
    or not exists(select from storage.buckets where id='iscae-originals' and public is false)
    or (select count(*) from pg_class where relnamespace='public'::regnamespace and relrowsecurity
         and relname in ('supervisor_events','iscae_publications','iscae_runs','iscae_outbox'))<>4 then
    raise exception 'Review release permissions';
  end if;
end $verify$;
notify pgrst,'reload schema';`;
console.log([before, ...steps, after, args.length ? "commit;" : "rollback;"].join("\n\n"));
