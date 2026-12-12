-- 109 — الدولة المستنتجة بدليل بتنقل على فلتر الدولة الحقيقي
--
-- الشيتين كاتبين الـ1,660 عميل سوشيال كلهم «السعودية». قراءة حساباتهم (106)
-- حدّدت ٦٢١ منهم بدليل مكتوب، و**٢٤١ منهم مش سعوديين** — يعني ٣٩٪ من اللي
-- قدرنا نحدده كان مندوب هيكلّمه وهو فاكر إنه في جدة:
--   الجزاير 45 · المغرب 32 · العراق 29 · الإمارات 27 · الكويت 23 · مصر 20 ·
--   البحرين 15 · ليبيا 13 · السودان 8 · الأردن 6 · فلسطين 6 · اليمن 5 ·
--   قطر 4 · عُمان 3 · سوريا 3 · لبنان 2
--
-- ⚠ الـ٨٦١ اللي مفيش لهم دليل **مابيتغيّروش**: «مش معروف» أصدق من تخمين.
--
-- والنقل مسجّل صف بصف في leads_region_change (مع الدليل) عشان يبقى مرجوع عنه
-- بأمر واحد — دي أول مرة نغيّر بيانات جابها العميل في الشيت، فلازم يبقى فيه
-- طريق رجوع مكتوب مش محفوظ في دماغ حد.

create table if not exists public.leads_region_change (
  id          bigserial primary key,
  lead_id     uuid not null references public.leads(id) on delete cascade,
  region_from text,
  region_to   text,
  evidence    text,
  changed_at  timestamptz not null default now()
);

-- ⚠ RLS في نفس الميجريشن اللي بتعمل الجدول (درس leads_archive_unreachable)
alter table public.leads_region_change enable row level security;
drop policy if exists leads_region_change_admin on public.leads_region_change;
create policy leads_region_change_admin on public.leads_region_change
  for select using (public.my_role() = 'admin');

insert into public.leads_region_change (lead_id, region_from, region_to, evidence)
select l.id, l.region, l.region_detected, l.region_evidence
from public.leads l
where l.region_detected is not null
  and l.region is distinct from l.region_detected;

update public.leads l
set region = l.region_detected, updated_at = now()
where l.region_detected is not null
  and l.region is distinct from l.region_detected;

-- للرجوع عن النقل كله:
--   update public.leads l set region = c.region_from
--   from public.leads_region_change c where c.lead_id = l.id;
