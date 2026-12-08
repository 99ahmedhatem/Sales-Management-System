-- 095_competitor_screen_holes.sql
--
-- تلات ثغرات في فلتر المنافسين، كلها بتنتهي بنفس النتيجة: موقع ما اتفحصش
-- فعلياً وبيتسجّل 'clear' يعني «نضيف». الثلاثة اتكشفوا لما منافس
-- (cliks.com.sa — وكالة تسويق رقمي بالرياض) طلع في دفعة واتساب جاهزة للإرسال.
--
-- ١) الموقع ما فتحش خلال ٣ دقايق  →  الكود القديم: state='clear', hit_count=-1.
--    «ما قدرناش نفحصه» اتسجّلت «مفيهوش حاجة». عدد المتأثرين وقت الكتابة: 2043.
--    الإصلاح: عمود attempts، وإعادة المحاولة ٣ مرات، وبعدها 'review' مش 'clear'.
--
-- ٢) الموقع بيرد 200 بس الصفحة فاضية (المحتوى بيتبني بجافاسكريبت).
--    cliks.com.sa بيرجع ٦١٩ بايت. صفر إشارات مش لأنه نضيف، لأ لأن مفيش نص
--    نقراه أصلاً. الإصلاح: أقل من 2 كيلوبايت وصفر إشارات → 'review'.
--
-- ٣) ٤٥ صف اتفحصوا يوم 2026-12-08 بين 16:15 و16:31، وهي الدقايق اللي كان فيها
--    حد الإشارات مرفوع لـ ٥ أثناء التجربة. اللي جاب ٣ أو ٤ عدّى، والحد رجع ٣
--    من غير ما الصفوف دي تتحسب تاني. فيهم وكالات واضحة (curioo.om,
--    visiontechnology.om, hullaa.om). الإصلاح: ترجيعهم 'scored' عشان التيك
--    التالي يأرشفهم بالحد الصح.
--
-- ⚠ ورابعة، وهي أهم درس: حالة 'review' اتعملت في 093 ومحدش بيعرضها في أي
--    شاشة. يعني الصفوف كانت هتروح لحالة صامتة تانية بدل ما تتعرض. فالتعديل ده
--    بيضيف competitor_review_list / competitor_review_resolve، والواجهة بتعرضهم.
--    القاعدة: أي حالة بيتحط فيها صف لازم يكون ليها مكان في الشاشة، وإلا هي
--    سلة مهملات مش حالة.

-- ١ — عدّاد المحاولات
alter table public.competitor_queue
  add column if not exists attempts int not null default 0;


-- ٢ — التيك، بالتلات إصلاحات
create or replace function public.competitor_screen_tick(
  p_batch integer default 60,
  p_include_strict boolean default false
)
returns table(archived integer, scored integer, fetched integer)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n_arch int := 0; n_score int := 0; n_fetch int := 0; v_min int;
begin
  v_min := public.setting_num('competitor_min_signals', 3)::int;

  -- دومين اتحكم عليه قبل كده = دليل مباشر، بيسري على الاتنين
  update public.competitor_queue q set
    state = 'scored', hit_count = a.evidence_hits, hits = coalesce(a.evidence, '')
  from (
    select distinct on (public.competitor_host(website)) public.competitor_host(website) as host,
           evidence, evidence_hits
    from public.leads_archive_competitor where evidence_hits is not null
    order by public.competitor_host(website), archived_at desc
  ) a
  where q.state = 'queued' and q.host = a.host;

  -- ⚠ الأرشفة التلقائية للي عليه شك بس. صفوف المسح الشامل عمرها ما تتأرشف لوحدها:
  -- العلامات مش مميِّزة كفاية على مجموعة نسبة الوكالات فيها ضعيفة (اتقاس: منظّم
  -- معارض ومتجر اتشالوا غلط). فبتتعلّم 'review' والأدمن هو اللي يقرر.
  if to_regclass('pg_temp._moved') is not null then drop table _moved; end if;
  create temp table _moved on commit drop as
  with moved as (
    insert into public.leads_archive_competitor
    select l.*, now(), q.hits, q.hit_count
    from public.competitor_queue q join public.leads l on l.id = q.lead_id
    where q.state = 'scored' and not q.strict and q.hit_count >= v_min
    on conflict (id) do nothing
    returning id
  )
  select id from moved;

  select count(*) into n_arch from _moved;
  delete from public.leads l using _moved m where m.id = l.id;

  update public.competitor_queue set state = 'clear'
  where state = 'scored' and not strict and coalesce(hit_count, 0) < v_min;

  update public.competitor_queue set state = 'review'
  where state = 'scored' and strict;

  -- التقييم: الصفحة الفاضية مش نضيفة، هي مش مقروءة
  with resp as (
    select q.lead_id, r.content, length(r.content) as clen
    from public.competitor_queue q
    join net._http_response r on r.id = q.req_id
    where q.state = 'fetching' and r.status_code between 200 and 299 and r.content is not null
  ),
  scored_rows as (
    select resp.lead_id, resp.clen,
           count(*) filter (where lower(left(resp.content, 400000)) ~ s.pat) as hit_count,
           string_agg(s.label, ' · ') filter (where lower(left(resp.content, 400000)) ~ s.pat) as hits
    from resp cross join public.competitor_signals s
    where s.is_active
    group by resp.lead_id, resp.clen
  ),
  upd as (
    update public.competitor_queue q
       set state = case when sr.clen < 2000 and sr.hit_count = 0 then 'review' else 'scored' end,
           hit_count = sr.hit_count,
           hits = case when sr.clen < 2000 and sr.hit_count = 0
                       then 'الصفحة فاضية (' || sr.clen || ' بايت) — المحتوى بيتبني بجافاسكريبت، الفلتر مش شايف نص'
                       else sr.hits end
      from scored_rows sr where sr.lead_id = q.lead_id
    returning 1
  )
  select count(*) into n_score from upd;

  -- ما فتحش: نعيد المحاولة، وبعد ٣ مرات نعرضه للمراجعة. مش 'clear' أبداً.
  update public.competitor_queue
     set attempts = attempts + 1,
         state    = case when attempts + 1 >= 3 then 'review' else 'queued' end,
         hits     = case when attempts + 1 >= 3
                         then 'الموقع مافتحش بعد ٣ محاولات — الفلتر معرفش يحكم عليه'
                         else null end,
         hit_count = null,
         req_id    = null
   where state = 'fetching' and fired_at < now() - interval '3 minutes';

  with picked as (
    select lead_id, host from public.competitor_queue
    where state = 'queued' and (p_include_strict or not strict)
    order by queued_at limit p_batch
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


-- ٣ — عرض صفوف المراجعة، وإلا الحالة دي سلة مهملات صامتة
create or replace function public.competitor_review_list(
  p_limit integer default 200,
  p_offset integer default 0
)
returns table(
  lead_id uuid, name text, company text, website text, host text,
  hits text, hit_count int, attempts int, queued_at timestamptz
)
language sql
security definer
set search_path to 'public'
as $function$
  select q.lead_id, l.name, l.company, l.website, q.host,
         q.hits, q.hit_count, q.attempts, q.queued_at
  from public.competitor_queue q
  join public.leads l on l.id = q.lead_id
  where public.my_role() = 'admin' and q.state = 'review'
  order by coalesce(q.hit_count, 0) desc, q.queued_at
  limit greatest(p_limit, 0) offset greatest(p_offset, 0);
$function$;


-- قرار الأدمن على صف مراجعة: منافس (يتأرشف ويتمنع) أو لأ (يفضل في القايمة)
create or replace function public.competitor_review_resolve(
  p_lead uuid,
  p_is_competitor boolean
)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if public.my_role() <> 'admin' then raise exception 'Only admin can resolve'; end if;

  if p_is_competitor then
    insert into public.leads_archive_competitor
    select l.*, now(),
           coalesce(q.hits, 'قرار يدوي من الأدمن'),
           coalesce(q.hit_count, 0)
    from public.competitor_queue q join public.leads l on l.id = q.lead_id
    where q.lead_id = p_lead and q.state = 'review'
    on conflict (id) do nothing;

    delete from public.leads where id = p_lead;
    update public.competitor_queue set state = 'scored' where lead_id = p_lead;
  else
    update public.competitor_queue
       set state = 'clear', hits = coalesce(hits, '') || ' · الأدمن قال مش منافس'
     where lead_id = p_lead and state = 'review';
  end if;
end $function$;

revoke all on function public.competitor_review_list(integer, integer) from public;
revoke all on function public.competitor_review_resolve(uuid, boolean) from public;
grant execute on function public.competitor_review_list(integer, integer) to authenticated, service_role;
grant execute on function public.competitor_review_resolve(uuid, boolean) to authenticated, service_role;
