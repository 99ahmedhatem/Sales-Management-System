-- 113 — البكسلات الإعلانية على موقع العميل: عمود وفلتر
--
-- شيتات «متاجر بتعلن» بتيجي والملاحظات فيها سطر زي:
--   بيعلن على (6): ميتا (فيسبوك/إنستجرام): ✓ (من GTM) · تيك توك: ✓ · سناب شات: ✓ · ...
-- المعلومة دي ذهب للمندوب: متجر مركّب ٦ بكسلات إعلانية = متجر بيصرف على
-- الإعلانات فعلاً، يعني عنده ميزانية وبيفهم إن التسويق بيجيب فلوس.
--
-- ⚠ بس الاسم هنا مهم: ده **بكسل**، مش حملة شغّالة. قياس على ١٬٣٢٥ متجر:
-- بنترست طلع على ١٬٠٣٤ منهم، وده مستحيل يكون كلهم بيعلنوا على بنترست —
-- الـ GTM بيحط البكسلات كلها مرة واحدة. فالعمود اسمه `ads_pixels` والشارة
-- بتقول «بكسل»، والـ tooltip بيشرح الفرق. لو كتبناها «بيعلن على ٦ منصات»
-- المندوب هيقولها للعميل والعميل هيرد «إحنا مابنعلنش على بنترست» — ونفس
-- نوع الغلط اللي حرق تقرير قبل كده.
--
-- ⚠ و null ≠ 0: null = الملاحظات مافيهاش السطر ده أصلاً (ماقِسناش)،
-- و0 محجوزة لو جه شيت بيقول صراحةً إن مفيش بكسلات. غياب الدليل مش دليل الغياب.

alter table public.leads
  add column if not exists ads_pixels smallint,
  add column if not exists ads_networks text[];

comment on column public.leads.ads_pixels is
  'عدد البكسلات الإعلانية المرصودة على الموقع (مش عدد الحملات الشغّالة). null = ماقِسناش.';
comment on column public.leads.ads_networks is
  'أسماء المنصات اللي اترصد بكسلها، زي ما جت في الشيت بالظبط.';

-- ── القراءة من الملاحظات ────────────────────────────────────────────────
-- بترجّع الأسماء زي ما هي من الشيت من غير ترجمة ولا توحيد: الشيت هو المصدر،
-- وأي تطبيع هنا معناه إن الاسم اللي في السستم مش اللي المندوب شافه.
create or replace function public.ads_networks_from_note(p_note text)
returns text[]
language sql
immutable
as $$
  select case
    when p_note is null or p_note !~ 'بيعلن على \(\d+\)' then null
    else (
      select array_agg(btrim(split_part(x, ':', 1)))
      from unnest(
        string_to_array(regexp_replace(p_note, '^.*?بيعلن على \(\d+\):\s*', ''), ' · ')
      ) x
      where btrim(x) <> ''
    )
  end
$$;

comment on function public.ads_networks_from_note(text) is
  'أسماء المنصات من سطر «بيعلن على (N)» في الملاحظات. null لو السطر مش موجود.';

-- ⚠ العدد بيتحسب من الأسماء اللي قدرنا نقراها فعلاً، مش من الرقم (N) المكتوب.
-- الاتنين اتطابقوا على ١٬٣٢٥ صف وقت الكتابة، بس لو اختلفوا يومًا فالأسماء هي
-- اللي نقدر نوريها للمندوب — ورقم من غير ما وراه أسماء مالوش قيمة في مكالمة.
create or replace function public.leads_ads_sync()
returns trigger
language plpgsql
as $$
begin
  new.ads_networks := public.ads_networks_from_note(new.notes);
  new.ads_pixels := case
    when new.ads_networks is null then null
    else cardinality(new.ads_networks)::smallint
  end;
  return new;
end;
$$;

drop trigger if exists leads_ads_sync on public.leads;
create trigger leads_ads_sync
  before insert or update of notes on public.leads
  for each row execute function public.leads_ads_sync();

-- ── ملء الموجود ─────────────────────────────────────────────────────────
update public.leads
set ads_networks = public.ads_networks_from_note(notes),
    ads_pixels = cardinality(public.ads_networks_from_note(notes))::smallint
where notes ~ 'بيعلن على \(\d+\)'
  and ads_pixels is null;

-- فهرس جزئي: الفلتر دايمًا بيدوّر على اللي عندهم بكسلات، والباقي (عشرات
-- الآلاف بـ null) مالوش لزمة في الفهرس.
create index if not exists leads_ads_pixels_idx
  on public.leads (ads_pixels desc)
  where ads_pixels is not null;
