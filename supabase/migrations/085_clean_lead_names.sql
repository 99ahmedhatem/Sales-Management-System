-- 085: تنضيف أسماء العملاء من آثار السحب الآلي.
--
-- الأسماء اتسحبت من عناوين الصفحات، فجه معاها حاجتين بتتقال في المكالمة بالغلط:
--   ١. ترميز HTML زي &#8211; و&amp; — «Ben Arafa &#8211; Law Firm» المفروض «Ben Arafa – Law Firm».
--   ٢. ذيل «...» بتاع النص المقطوع في نتيجة البحث.
--
-- ⚠ اللي **مش** بنعمله: الـ ٨٨٧ اسم الأطول من ٦٠ حرف. بصيت عليهم واحد واحد:
-- أغلبهم أسماء عربية حقيقية وطويلة فعلاً («مكتب المحامى عمرو الرافعى للمحاماة
-- والإستشارات الشرعية والقانونية»)، و٣٤ بس فيهم فاصل واضح. قص آلي هنا هيحوّل اسم
-- صح لاسم ناقص، والعميل بيتندَه عليه بالاسم ده في المكالمة. الطول مشكلة **عرض**
-- بتتحل في الشاشة والـ PDF (shortName بيقصّ للعرض ويسيب الأصل)، مش مشكلة بيانات
-- تتحل بـ UPDATE.
--
-- نسخة قبل التعديل محفوظة في leads_name_backup_085 — أدمن بس، بـ RLS من أول سطر.

create table if not exists public.leads_name_backup_085 as
  select id, name, company, now() as backed_up_at
  from public.leads
  where name ~ '&(#[0-9]{2,5}|amp|quot|nbsp|lt|gt|apos);'
     or company ~ '&(#[0-9]{2,5}|amp|quot|nbsp|lt|gt|apos);'
     or name ~ '\s*\.\.\.\s*$';

alter table public.leads_name_backup_085 enable row level security;
drop policy if exists "admin full access" on public.leads_name_backup_085;
create policy "admin full access" on public.leads_name_backup_085
  for all to authenticated
  using (public.my_role() = 'admin')
  with check (public.my_role() = 'admin');

/** فك ترميز HTML الشائع في العناوين. مش فك كامل — الكيانات اللي مش هنا بتفضل زي ما هي
    بدل ما نخرّب الاسم بتخمين. */
create or replace function public.decode_html_entities(p text)
returns text
language sql
immutable
set search_path to 'public'
as $function$
  select case when p is null then null else
    regexp_replace(
      replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(
        replace(replace(p,
          '&#8211;', '–'), '&#8212;', '—'),
          '&#8216;', '‘'), '&#8217;', '’'),
          '&#8220;', '“'), '&#8221;', '”'),
          '&#038;', '&'),  '&amp;', '&'),
          '&quot;', '"'),  '&#039;', ''''),
          '&apos;', ''''), '&nbsp;', ' '),
      '\s+', ' ', 'g')
    end
$function$;

update public.leads
   set name    = btrim(regexp_replace(public.decode_html_entities(name), '\s*\.\.\.\s*$', '')),
       company = nullif(btrim(public.decode_html_entities(company)), '')
 where name ~ '&(#[0-9]{2,5}|amp|quot|nbsp|lt|gt|apos);'
    or company ~ '&(#[0-9]{2,5}|amp|quot|nbsp|lt|gt|apos);'
    or name ~ '\s*\.\.\.\s*$';

comment on table public.leads_name_backup_085 is
  'Pre-085 snapshot of lead names that carried HTML entities or a truncated "..." tail. Admin only.';
