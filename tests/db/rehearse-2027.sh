#!/usr/bin/env bash
# Exercise the upgrade from the older platform (never the supplied database).
set -euo pipefail
cd "$(dirname "$0")/../.."
base="${PGURL:-postgres:///postgres}"
if [[ ! "$base" =~ ^postgres(ql)?://([^@/?]+@)?(localhost|127\.0\.0\.1)?(:[0-9]+)?/[A-Za-z0-9_]+$ ]]; then
  echo 'This test requires a disposable local PostgreSQL server.' >&2
  exit 2
fi
work="$(mktemp -d)"
db="unem_rehearsal_$$_$RANDOM"
url="${base%/*}/$db"
psql "$base" -v ON_ERROR_STOP=1 -qc "create database $db"
trap 'psql "$base" -qc "drop database if exists $db"; rm -rf "$work"' EXIT
run_file() { psql "$url" -q -v ON_ERROR_STOP=1 -f "$1" >/dev/null; }
run_file tests/db/supabase_stub.sql
# Reproduce the partial install without creating the operations objects first.
bash db/manifest.sh > "$work/manifest"
while IFS= read -r path; do
  case "$path" in
    *20261229160413_*|*20261229160415_*|*20261230090000_*|*20261214230000_*) continue ;;
    *20261230095100_*)
      sed -e ':a' -e 'N' -e '$!ba' -e 's/,\n public\.official_feed(text,int)//g' "$path" > "$work/guest.sql"
      run_file "$work/guest.sql" ;;
    *) run_file "$path" ;;
  esac
done < "$work/manifest"
node tools/prepare-version-2027.mjs > "$work/trial.sql"
node tools/prepare-version-2027.mjs --commit > "$work/cutover.sql"
run_file "$work/trial.sql"
psql "$url" -v ON_ERROR_STOP=1 -qc "do \$\$begin assert to_regnamespace('unem_private') is null; end\$\$;"
run_file "$work/cutover.sql"
if run_file "$work/cutover.sql" 2>"$work/duplicate"; then
  echo "Unexpected second installation" >&2
  exit 1
fi
grep -q 'already installed' "$work/duplicate"
for suite in operations membership-permissions member-card-access roster-conflicts rt-di-registration \
  dual-registration student-login-statistics study-levels student-controls room-scopes \
  portal-controls student-voice voice-moderators security; do
  run_file "tests/db/$suite.sql"
done
echo 'PASS partial installation, rollback, cutover, re-run guard and application checks'
