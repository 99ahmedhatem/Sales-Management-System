-- 102_lead_social.sql
-- (اتشغّل على تلات دفعات على السيرفر: الأساس ثم إصلاحين في social_url طلعوا من
--  الاختبار. الملف ده هو الحالة النهائية وآمن إنه يتشغّل تاني.)
-- عملاء عندهم سوشيال ميديا وأرقام بس **ملهمش موقع إلكتروني**.
-- قبل كده كان الموقع هو الطريقة الوحيدة نوصل للعميل أونلاين، فالشيتات دي كانت
-- بتدخل من غير أي حاجة يفتحها السيلز.
--
-- التخزين: عمود jsonb واحد `leads.social` مفاتيحه أسماء المنصات وقيمته الرابط
-- المطبّع. مش جدول منفصل ومش ٨ أعمدة: الفلترة بـ `social ? 'snapchat'` على
-- فهرس GIN أسرع من join، وإضافة منصة جديدة بعد كده مابتحتاجش ميجريشن.
--
-- ⚠ المنصات المعروضة في الشاشات ٤ (إنستقرام · سناب · تيك توك · X) — قرار أحمد
-- للسوق السعودي. القيد هنا بيسمح بتمانية عشان الزيادة بعد كده تبقى تعديل واجهة بس.

-- ─────────────────────────────────────────── المنصات المسموحة
create or replace function public.social_platforms()
returns text[] language sql immutable parallel safe as $$
  select array['instagram','snapchat','tiktok','twitter','whatsapp','facebook','linkedin','youtube']
$$;

comment on function public.social_platforms() is
  'المنصات المسموح تخزينها في leads.social. الشاشات بتعرض الأربعة الأولى بس.';

-- ─────────────────────────────────────────── مطبّع الروابط
-- بيقبل: رابط كامل · @معرف · معرف لوحده — وبيرجّع رابط واحد قياسي أو null.
--
-- ⚠ بيرفض المسارات اللي مش حسابات (sharer · intent · share · tr …). الدرس ده
-- متقاس في analyze-lead: `facebook.com/sharer/sharer.php` كان بيتحسب حساب
-- فيسبوك، فالتقرير بينسب للعميل حساب مش عنده. نفس الفخ هنا لو حد لزق رابط شير.
create or replace function public.social_url(p_platform text, p_raw text)
returns text language plpgsql immutable parallel safe as $$
declare v text; h text; is_channel boolean := false;
begin
  v := btrim(coalesce(p_raw, ''));
  if v = '' then return null; end if;
  if p_platform is null or not (p_platform = any (public.social_platforms())) then return null; end if;

  -- واتساب: أرقام بس، ولازم كود دولة.
  -- ⚠ الرقم المحلي (0500000000) بيترفض عن قصد — كان بيطلع wa.me/0500000000 وده
  -- بيفتح محادثة حد تاني خالص. وتخمين الكود مرفوض: 05 سعودي و01 مصري والشيت
  -- مابيقولش. رقم العميل نفسه له get_whatsapp_link أصلاً.
  if p_platform = 'whatsapp' then
    h := regexp_replace(v, '\D', '', 'g');
    h := regexp_replace(h, '^00', '');
    if h ~ '^0' then return null; end if;
    if length(h) between 10 and 15 then return 'https://wa.me/' || h; end if;
    return null;
  end if;

  if v ~* '^(https?://|www\.)' or v ~* '(instagram|snapchat|tiktok|twitter|facebook|linkedin|youtube|x)\.com' then
    v := regexp_replace(v, '^https?://', '');
    v := regexp_replace(v, '[?#].*$', '');
    v := regexp_replace(v, '/+$', '');
    v := regexp_replace(v, '^[^/]*/', '');
    -- يوتيوب له شكلين: /@handle و /channel/<id>. تحويل الـ id لـ @id يطلّع رابط مكسور.
    is_channel := (p_platform = 'youtube' and v ~* '^channel/');
    -- ⚠ السلاش بعد المقطع **واجب**. من غيره `in` (بتاعة لينكدإن) بتاكل أول «intent»
    -- في twitter.com/intent/tweet والنتيجة x.com/tent — حساب مش موجود.
    v := regexp_replace(v, '^(add|u|c|channel|company|in|profile\.php)/', '', 'i');
    v := regexp_replace(v, '^@', '');
    h := split_part(v, '/', 1);
  else
    h := regexp_replace(v, '^@', '');
  end if;

  h := btrim(h);
  if h = '' then return null; end if;
  -- مش حساب: زرار مشاركة أو صفحة من صفحات المنصة نفسها
  if h ~* '^(sharer|share|share\.php|intent|dialog|plugins|tr|ajax|home|privacy|policies|legal|about|help|login|signin|hashtag|search|explore|embed|oembed|watch|results|p|reel|reels|stories|story|status)$' then
    return null;
  end if;
  if h !~ '^[A-Za-z0-9._-]{2,40}$' then return null; end if;

  if is_channel then return 'https://www.youtube.com/channel/' || h; end if;

  return case p_platform
    when 'instagram' then 'https://www.instagram.com/' || h
    when 'snapchat'  then 'https://www.snapchat.com/add/' || h
    when 'tiktok'    then 'https://www.tiktok.com/@' || h
    when 'twitter'   then 'https://x.com/' || h
    when 'facebook'  then 'https://www.facebook.com/' || h
    when 'linkedin'  then 'https://www.linkedin.com/company/' || h
    when 'youtube'   then 'https://www.youtube.com/@' || h
  end;
end $$;

-- ─────────────────────────────────────────── تطبيع كائن كامل
-- بيرجّع jsonb فيه المفاتيح المعروفة اللي طلعت روابط صالحة بس.
create or replace function public.social_clean(p_social jsonb)
returns jsonb language sql immutable parallel safe as $$
  select coalesce(jsonb_object_agg(k, u), '{}'::jsonb)
  from (
    select lower(btrim(e.key)) as k, public.social_url(lower(btrim(e.key)), e.value) as u
    from jsonb_each_text(case when jsonb_typeof(p_social) = 'object' then p_social else '{}'::jsonb end) e
  ) t
  where u is not null
$$;

-- ─────────────────────────────────────────── العمود
alter table public.leads
  add column if not exists social jsonb not null default '{}'::jsonb;

-- ⚠ دي plpgsql مش sql عن قصد. العمود المحسوب (generated) والقيود (check)
-- في بوستجريس **مابيقبلوش subquery**، ودالة sql بسيطة ممكن تتفكّ (inline)
-- فيظهر الـ subquery جوة التعبير والـ alter يفشل. plpgsql مابيتفكّش.
create or replace function public.social_n(p_social jsonb)
returns integer language plpgsql immutable parallel safe as $$
declare n integer;
begin
  if jsonb_typeof(p_social) <> 'object' then return 0; end if;
  select count(*)::int into n from jsonb_object_keys(p_social);
  return coalesce(n, 0);
end $$;

-- نفس السبب: القيد ماينفعش يكتب subquery، فالفحص جوة دالة.
create or replace function public.social_keys_ok(p_social jsonb)
returns boolean language plpgsql immutable parallel safe as $$
declare bad integer;
begin
  if p_social is null then return true; end if;
  if jsonb_typeof(p_social) <> 'object' then return false; end if;
  select count(*)::int into bad
  from jsonb_object_keys(p_social) k
  where k <> all (public.social_platforms());
  return coalesce(bad, 0) = 0;
end $$;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'leads_social_is_object'
  ) then
    alter table public.leads add constraint leads_social_is_object
      check (jsonb_typeof(social) = 'object');
  end if;
  if not exists (
    select 1 from pg_constraint where conname = 'leads_social_known_keys'
  ) then
    alter table public.leads add constraint leads_social_known_keys
      check (public.social_keys_ok(social));
  end if;
end $$;

-- عدد الحسابات: عمود محسوب (الدالة immutable فمسموح في generated)
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='leads' and column_name='social_count'
  ) then
    alter table public.leads
      add column social_count integer
      generated always as (public.social_n(social)) stored;
  end if;
end $$;

comment on column public.leads.social is
  'حسابات السوشيال: {"instagram":"https://…","snapchat":"https://…"}. تتكتب بـ set_lead_social أو import_leads بس.';
comment on column public.leads.social_count is 'عدد الحسابات — محسوب، ممنوع الكتابة عليه.';

-- فهارس: وجود منصة معيّنة (GIN) + «عنده سوشيال» (جزئي)
create index if not exists leads_social_gin on public.leads using gin (social);
create index if not exists leads_social_count_idx on public.leads (social_count) where social_count > 0;

-- ─────────────────────────────────────────── الكتابة
-- نفس قاعدة الصلاحية بتاعة باقي تعديلات العميل: can_edit_lead
-- (أدمن · مدير لفريقه · تيليسيلز لعملائه). السيلز يشوف ومايعدّلش.
create or replace function public.set_lead_social(p_lead_id uuid, p_social jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v jsonb;
begin
  if not public.can_edit_lead(p_lead_id) then
    raise exception 'ما عندك صلاحية تعديل هذا العميل';
  end if;
  v := public.social_clean(p_social);
  update public.leads set social = v, updated_at = now() where id = p_lead_id;
  if not found then raise exception 'العميل غير موجود'; end if;
  return v;
end $$;

-- ─────────────────────────────────────────── القراءة لشاشات السيلز
-- شاشات السيلز بتقرا سنابشوت الاجتماعات (056) ومابتقدرش تعمل select على leads،
-- فنفس حل 077: دالة بتطبّق can_view_lead لكل صف.
create or replace function public.leads_social(p_lead_ids uuid[])
returns table (lead_id uuid, social jsonb, social_count integer)
language sql security definer set search_path to 'public' stable as $$
  select l.id, l.social, l.social_count
  from public.leads l
  where l.id = any (coalesce(p_lead_ids, '{}'::uuid[]))
    and public.can_view_lead(l.id)
$$;

-- ─────────────────────────────────────────── الصلاحيات
-- ⚠ الترتيب مهم: المنحة الافتراضية بتروح لـ PUBLIC، فالـ revoke لازم يجي
-- **بعد** منح authenticated وservice_role، وإلا بنسحب حاجة ونسيب PUBLIC مكانها
-- (083 وقعت في ده و084 صلّحتها).
grant execute on function public.social_platforms() to authenticated, service_role;
grant execute on function public.social_url(text, text) to authenticated, service_role;
grant execute on function public.social_clean(jsonb) to authenticated, service_role;
grant execute on function public.social_n(jsonb) to authenticated, service_role;
grant execute on function public.social_keys_ok(jsonb) to authenticated, service_role;
grant execute on function public.set_lead_social(uuid, jsonb) to authenticated, service_role;
grant execute on function public.leads_social(uuid[]) to authenticated, service_role;

revoke execute on function public.social_platforms() from public;
revoke execute on function public.social_url(text, text) from public;
revoke execute on function public.social_clean(jsonb) from public;
revoke execute on function public.social_n(jsonb) from public;
revoke execute on function public.social_keys_ok(jsonb) from public;
revoke execute on function public.set_lead_social(uuid, jsonb) from public;
revoke execute on function public.leads_social(uuid[]) from public;
