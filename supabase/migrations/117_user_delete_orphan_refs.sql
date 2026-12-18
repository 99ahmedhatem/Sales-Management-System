-- 117_user_delete_orphan_refs.sql — حذف المستخدم كان بيقع على جداول اتعملت بعد الدالة
--
-- الخطأ اللي ظهر للأدمن في شاشة المستخدمين (18 ديسمبر 2026):
--   update or delete on table "users" violates foreign key constraint
--   "lead_reports_requested_by_fkey" on table "lead_reports"
--
-- السبب: `delete_user_account` (062) بتمشي على كل جدول بيشاور على `users`
-- وتفضّيه بإيدها. `lead_reports` اتعمل في 073 **بعد** الدالة، ومحدش زوّده فيها،
-- فالـ FK بتاعه (NO ACTION) وقف الحذف. ونفس الحفرة كانت مستنية في:
--   · `leads.last_contact_by`        (073 بردو)
--   · `contract_reviews.requested_by` و `submitted_by` — الدالة بتمسح المراجعات
--     بتاعة صفقات المستخدم بس، فمراجعة طلبها على صفقة حد تاني كانت هتوقف الحذف.
--
-- **الإصلاح في الداتابيز، مش في الدالة.** أي عمود معناه «مين عمل ده» على سجل
-- المفروض يفضل موجود بعد ما صاحبه يمشي، ياخد `on delete set null`. كده الجدول
-- الجديد مابيكسرش الحذف من نفسه، ومحدش محتاج يفتكر يزوّد سطر في الدالة كل مرة.
-- ⚠ ده الفرق بين إصلاح الحالة وإصلاح السبب: لو زوّدنا سطر في الدالة بس،
-- الجدول اللي بعده هيقع بنفس الطريقة.
--
-- الأعمدة المالية (`deals` · `deal_commissions` · `payments` · `exchange_rates`)
-- سايبينها NO ACTION عن قصد: الدالة بتتعامل معاها بإيدها، وفيه حارس بيرفض حذف
-- حد عنده صفقات معتمدة أو جارية عشان العمولات تفضل محفوظة.

alter table public.lead_reports drop constraint if exists lead_reports_requested_by_fkey;
alter table public.lead_reports
  add constraint lead_reports_requested_by_fkey
  foreign key (requested_by) references public.users(id) on delete set null;

alter table public.leads drop constraint if exists leads_last_contact_by_fkey;
alter table public.leads
  add constraint leads_last_contact_by_fkey
  foreign key (last_contact_by) references public.users(id) on delete set null;

alter table public.contract_reviews drop constraint if exists contract_reviews_requested_by_fkey;
alter table public.contract_reviews
  add constraint contract_reviews_requested_by_fkey
  foreign key (requested_by) references public.users(id) on delete set null;

alter table public.contract_reviews drop constraint if exists contract_reviews_submitted_by_fkey;
alter table public.contract_reviews
  add constraint contract_reviews_submitted_by_fkey
  foreign key (submitted_by) references public.users(id) on delete set null;

-- الفحص اللي بيمسك الحفرة دي قبل ما حد يقع فيها — المفروض يرجّع صفر صفوف:
--
--   select c.conrelid::regclass::text, a.attname
--   from pg_constraint c
--   join unnest(c.conkey) with ordinality k(att, ord) on true
--   join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.att
--   where c.contype = 'f' and c.confrelid = 'public.users'::regclass
--     and c.confdeltype in ('a','r')
--     and c.conrelid::regclass::text not in (
--       'deals','deal_commissions','payments','exchange_rates','users',
--       'meeting_requests','meetings','client_comments',
--       'user_commission_rates','user_targets');
--
-- شغّله بعد أي ميجريشن بتضيف جدول فيه عمود بيشاور على `users`.
