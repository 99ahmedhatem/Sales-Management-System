-- 075: توصيل تذكيرات مواعيد المتابعة بالمهام اليومية
-- ⚠ الحالة: مُطبَّق بالفعل على Supabase (شُغِّل من المحادثة). الملف ده بيسجّله في الريبو.
--
-- المشكلة: 073 عمل `notify_due_follow_ups()` (مواعيد المتابعة، leads.next_follow_up_at)
-- بس `run_daily_jobs()` كان لسه بينادي `notify_due_followups()` القديمة بتاعة 009 بس
-- (الاسمين متشابهين لدرجة مربكة: الجديدة فيها شرطة سفلية زيادة).
-- النتيجة إن أي موعد متابعة اتحدد من الواجهة ما كانش بيطلّع إشعار خالص.

create or replace function public.run_daily_jobs()
 returns table(job text, affected integer)
 language plpgsql security definer set search_path to 'public' as $$
begin
  if public.acting_uid() is not null and public.my_role() <> 'admin' then raise exception 'Only admin'; end if;
  job := 'auto_distribution';     affected := public.run_auto_distribution();     return next;
  -- 009: متابعات قديمة معتمدة على callback_date
  job := 'followup_reminders';    affected := public.notify_due_followups();      return next;
  -- 073: مواعيد المتابعة الجديدة (leads.next_follow_up_at)
  job := 'follow_up_dates';       affected := public.notify_due_follow_ups();     return next;
  job := 'renewal_reminders';     affected := public.notify_upcoming_renewals();  return next;
  job := 'installment_reminders'; affected := public.notify_due_installments();   return next;
end $$;

-- تحقق:
-- select * from public.run_daily_jobs();  →  لازم يرجّع سطر اسمه follow_up_dates
