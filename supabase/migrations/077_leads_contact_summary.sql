-- 077: ملخّص التواصل لمجموعة عملاء، لأي دور يقدر يشوفهم
-- ⚠ الحالة: مُطبَّق بالفعل على Supabase (شُغِّل من المحادثة). الملف ده بيسجّله في الريبو، وإعادة تشغيله آمنة.
--
-- السيلز ما بيقراش من leads (RLS) — شاشات الاجتماعات بتقرا الـ snapshot بتاع 056 —
-- فكان مستحيل يعرض أزرار التواصل (073) بحالتها الصح على شاشته.
-- الدالة دي بترجّع الملخّص بس (مش العميل كلو)، وبتفلتر بـ can_view_lead لكل عميل
-- على حدة، فمحدش يشوف غير اللي من حقّه. الكتابة لسه من خلال log_contact / set_contact_* بس.
create or replace function public.leads_contact_summary(p_lead_ids uuid[])
 returns table(
   id uuid,
   last_contact_at timestamptz,
   last_channel text,
   replied_at timestamptz,
   is_interested boolean,
   contact_attempts_count integer,
   next_follow_up_at timestamptz,
   follow_up_note text
 )
 language sql stable security definer set search_path to 'public'
as $$
  select l.id, l.last_contact_at, l.last_channel, l.replied_at, l.is_interested,
         l.contact_attempts_count, l.next_follow_up_at, l.follow_up_note
  from public.leads l
  where l.id = any(coalesce(p_lead_ids, '{}'::uuid[]))
    and public.can_view_lead(l.id)
$$;

revoke all on function public.leads_contact_summary(uuid[]) from public, anon;
grant execute on function public.leads_contact_summary(uuid[]) to authenticated;

-- تحقق (بدور السيلز): select * from public.leads_contact_summary(array[<lead_id بتاع اجتماع عندو>]::uuid[]);
