-- 106 — قراءة حساب السوشيال، وتحديد دولة العميل من دليل مكتوب في الحساب
--
-- الخلفية: شيتين فيهم ١٬٦٦٠ عميل ملهمش موقع إلكتروني، كل واحد مكتوب في الشيت
-- إنه «السعودية». عيّنة من ١٢ حساب طلّعت واحد سعودي بس: الباقي الجزاير والمغرب
-- والعراق وقطر. فالفلتر بالدولة كان بيكدب على مندوب بيفتح قايمة «السعودية».
--
-- ⚠ تيك توك **مابيعرضش** دولة الحساب. الحقل `"region"` في صفحة الحساب هو دولة
-- **اللي بيتصفّح** (سيرفرنا)، مش دولة صاحب الحساب: اتقاس على ١٢ حساب فرجّع
-- "US" للاتناشر، ولو اتصدّق كان ١٬٤٨٢ عميل اتسجّلوا تحت أمريكا. الحقل بيظهر
-- مرتين في الصفحة والاتنين في إعدادات التطبيق، ولا مرة جوه userInfo.user.
--
-- فالتصميم: **دليل مكتوب أو فاضي**. بنقرا الاسم والبايو والمعرف وبندوّر على
-- علم أو كود هاتف دولي أو اسم بلد أو مدينة، وبنحفظ النص اللي حدّد القرار في
-- `region_evidence` عشان أي حد يراجعه. مفيش تخمين، والفاضي بيفضل فاضي.

-- ───────────────────────────────── أعمدة القراءة

alter table public.leads
  add column if not exists social_stats jsonb,
  add column if not exists social_checked_at timestamptz,
  add column if not exists social_check_note text,
  add column if not exists region_detected text,
  add column if not exists region_evidence text;

comment on column public.leads.social_stats is
  'قراءة حساب السوشيال: متابعين · لايكات · فيديوهات · الاسم · البايو · لينك البايو · رقم في البايو. مقروء من الصفحة، مش مخمّن.';
comment on column public.leads.region_detected is
  'الدولة المستنتجة من دليل مكتوب في الحساب. null = مفيش دليل — و region مابيتغيّرش ساعتها.';
comment on column public.leads.region_evidence is
  'النص اللي حدّد الدولة بالظبط (ولو طابقت دول تانية، بتتكتب جنبه) عشان القرار يبقى مراجَع.';

create index if not exists leads_social_check_idx
  on public.leads (social_checked_at) where social_count > 0;

-- ───────────────────────────────── تحديد الدولة
--
-- تلات أغلاط اتمسكوا على بيانات حقيقية قبل أي تشغيل واسع — والتلاتة من نفس
-- العيلة اللي في AGENTS.md (مطابقة من غير حدود، وترتيب قرار غلط):
--
-- ١) **حدود كلمة.** «عدن» كانت تطابق جوه «يُ‑سعدن‑ي» فمتجر سعودي اتسجّل يمني،
--    و«حلب» تطابق جوه «حلبا» (بلدة في عكار، لبنان) فمتجر لبناني اتسجّل سوري.
--    نفس غلطة `in` اللي أكلت «intent» (104) و `x.com` جوه `box.com` (102).
--    الأعلام وأكواد الهاتف مش بتاخد حدود — مش حروف.
--
-- ٢) **أول قاعدة ≠ أول دليل.** الإصدار الأول كان بيرجّع أول صف يطابق في القايمة،
--    والسعودية أول صف — فأي نص فيه إشارة سعودية كان بيكسب غصب. حساب
--    «دامَ | البحرين 🇧🇭» اتسجّل سعودي لأن بايوه فيه قايمة شحن خليجية
--    «🇸🇦 🇰🇼 🇦🇪 🇶🇦 🇴🇲» — **جهة شحن مش بلد البائع**. القرار بقى: أقوى طبقة
--    دليل، وجوّه الطبقة الأسبق في النص. ولو طابقت دول تانية بتتكتب في الدليل.
--
-- ٣) **`substring(t from '(\+|00)966')` بترجّع مجموعة الالتقاط**، يعني «+» لوحدها.
--    فكل قواعد أكواد الهاتف كانت «تطابق» بأي «+» في أي نص. المجموعات بقت `(?:…)`.
--
-- ورقم محلي (05… / 07…) **مش دليل** ولا هيبقى: 05 سعودي وجزائري ومغربي،
-- والتخمين هنا بيسمّي البلد غلط — نفس سبب رفض wa.me للرقم من غير كود دولة (102).

-- المعرف بيتفكّك قبل المطابقة: أي حرف مش عربي/لاتيني يبقى مسافة، فـ
-- «blida848» تبقى «blida 848» وحدود الكلمة تلاقيها. من غير ده المعرف كلمة
-- واحدة ملزوقة والحد مابيقعش فيها.
create or replace function public.social_detect_input(p_nickname text, p_bio text, p_handle text)
returns text language sql immutable parallel safe as $$
  select coalesce(p_nickname,'') || ' ' || coalesce(p_bio,'') || ' ' ||
         regexp_replace(lower(coalesce(p_handle,'')), '[^a-zء-ي]+', ' ', 'g');
$$;
grant execute on function public.social_detect_input(text,text,text) to authenticated, service_role;
revoke execute on function public.social_detect_input(text,text,text) from public;

-- ⚠ plpgsql + immutable مقصودة: الدالة دي ممكن تتندَه من عمود محسوب أو قيد،
-- واللي بيمنع الـ subquery هناك هو إن الدالة مش inlinable (نفس درس 102).
create or replace function public.social_country(p_text text)
returns table (country text, evidence text)
language plpgsql immutable parallel safe as $$
declare
  t text; rules text[][]; r text[]; m text; p int;
  best_tier int := 99; best_pos int := 0; best_c text; best_m text; others text[] := '{}';
begin
  if coalesce(btrim(p_text), '') = '' then return; end if;
  t := lower(p_text);

  -- array[الدولة, النمط, الطبقة]  ·  الطبقة ١ أقوى دليل
  rules := array[
    -- ١: كود دولة في رقم دولي (لازم + أو 00 — وملوش لبس)
    array['Saudi Arabia','(?:\+|00)966','1'], array['UAE','(?:\+|00)971','1'],
    array['Kuwait','(?:\+|00)965','1'],       array['Qatar','(?:\+|00)974','1'],
    array['Bahrain','(?:\+|00)973','1'],      array['Oman','(?:\+|00)968','1'],
    array['Egypt','(?:\+|00)20\d','1'],       array['Iraq','(?:\+|00)964','1'],
    array['Jordan','(?:\+|00)962','1'],       array['Algeria','(?:\+|00)213','1'],
    array['Morocco','(?:\+|00)212','1'],      array['Tunisia','(?:\+|00)216','1'],
    array['Libya','(?:\+|00)218','1'],        array['Sudan','(?:\+|00)249','1'],
    array['Yemen','(?:\+|00)967','1'],        array['Syria','(?:\+|00)963','1'],
    array['Lebanon','(?:\+|00)961','1'],      array['Palestine','(?:\+|00)970','1'],
    -- ٢: علم الدولة
    array['Saudi Arabia','🇸🇦','2'], array['UAE','🇦🇪','2'], array['Kuwait','🇰🇼','2'],
    array['Qatar','🇶🇦','2'], array['Bahrain','🇧🇭','2'], array['Oman','🇴🇲','2'],
    array['Egypt','🇪🇬','2'], array['Iraq','🇮🇶','2'], array['Jordan','🇯🇴','2'],
    array['Algeria','🇩🇿','2'], array['Morocco','🇲🇦','2'], array['Tunisia','🇹🇳','2'],
    array['Libya','🇱🇾','2'], array['Sudan','🇸🇩','2'], array['Yemen','🇾🇪','2'],
    array['Syria','🇸🇾','2'], array['Lebanon','🇱🇧','2'], array['Palestine','🇵🇸','2'],
    -- ٣: اسم الدولة
    array['Saudi Arabia','\y(?:السعودي|السعودية|السعوديه|المملكه العربيه|المملكة العربية|saudi|ksa)\y','3'],
    array['UAE','\y(?:الامارات|الإمارات|uae|emirates)\y','3'],
    array['Kuwait','\y(?:الكويت|kuwait|q8)\y','3'],
    array['Qatar','\y(?:قطر|qatar)\y','3'],
    array['Bahrain','\y(?:البحرين|bahrain)\y','3'],
    array['Oman','\y(?:سلطنة عمان|عُمان|oman)\y','3'],
    array['Egypt','\y(?:مصر|egypt)\y','3'],
    array['Iraq','\y(?:العراق|iraq)\y','3'],
    array['Jordan','\y(?:الاردن|الأردن|jordan)\y','3'],
    array['Algeria','\y(?:الجزائر|algerie|algeria)\y','3'],
    array['Morocco','\y(?:المغرب|maroc|morocco)\y','3'],
    array['Tunisia','\y(?:تونس|tunisie|tunisia)\y','3'],
    array['Libya','\y(?:ليبيا|libya)\y','3'],
    array['Sudan','\y(?:السودان|sudan)\y','3'],
    array['Yemen','\y(?:اليمن|yemen)\y','3'],
    array['Syria','\y(?:سوريا|سورية|syria)\y','3'],
    array['Lebanon','\y(?:لبنان|lebanon|liban)\y','3'],
    array['Palestine','\y(?:فلسطين|palestine|غزة)\y','3'],
    -- ٤: مدينة مميزة
    array['Saudi Arabia','\y(?:الرياض|جده|جدة|الدمام|الخبر|بريدة|بريده|القصيم|مكة|مكه|المدينة المنورة|الطائف|ابها|أبها|تبوك|حائل|نجران|جازان|الاحساء|الأحساء|ينبع|الجبيل|خميس مشيط|riyadh|jeddah|jiddah|dammam|khobar|buraidah|qassim|makkah|mecca|madinah|taif|abha|tabuk|jazan|jubail)\y','4'],
    array['UAE','\y(?:دبي|ابوظبي|أبوظبي|الشارقة|الشارقه|عجمان|العين|راس الخيمة|dubai|abu dhabi|sharjah|ajman|al ain)\y','4'],
    array['Kuwait','\y(?:حولي|الفروانية|السالمية|hawalli|salmiya|farwaniya)\y','4'],
    array['Qatar','\y(?:الدوحة|الدوحه|doha)\y','4'],
    array['Oman','\y(?:مسقط|صلالة|صلاله|صحار|نزوى|muscat|salalah|sohar)\y','4'],
    array['Egypt','\y(?:القاهرة|القاهره|الاسكندرية|الإسكندرية|الجيزة|المنصورة|طنطا|اسيوط|أسيوط|cairo|alexandria|giza|mansoura)\y','4'],
    array['Iraq','\y(?:بغداد|اربيل|أربيل|البصرة|البصره|الموصل|النجف|كربلاء|baghdad|erbil|basra|mosul|najaf|karbala)\y','4'],
    array['Jordan','\y(?:عمان الاردن|اربد|الزرقاء|amman|irbid|zarqa)\y','4'],
    array['Algeria','\y(?:البليدة|البليده|وهران|قسنطينة|قسنطينه|عنابة|عنابه|سطيف|تلمسان|بومرداس|تيزي وزو|بوسعادة|بوسعاده|blida|oran|constantine|annaba|setif|tlemcen|boumerdes|tizi|boussada|boussadienne)\y','4'],
    array['Morocco','\y(?:الدار البيضاء|كازابلانكا|مراكش|اكادير|أكادير|فاس|طنجة|طنجه|مكناس|الرباط|وجدة|casablanca|marrakech|agadir|fes|tanger|tangier|meknes|rabat|oujda)\y','4'],
    array['Tunisia','\y(?:صفاقس|سوسة|سوسه|بنزرت|sfax|sousse|bizerte)\y','4'],
    -- ⚠ «طرابلس» لوحدها ليبية ولبنانية — فالاتنين لازم يتسمّوا بالبلد
    array['Libya','\y(?:طرابلس ليبيا|بنغازي|مصراتة|benghazi|misrata)\y','4'],
    array['Sudan','\y(?:الخرطوم|ام درمان|أم درمان|khartoum|omdurman)\y','4'],
    array['Syria','\y(?:دمشق|حلب|اللاذقية|حمص|damascus|aleppo|latakia)\y','4'],
    -- حلبا وعكار لبنانية — وهما بالظبط اللي خلّوا «حلب» تطابق غلط
    array['Lebanon','\y(?:بيروت|صيدا|طرابلس لبنان|حلبا|عكار|جونية|زحلة|beirut|saida|akkar|halba)\y','4'],
    array['Palestine','\y(?:رام الله|نابلس|الخليل|ramallah|nablus|hebron)\y','4'],
    array['Yemen','\y(?:صنعاء|عدن|تعز|حضرموت|المكلا|sanaa|aden|taiz)\y','4']
  ];

  foreach r slice 1 in array rules loop
    m := substring(t from r[2]);
    if m is not null and btrim(m) <> '' then
      p := regexp_instr(t, r[2]);
      if r[3]::int < best_tier or (r[3]::int = best_tier and p < best_pos) then
        if best_c is not null and best_c <> r[1] then others := others || best_c; end if;
        best_tier := r[3]::int; best_pos := p; best_c := r[1]; best_m := btrim(m);
      elsif r[1] <> best_c then
        others := others || r[1];
      end if;
    end if;
  end loop;

  if best_c is null then return; end if;
  country := best_c; evidence := best_m;
  if array_length(others, 1) is not null then
    evidence := best_m || ' (طابق كمان: ' ||
                array_to_string(array(select distinct x from unnest(others) x), ' · ') || ')';
  end if;
  return next;
end $$;
grant execute on function public.social_country(text) to authenticated, service_role;
revoke execute on function public.social_country(text) from public;

-- ───────────────────────────────── الطابور والقارئ
--
-- نفس محرك فلتر المنافسين: pg_net بيطلب من الداتابيز نفسها، مفيش حاجة منشورة
-- ومفيش API مدفوع. وتيك توك بس: اتقاس إن صفحة الحساب بترجّع ٥٬٦٦٧ كلمة مرئية،
-- وإنستقرام بيرجّع جدار تسجيل دخول (كلمتين) — فالإنستقرام بيتسجّل
-- `instagram_blocked` بصراحة بدل ما نقول عنه حاجة ما قريناهاش (درس 100).

create table if not exists public.social_read_queue (
  lead_id    uuid primary key references public.leads(id) on delete cascade,
  url        text not null,
  platform   text not null,
  state      text not null default 'queued',   -- queued · sent · done · failed
  attempts   int  not null default 0,
  req_id     bigint,
  blocks     int  not null default 0,   -- عدد المرات اللي الموقع حجبنا فيها
  queued_at  timestamptz not null default now(),
  sent_at    timestamptz
);

-- ⚠ RLS في نفس الميجريشن اللي بتعمل الجدول (درس leads_archive_unreachable)
alter table public.social_read_queue enable row level security;
drop policy if exists social_read_queue_admin on public.social_read_queue;
create policy social_read_queue_admin on public.social_read_queue
  for select using (public.my_role() = 'admin');

create index if not exists social_read_queue_state_idx
  on public.social_read_queue (state, queued_at);

-- ⚠ الرابط المخزّن في `leads.social` **رابط كامل** (social_url بتطبّعه كده في 102).
-- أول نسخة من ده كانت بتبني `'https://www.tiktok.com/@' || social->>'tiktok'` فطلع
-- `tiktok.com/@https://www.tiktok.com/@blida848` — صفحة ٤٠٤. والعشرين حساب رجعوا
-- كلهم `unreadable` **من غير أي إيرور**: يعني كانت هتتسجّل على ١٬٤٨٢ عميل إن
-- «حسابه مش مقروء» والمشكلة في رابطنا إحنا. القاعدة (نفس 100): حالة مش مقروءة
-- متتسجّلش كحقيقة عن العميل، وأي قارئ جديد يتجرّب على عيّنة ويتقرا **بالعين**
-- قبل أي تشغيل واسع — «مشي من غير إيرور» مش دليل إنه قرا حاجة.
--   insert into public.social_read_queue (lead_id, url, platform)
--   select id, social->>'tiktok', 'tiktok' from public.leads
--   where social->>'tiktok' like 'http%' and social_checked_at is null;

-- ⚠ المعدّل هو المشكلة، مش الطلب. ٤٠ طلب/دقيقة اتحجبوا: ١١٩ رد 403 Access Denied
-- بعد أول ٦٠ قراءة ناجحة. فلتر المنافسين بيعمل ٤٠/دقيقة بأمان لأنهم ٤٠ **موقع
-- مختلف**؛ هنا الـ١٤٨٢ كلهم tiktok.com فالموقع بيشوف ٤٠ طلب في الدقيقة من IP
-- واحد. ودرس حظر واتساب في AGENTS.md بيتكرر هنا بالحرف. المعدّل بقى ٨/دقيقة
-- (≈ ٣ ساعات للـ١٤٨٢)، والحجب بيرفع لوحده بعد دقايق — حد معدّل مش حظر دايم.
--
-- ⚠⚠ والأهم: النسخة الأولى كانت بتسجّل الـ403 على العميل كـ `unreadable`، يعني
-- **الحجب بتاعنا بيتحوّل لحقيقة عن حسابه** — نفس غلطة 095 («مش متفحوص» اتسجّل
-- «نضيف») و100 («صفحة ردّت» ≠ «صفحة اتقريت»). ٨٠ عميل اتسجّلوا كده واتشالوا.
-- القاعدة: **٤٠٣ حكم علينا مش على العميل.** الحصاد بيقرا الردود بـ status_code=200
-- بس؛ أي رد تاني يرجّع الصف للطابور ومايلمسش `leads` خالص، ولو الدفعة كلها
-- اتحجبت بتتسجّل فترة تهدئة نص ساعة في app_settings.

create function public.social_read_tick(p_batch int default 8)
returns table (harvested int, blocked int, sent int, left_in_queue int)
language plpgsql security definer set search_path to 'public' as $$
declare n_h int := 0; n_b int := 0; n_s int := 0; n_left int; n_open int; j bigint;
        cool timestamptz;
begin
  if public.my_role() is distinct from 'admin' and current_user <> 'postgres' then
    raise exception 'admin only';
  end if;

  -- ١) احصد الردود المقروءة بجد (200 بس). ⚠ net._http_response بيتنضّف بعد ~١٠
  --    دقايق، فالحصاد لازم يحصل قبل الإرسال في نفس الدفعة.
  with ready as (
    select q.lead_id, q.platform, r.content,
           coalesce(l.social->>'tiktok', l.social->>'instagram', '') as url
    from public.social_read_queue q
    join net._http_response r on r.id = q.req_id
    join public.leads l on l.id = q.lead_id
    where q.state = 'sent' and r.status_code = 200
  ), parsed as (
    -- ⚠ حد التكرار في أنماط POSIX هو ٢٥٥. `[^"]{0,400}` نمط **غير صالح**، والرفض
    --   بيحصل وقت التنفيذ مش وقت إنشاء الدالة — فالدالة اتعملت «بنجاح» وهي مكسورة.
    --   القص بـ left() بعد المطابقة، مش بحد في النمط.
    select lead_id, platform, regexp_replace(url, '^.*@', '') as handle,
      substring(content from '"followerCount":\s*(\d+)') as followers,
      substring(content from '"heartCount":\s*(\d+)') as likes,
      substring(content from '"videoCount":\s*(\d+)') as videos,
      left(substring(content from '"nickname":\s*"([^"]*)"'), 80) as nickname,
      left(substring(content from '"signature":\s*"([^"]*)"'), 400) as bio,
      substring(content from '"verified":\s*(true|false)') as verified,
      substring(content from '"privateAccount":\s*(true|false)') as is_private,
      left(substring(content from '"link":\s*"(https?://[^"]*)"'), 120) as bio_link,
      (content like '%followerCount%') as readable
    from ready
  ), scored as (
    select p.*, c.country, c.evidence,
      -- الرقم اللي في البايو **مرشّح بس** ومابيتكتبش على leads.phone: تخمين كود
      -- الدولة هو نفس الغلطة المرفوضة في wa.me (102).
      substring(p.bio from '((?:\+|00)?\d[\d\s/.-]{7,16}\d)') as phone_in_bio
    from parsed p
    left join lateral public.social_country(
      public.social_detect_input(p.nickname, p.bio, p.handle)) c on true
  )
  update public.leads l
  set social_stats = jsonb_strip_nulls(jsonb_build_object(
        'platform', s.platform,
        'followers', nullif(s.followers,'')::bigint,
        'likes', nullif(s.likes,'')::bigint,
        'videos', nullif(s.videos,'')::bigint,
        'nickname', s.nickname, 'bio', s.bio, 'bio_link', s.bio_link,
        'verified', nullif(s.verified,'')::boolean,
        'private', nullif(s.is_private,'')::boolean,
        'phone_in_bio', nullif(regexp_replace(coalesce(s.phone_in_bio,''), '[^\d+]', '', 'g'), ''),
        'read_at', now())),
      social_checked_at = now(),
      social_check_note = case
        when s.platform <> 'tiktok' then 'instagram_blocked'
        when s.readable then 'ok' else 'empty_page' end,
      region_detected = s.country,
      region_evidence = s.evidence,
      updated_at = now()
  from scored s
  where l.id = s.lead_id;
  get diagnostics n_h = row_count;

  update public.social_read_queue q set state = 'done'
  where q.state = 'sent'
    and exists (select 1 from net._http_response r where r.id = q.req_id and r.status_code = 200);

  -- ٢) ٤٠٣ / ٤٢٩ / ٥xx: الصف يرجع الطابور، والعميل **مابيتلمسش**
  update public.social_read_queue q
  set state = case when q.blocks >= 5 then 'failed' else 'queued' end,
      blocks = q.blocks + 1, req_id = null, sent_at = null
  from net._http_response r
  where r.id = q.req_id and q.state = 'sent' and r.status_code <> 200;
  get diagnostics n_b = row_count;

  -- رد مااتلاقاش خالص بعد ٥ دقايق = ضاع
  update public.social_read_queue q
  set state = case when q.attempts >= 3 then 'failed' else 'queued' end, req_id = null
  where q.state = 'sent' and q.sent_at < now() - interval '5 minutes';

  -- ٣) الدفعة اتحجبت كلها → تهدئة نص ساعة. ⚠ app_settings.value نصّي مش jsonb
  if n_b > 0 and n_b >= n_h then
    insert into public.app_settings (key, value)
    values ('social_read_cooldown_until', (now() + interval '30 minutes')::text)
    on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;

  select value::timestamptz into cool
  from public.app_settings where key = 'social_read_cooldown_until';

  -- ٤) ابعت الدفعة الجاية. الأقل حجبًا الأول عشان صف اتحجب ماياخدش الدور كل مرة.
  if cool is null or now() >= cool then
    with nxt as (
      select lead_id, url from public.social_read_queue
      where state = 'queued' order by blocks, queued_at limit greatest(p_batch, 0)
    ), fired as (
      select n.lead_id, net.http_get(url := n.url, timeout_milliseconds := 12000) as rid from nxt n
    )
    update public.social_read_queue q
    set state = 'sent', req_id = f.rid, sent_at = now(), attempts = q.attempts + 1
    from fired f where q.lead_id = f.lead_id;
    get diagnostics n_s = row_count;
  end if;

  select count(*) filter (where state = 'queued'), count(*) filter (where state = 'sent')
    into n_left, n_open from public.social_read_queue;

  -- الطابور خلص → الوظيفة تطفّي نفسها بدل ما تدق على فاضي كل دقيقة.
  -- ⚠ cron.alter_job، مش كتابة مباشرة على cron.job (مرفوضة حتى من security definer).
  if n_left = 0 and n_open = 0 then
    select jobid into j from cron.job where jobname = 'social-read';
    if j is not null then perform cron.alter_job(j, active := false); end if;
  end if;

  return query select n_h, n_b, n_s, n_left;
end $$;

grant execute on function public.social_read_tick(int) to authenticated, service_role;
revoke execute on function public.social_read_tick(int) from public;

-- ٨ في الدقيقة ≈ ٣ ساعات للـ١٤٨٢ حساب. بعد ما تخلص الوظيفة بتطفّي نفسها؛
-- لتشغيلها تاني: املا الطابور وبعدين
-- select cron.alter_job((select jobid from cron.job where jobname='social-read'), active := true);
select cron.schedule('social-read', '* * * * *', $$select public.social_read_tick(8)$$);
