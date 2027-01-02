#!/usr/bin/env bash
# بناء بيئة اختبار مؤقتة من الصفر، حصراً عبر tests/db/run.sh.
# للإنتاج راجع الفرق بين المخطط الحالي والترحيلات المطلوبة في docs/LIVRAISON.md.
set -euo pipefail
cd "$(dirname "$0")/.."
URL="${1:-}"
if [[ ! "$URL" =~ ^postgres(ql)?://([^@/?]+@)?(localhost|127\.0\.0\.1)?(:[0-9]+)?/unem_scratch_[0-9]+$ ]]; then
  echo "هذا السكربت مخصص لقاعدة الاختبار المحلية المؤقتة. شغّل bash tests/db/run.sh" >&2
  exit 2
fi
STOP="${ON_ERROR_STOP:-1}"
mapfile -t FILES < <(bash db/manifest.sh)
for f in "${FILES[@]}"; do
  echo "▶ $f"
  psql "$URL" -v ON_ERROR_STOP="$STOP" -q -f "$f" >/dev/null
done
echo "✅ تم تطبيق ${#FILES[@]} ملفاً بنجاح"
