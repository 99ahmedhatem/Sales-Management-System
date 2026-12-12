-- 107 — الرقم المكتوب في بايو حساب السوشيال ينزل خانة التليفون
--
-- ٢٠٪ من الحسابات المقروءة (106) بايوها فيه رقم واتساب لعميل **ملوش رقم** في
-- السستم، يعني ~٢٤٠ رقم من الـ١٢٣٥ اللي مكانوا مش قابلين للتواصل خالص.
--
-- أربع قواعد بتمنع رقم غلط ينزل، وكل واحدة منهم مسكت حالة حقيقية في أول ٥٠ رقم:
--
-- ١) **كود الدولة لازم يبقى معروف، مش مخمّن.** إما مكتوب في البايو (+ أو 00)،
--    وإما من دولة الحساب المتحددة بدليل (106). رقم محلي من غير دولة **بيترفض**:
--    05 سعودي وجزائري ومغربي، و07 عراقي وجزائري — نفس سبب رفض wa.me للرقم من
--    غير كود (102). ٢٠ رقم من أول ٤٣ اترفضوا هنا.
--
-- ٢) **فحص الطول لكل دولة.** `ra_creations0` (سعودي، جدة) بايوه فيه `054488422`
--    = ٩ خانات والسعودي ١٠. من غير الفحص كان هينزل `+96654488422` — رقم ناقص
--    خانة بيفتح محادثة مع حد تاني.
--
-- ٣) ⚠ **دليل ملتبس = ممنوع يُبنى عليه رقم.** حلاق اسمه «Osama-Barber 🇸🇩✂️🇸🇦»
--    وبايوه «الدار البيضاء طريق الياقوت» ورقمه `0547907844`. العلمين في الاسم،
--    فأول علم حدّد السودان والرقم اتبنى `+249547907844` — وهو **رقم سعودي** (054).
--    («الدار البيضاء» كمان حي في الرياض **و** مدينة في المغرب.)
--    الدولة المتحددة لسه مفيدة للفلتر — هو سوداني فعلاً — بس **ماتكفيش** لبناء
--    رقم: غلطة الفلتر إن مندوب يشوف عميل زيادة في قايمة، وغلطة الرقم إنه
--    **يكلّم إنسان تاني**. فلو `region_evidence` فيها «طابق كمان»، الرقم ينزل
--    بس لو كوده مكتوب في البايو. ودي بتكلّفنا أرقام صح كمان (`beautybynan`
--    سعوديتها شبه مؤكدة واتشالت) — **رقم ناقص أرخص من رقم غلط**.
--
-- ٤) **التكرار بيتخطى.** `leads_phone_key_unique` فهرس فريد على آخر ٩ خانات
--    (`phone_key`)، فرقم موجود عند عميل تاني بيترفض بدل ما الكتابة كلها تقع،
--    والتكرار جوه الدفعة نفسها بيتفلتر (أقدم عميل بياخده).
--
-- والأرقام العربية بتتحوّل (`٠٧٧٧٣٤٧١٦٩٣`) — بايوين من أول ٤٣ مكتوبين كده.
--
-- ملاحظات على اللي نزل فعلاً، للمراجعة البشرية مش للكود:
--   · `+966920018080` رقم موحّد سعودي (920) مش موبايل — رقم تواصل صحيح بس
--     الواتساب مابيشتغلش عليه.
--   · أرقام بكود مكتوب لدول بعيدة (+86 الصين · +90 تركيا · +91 الهند) نزلت صح —
--     بس أصحابها موردين وشركات شحن، مش بائعين خليجيين؛ الشيت جابهم غلط.

alter table public.leads drop constraint if exists leads_phone_source_check;
alter table public.leads add constraint leads_phone_source_check
  check (phone_source = any (array['manual','auto_scraped','website','social_bio'])
         or phone_source is null);

-- بترجّع الرقم بالصيغة الدولية، أو null لو مش مؤكد
create or replace function public.social_phone_from_bio(p_raw text, p_country text)
returns text language plpgsql immutable parallel safe as $$
declare d text; nat text; code text; want int;
begin
  if coalesce(btrim(p_raw),'') = '' then return null; end if;
  d := regexp_replace(translate(p_raw, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
                      '[^0-9]', '', 'g');
  if length(d) < 8 or length(d) > 15 then return null; end if;

  if p_raw like '+%'  then return '+' || d; end if;
  if d like '00%'     then return '+' || substring(d from 3); end if;

  code := case p_country
    when 'Saudi Arabia' then '966' when 'UAE' then '971' when 'Kuwait' then '965'
    when 'Qatar' then '974' when 'Bahrain' then '973' when 'Oman' then '968'
    when 'Egypt' then '20'  when 'Iraq' then '964'  when 'Jordan' then '962'
    when 'Algeria' then '213' when 'Morocco' then '212' when 'Tunisia' then '216'
    when 'Libya' then '218' when 'Sudan' then '249' when 'Yemen' then '967'
    when 'Syria' then '963' when 'Lebanon' then '961' when 'Palestine' then '970' end;
  if code is null then return null; end if;   -- مفيش دولة = مفيش تخمين

  want := case p_country
    when 'Saudi Arabia' then 9 when 'UAE' then 9 when 'Kuwait' then 8
    when 'Qatar' then 8 when 'Bahrain' then 8 when 'Oman' then 8
    when 'Egypt' then 10 when 'Iraq' then 10 when 'Jordan' then 9
    when 'Algeria' then 9 when 'Morocco' then 9 when 'Tunisia' then 8
    when 'Libya' then 9 when 'Sudan' then 9 when 'Yemen' then 9
    when 'Syria' then 9 when 'Lebanon' then 8 when 'Palestine' then 9 end;

  nat := regexp_replace(d, '^0+', '');
  if length(nat) <> want then return null; end if;   -- طول غلط = رقم ناقص أو زيادة
  return '+' || code || nat;
end $$;
grant execute on function public.social_phone_from_bio(text,text) to authenticated, service_role;
revoke execute on function public.social_phone_from_bio(text,text) from public;

drop function if exists public.social_fill_phones_from_bio();

create function public.social_fill_phones_from_bio()
returns table (filled int, skipped_duplicate int, skipped_ambiguous int)
language plpgsql security definer set search_path to 'public' as $$
declare n_f int := 0; n_d int := 0; n_a int := 0;
begin
  if public.my_role() is distinct from 'admin' and current_user <> 'postgres' then
    raise exception 'admin only';
  end if;

  create temp table _ph on commit drop as
  select l.id, l.created_at,
         -- الكود مكتوب في البايو؟ ساعتها الالتباس في الدولة مايهمّش
         (l.social_stats->>'phone_in_bio' like '+%'
          or regexp_replace(l.social_stats->>'phone_in_bio','[^0-9]','','g') like '00%') as own_code,
         coalesce(l.region_evidence,'') like '%طابق كمان%' as ambiguous,
         public.social_phone_from_bio(l.social_stats->>'phone_in_bio', l.region_detected) as ph
  from public.leads l
  where l.phone is null
    and l.social_stats->>'phone_in_bio' is not null
    and public.social_phone_from_bio(l.social_stats->>'phone_in_bio', l.region_detected) is not null;

  select count(*) into n_a from _ph where ambiguous and not own_code;
  delete from _ph where ambiguous and not own_code;

  create temp table _ok on commit drop as
  select distinct on (public.phone_key(p.ph)) p.id, p.ph
  from _ph p
  where not exists (
    select 1 from public.leads o
    where o.phone_key = public.phone_key(p.ph) and o.id <> p.id)
  order by public.phone_key(p.ph), p.created_at;

  select count(*) - (select count(*) from _ok) into n_d from _ph;

  update public.leads l
  set phone = o.ph, phone_source = 'social_bio', phone_enriched_at = now(),
      phone_enrich_note = 'found_in_bio', updated_at = now()
  from _ok o where l.id = o.id and l.phone is null;
  get diagnostics n_f = row_count;

  return query select n_f, n_d, n_a;
end $$;

grant execute on function public.social_fill_phones_from_bio() to authenticated, service_role;
revoke execute on function public.social_fill_phones_from_bio() from public;

-- بتتنده مع كل دفعة قراءة، فالأرقام بتنزل والقارئ ماشي:
--   select cron.alter_job((select jobid from cron.job where jobname='social-read'),
--     command := $$ select public.social_read_tick(8);
--                   select public.social_fill_phones_from_bio(); $$);
--
-- ولو رقم نزل غلط، الرجوع عنه آمن (phone_source بيحدده بالظبط):
--   update public.leads set phone = null, phone_source = null, phone_enriched_at = null,
--          phone_enrich_note = null where phone_source = 'social_bio' and ...;
