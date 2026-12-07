-- حفظ السنة الدراسية لكل ملف حتى يمكن للمشرف الرئيسي اكتشاف الاختبارات والامتحانات الناقصة بدقة.
-- الحقل اختياري للملفات القديمة: لا نحذف أو نعيد تصنيف أي بيانات موجودة.
alter table public.documents
  add column if not exists academic_year text;

alter table public.documents
  drop constraint if exists documents_academic_year_check;

alter table public.documents
  add constraint documents_academic_year_check
  check (academic_year is null or academic_year ~ '^[0-9]{4}-[0-9]{4}$');

create index if not exists documents_academic_year_scope_idx
  on public.documents (academic_year, specialization, level, semester, subject_code, file_type, status);
