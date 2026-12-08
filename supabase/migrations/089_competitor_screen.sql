-- 089: فرز المنافسين آليًا عند دخول أي عميل جديد.
--
-- وكالات التسويق والدعاية وتصميم المواقع بتبيع نفس اللي إحنا بنبيعه، فالسيلز اللي
-- بيكلّمها بيضيّع وقته. الفرز اليدوي على ٢٤٬٩٤٤ عميل طلّع ٢٣٢ وكالة — ده بيتكرر مع كل
-- استيراد، فلازم يبقى جزء من السستم مش مهمة بنفتكرها.
--
-- ⚠ الدرس الأهم: **الحكم بالاسم غلط.** حقل leads.name للصفوف الجاية من بحث جوجل هو
-- عنوان الصفحة مش اسم الشركة، وبيغلط في الاتجاهين: محل مجوهرات دخل باسم «متجر رفيف
-- تسويق اونلاين» (عميل حقيقي كان هيتشال)، ومحل دراجات قاعد على rayatmarketing.com
-- (وكالة كانت هتفضل). فالاسم بيرشّح بس، واللي بيحكم هو **صفحة الموقع نفسها**.
--
-- ⚠ وحد الـ٣ علامات مقيس مش مزاجي: من ٦٤٣ موقع اتقروا، ٧٤ من الـ١٠١ اللي عندهم علامتين
-- كانوا نفس التوليفة بالظبط (سيو + حملات إعلانية) — ده سكربت إعلانات وإضافة سيو على متجر
-- عادي، واحد منهم محل حلويات. فعلامتين مش دليل، وتلاتة فأكتر دليل.
--
-- الفلو: تريجر على الإدخال → طابور → كرون بيقرا المواقع بـ pg_net → تقييم → أرشفة.
-- القراءة غير متزامنة عن قصد: ردود المواقع بتاخد ثواني، والاستيراد مايستناهاش.

-- ──────────────────────────── العلامات ────────────────────────────
-- في جدول مش في كود: لو ظهرت خدمة جديدة أو طلع إيجابي كاذب، الأدمن يعدّل صف
-- من غير نشر. is_active بيسمح بإطفاء علامة من غير ما نفقد سببها.
create table if not exists public.competitor_signals (
  label      text primary key,
  pat        text not null,
  is_active  boolean not null default true,
  note       text
);

insert into public.competitor_signals (label, pat, note) values
  ('تحسين محركات البحث', 'تحسين محرك(ات)? البحث', null),
  ('سيو',                '\mseo\M|خدمات السيو|خدمة السيو', null),
  ('تسويق إلكتروني/رقمي','التسويق [الا]?[لإا]?كتروني|التسويق الرقمي|digital marketing', null),
  ('إدارة سوشيال',       '[اأإ]دارة (حسابات|منصات|وسائل)? ?(التواصل|السوشيال)|social media management|[اأإ]دارة السوشيال', null),
  ('حملات إعلانية',      'حمل(ات|ة) [اأإ]علاني|[اأإ]دارة الحملات|google ads|ppc|إعلانات ممولة|اعلانات ممولة', null),
  ('تصميم مواقع كخدمة',  'تصميم (و?برمجة )?(ال)?(مواقع|متاجر)|web design servic|website development servic', null),
  ('هوية بصرية',         'هوية بصرية|تصميم الهوية|brand identity', null),
  ('كتابة محتوى كخدمة',  'كتابة (ال)?محتوى|صناعة (ال)?محتوى|content marketing', null),
  ('دعاية وإعلان',       'دعاية و?[اأإ]علان', null),
  ('باقات/عرض سعر للخدمات','باقات (التسويق|السيو|الخدمات)|اطلب عرض سعر|احصل على عرض سعر', null)
on conflict (label) do nothing;

-- الحد الأدنى للعلامات اللي بعده العميل يتأرشف. قابل للتعديل من إعدادات التطبيق.
insert into public.app_settings (key, value)
values ('competitor_min_signals', '3')
on conflict (key) do nothing;

-- ──────────────────────────── الأرشيف ────────────────────────────
-- نفس نظام leads_archive_unreachable / leads_archive_no_phone: نسخة كاملة من الصف.
-- الإزالة هنا **مش مسح**: أي عميل اتشال غلط بيرجع بسطر واحد، والدليل محفوظ معاه.
create table if not exists public.leads_archive_competitor (like public.leads including defaults);
alter table public.leads_archive_competitor
  add column if not exists archived_at   timestamptz default now(),
  add column if not exists evidence      text,
  add column if not exists evidence_hits int;

do $$ begin
  alter table public.leads_archive_competitor add constraint leads_archive_competitor_pkey primary key (id);
exception when duplicate_table or invalid_table_definition or duplicate_object then null;
end $$;

alter table public.leads_archive_competitor enable row level security;

drop policy if exists admin_reads_competitor_archive on public.leads_archive_competitor;
create policy admin_reads_competitor_archive on public.leads_archive_competitor
  for select to authenticated using (public.my_role() = 'admin');

-- ──────────────────────────── الطابور ────────────────────────────
create table if not exists public.competitor_queue (
  lead_id    uuid primary key references public.leads(id) on delete cascade,
  host       text not null,
  state      text not null default 'queued',   -- queued → fetching → scored → (أرشفة أو clear)
  req_id     bigint,
  fired_at   timestamptz,
  hit_count  int,
  hits       text,
  queued_at  timestamptz not null default now()
);
create index if not exists competitor_queue_state_idx on public.competitor_queue(state, queued_at);
alter table public.competitor_queue enable row level security;

drop policy if exists admin_reads_competitor_queue on public.competitor_queue;
create policy admin_reads_competitor_queue on public.competitor_queue
  for select to authenticated using (public.my_role() = 'admin');

-- ───────────────── الترشيح: الاسم والدومين بيرشّحوا بس ─────────────────
-- واسعة عن قصد: الغلط هنا تكلفته قراءة صفحة زيادة، والغلط في الاتجاه التاني
-- وكالة بتفضل في القايمة ويتصل بيها سيلز.
create or replace function public.competitor_shortlist(p_text text, p_website text)
returns boolean
language sql
immutable
set search_path to 'public'
as $function$
  select coalesce(lower(p_text), '') ~* '(تسويق|دعاية|وكالة|سيو |سوشيال|تصميم (مواقع|موقع|المواقع)|اشهار|إشهار|هوية بصرية|برمج|اعلان|إعلان|ميديا)'
      or coalesce(lower(p_text), '') ~* '\m(seo|marketing|advertis\w*|agency|digital|media|branding|creative|solutions?)\M'
      or coalesce(lower(p_website), '') ~* '(seo|marketing|agenc|digital|media|brand|creativ|solution|ads|webdesign)';
$function$;

-- الدومين المجرّد، بنفس الشكل اللي الفرز اليدوي استخدمه
create or replace function public.competitor_host(p_website text)
returns text
language sql
immutable
set search_path to 'public'
as $function$
  select nullif(split_part(split_part(
           lower(regexp_replace(regexp_replace(coalesce(p_website, ''), '^https?://', ''), '^www\.', '')),
         '/', 1), ':', 1), '');
$function$;

-- ───────────────── التريجر: يحجز المرشحين عند الإدخال ─────────────────
-- على مستوى الجملة (statement) مش الصف: import_leads بيدخل الدفعة كلها في insert واحد.
create or replace function public.trg_competitor_enqueue()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  insert into public.competitor_queue (lead_id, host)
  select n.id, public.competitor_host(n.website)
  from new_rows n
  where public.competitor_host(n.website) is not null
    and public.competitor_shortlist(coalesce(n.name,'') || ' ' || coalesce(n.company,''), n.website)
  on conflict (lead_id) do nothing;
  return null;
end $function$;

drop trigger if exists leads_competitor_enqueue on public.leads;
create trigger leads_competitor_enqueue
  after insert on public.leads
  referencing new table as new_rows
  for each statement execute function public.trg_competitor_enqueue();

-- ───────────────── الدورة: قراءة ← تقييم ← أرشفة ─────────────────
-- ⚠ الترتيب معكوس عن قصد (أرشفة الأول، قراءة آخرًا): ردود pg_net بتوصل بعد ثواني،
-- فاللي اتبعت في الدورة دي بيتقيّم في الدورة اللي بعدها. ولو قرينا الأول في نفس
-- النداء هنلاقي الرد لسه مش موجود ونفضل نلف.
create or replace function public.competitor_screen_tick(p_batch int default 60)
returns table (archived int, scored int, fetched int)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n_arch int := 0; n_score int := 0; n_fetch int := 0; v_min int;
begin
  v_min := public.setting_num('competitor_min_signals', 3)::int;

  -- 0) دومين اتحكم عليه قبل كده = الحكم نفسه، من غير قراءة تانية
  update public.competitor_queue q set
    state = 'scored',
    hit_count = a.evidence_hits,
    hits = coalesce(a.evidence, '')
  from (
    select distinct on (public.competitor_host(website)) public.competitor_host(website) as host,
           evidence, evidence_hits
    from public.leads_archive_competitor
    where evidence_hits is not null
    order by public.competitor_host(website), archived_at desc
  ) a
  where q.state = 'queued' and q.host = a.host;

  -- 1) أرشفة اللي عدّى الحد
  if to_regclass('pg_temp._moved') is not null then drop table _moved; end if;
  create temp table _moved on commit drop as
  with moved as (
    insert into public.leads_archive_competitor
    select l.*, now(), q.hits, q.hit_count
    from public.competitor_queue q join public.leads l on l.id = q.lead_id
    where q.state = 'scored' and q.hit_count >= v_min
    on conflict (id) do nothing
    returning id
  )
  select id from moved;

  select count(*) into n_arch from _moved;
  -- ⚠ الحذف محصور في اللي اتنقل في الدورة دي بس. لو مسحنا كل اللي في الأرشيف كل دقيقة،
  -- عميل رجّعه الأدمن ممكن يتمسح تاني في السباق بين الرجوع والدورة.
  delete from public.leads l using _moved m where m.id = l.id;

  -- اللي تحت الحد عميل عادي: بيفضل في القايمة والطابور بيتقفل عليه
  update public.competitor_queue set state = 'clear'
  where state = 'scored' and coalesce(hit_count, 0) < v_min;

  -- 2) تقييم الردود اللي وصلت
  with resp as (
    select q.lead_id, r.content
    from public.competitor_queue q
    join net._http_response r on r.id = q.req_id
    where q.state = 'fetching' and r.status_code between 200 and 299 and r.content is not null
  ),
  scored_rows as (
    select resp.lead_id,
           count(*) filter (where lower(left(resp.content, 400000)) ~ s.pat) as hit_count,
           string_agg(s.label, ' · ') filter (where lower(left(resp.content, 400000)) ~ s.pat) as hits
    from resp cross join public.competitor_signals s
    where s.is_active
    group by resp.lead_id
  ),
  upd as (
    update public.competitor_queue q
       set state = 'scored', hit_count = sr.hit_count, hits = sr.hits
      from scored_rows sr where sr.lead_id = q.lead_id
    returning 1
  )
  select count(*) into n_score from upd;

  -- الموقع اللي مافتحش (رفض، تحويل، انتهت المهلة) مش دليل على حاجة: بيتقفل clear
  update public.competitor_queue
     set state = 'clear', hit_count = -1, hits = 'الموقع مافتحش'
   where state = 'fetching' and fired_at < now() - interval '3 minutes';

  -- 3) إطلاق دفعة جديدة
  with picked as (
    select lead_id, host from public.competitor_queue
    where state = 'queued' order by queued_at limit p_batch
  ),
  fired as (
    update public.competitor_queue q
       set state = 'fetching', fired_at = now(),
           req_id = net.http_get(
             url := 'https://' || p.host,
             headers := '{"User-Agent":"Mozilla/5.0 (compatible; IntillaqBot/1.0)"}'::jsonb,
             timeout_milliseconds := 8000)
      from picked p where p.lead_id = q.lead_id
    returning 1
  )
  select count(*) into n_fetch from fired;

  return query select n_arch, n_score, n_fetch;
end $function$;

-- رجوع عميل اتأرشف غلط — ده اللي بيخلّي الفرز الآلي قرار آمن
create or replace function public.restore_competitor(p_lead uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if public.my_role() <> 'admin' then raise exception 'Only admin can restore'; end if;

  -- ⚠ مش a.*: جدول الأرشيف فيه ٣ أعمدة زيادة (archived_at, evidence, evidence_hits)،
  -- فالنسخ المباشر بيقع بـ «more expressions than target columns». وعدّ الأعمدة بالاسم
  -- واحد واحد بيتعتّق أول ما يتضاف عمود لـ leads، فبنشيل الزيادة من الـ jsonb ونعيد البناء.
  insert into public.leads
  select (jsonb_populate_record(null::public.leads,
            to_jsonb(a) - 'archived_at' - 'evidence' - 'evidence_hits')).*
  from public.leads_archive_competitor a
  where a.id = p_lead
  on conflict (id) do nothing;

  delete from public.leads_archive_competitor where id = p_lead;
  -- ومن غير السطر ده التريجر هيرجّعه الطابور ويأرشفه تاني في أول دورة
  update public.competitor_queue set state = 'restored' where lead_id = p_lead;
end $function$;

-- قايمة المراجعة للأدمن: اللي اتشال والدليل عليه
create or replace function public.competitor_archive_list(p_limit int default 200, p_offset int default 0)
returns table (id uuid, name text, website text, evidence text, evidence_hits int, archived_at timestamptz)
language sql
security definer
set search_path to 'public'
as $function$
  select a.id, a.name, a.website, a.evidence, a.evidence_hits, a.archived_at
  from public.leads_archive_competitor a
  where public.my_role() = 'admin'
  order by a.archived_at desc, a.evidence_hits desc
  limit greatest(p_limit, 0) offset greatest(p_offset, 0);
$function$;

-- ⚠ المنح الافتراضي في بوستجرس بيروح لـ PUBLIC، و revoke من anon لوحده مابيعملش حاجة.
-- فالترتيب: امنح للأدوار اللي محتاجاها، وبعدين اسحب من PUBLIC.
revoke all on function public.competitor_screen_tick(int) from public;
revoke all on function public.restore_competitor(uuid) from public;
revoke all on function public.competitor_archive_list(int, int) from public;
grant execute on function public.competitor_screen_tick(int) to service_role;
grant execute on function public.restore_competitor(uuid) to authenticated, service_role;
grant execute on function public.competitor_archive_list(int, int) to authenticated, service_role;

-- كرون كل دقيقة: دفعة صغيرة متكررة أهدأ على الداتابيز من دفعة كبيرة كل ساعة،
-- وبتخلّي عميل اتستورد دلوقتي يتفرز خلال دقيقتين مش بكرة.
select cron.unschedule('competitor-screen') where exists (select 1 from cron.job where jobname = 'competitor-screen');
select cron.schedule('competitor-screen', '* * * * *', $cron$ select public.competitor_screen_tick(60); $cron$);
