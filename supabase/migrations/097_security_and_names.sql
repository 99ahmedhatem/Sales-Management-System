-- 097_security_and_names.sql
--
-- جزئين اتعملوا بعد ما السستم رجع من عطل 2026-12-09:
--
-- (أ) تسعة جداول مؤقتة من جلسات شغل قديمة فضلت في public، وستة منها الـ RLS
--     مقفول عليها — يعني مكشوفة عبر PostgREST لأي حد معاه مفتاح النشر.
--     اتنقلوا لمخطط `archive` بدل المسح: الكشف بينتهي والبيانات تفضل.
--     ⚠ الدرس: أي جدول مؤقت يتعمل أثناء شغل لازم يتشال في نفس الجلسة.
--
-- (ب) أسامي العملاء كانت مسحوبة من عنوان صفحة الموقع، فطلع فيها عناوين مقالات
--     وشعارات تسويقية. 5988 عميل كان اسمه فاضي خالص و166 اسمهم «الصفحة
--     الرئيسية» أو «Contact Us». ده بيضرب في أي رسالة بنبعتها — «مريت على
--     متجر الصفحة الرئيسية» تقرا آلية ويتبلّغ عنها.
--     النتيجة: 6703 اسم اتصلّح، والأصل في archive.leads_name_backup.

create schema if not exists archive;
revoke all on schema archive from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'tmp_competitor_verdict','tmp_wa2','tmp_wa3','tmp_wa4',
    'tmp_backup_contacted_wa2','tmp_backup_wa2_handles','tmp_backup_contacted_sheet',
    'tmp_backup_wa4','tmp_backup_wa3','website_status_backup_051'
  ]
  loop
    if to_regclass('public.'||t) is not null then
      execute format('alter table public.%I set schema archive', t);
    end if;
  end loop;
end $$;

alter table public.competitor_signals enable row level security;
drop policy if exists competitor_signals_admin on public.competitor_signals;
create policy competitor_signals_admin on public.competitor_signals
  for all to authenticated
  using (public.my_role() = 'admin')
  with check (public.my_role() = 'admin');

-- تنضيف الأسامي: النسخة الكاملة في 096/097 اللي اتطبقت على الداتابيز.
-- (الاستعلامات نفسها محفوظة في سجل الهجرات على Supabase.)
