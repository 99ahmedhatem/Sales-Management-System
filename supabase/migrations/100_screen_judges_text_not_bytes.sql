-- 100: فلتر المنافسين كان بيحكم على **حجم** الصفحة بدل **نصها**.
--
-- القاعدة اللي 095 حطتها: `clen < 2000 and hit_count = 0` → review. دي بتمسك الصفحة
-- الفاضية تمامًا بس، ومابتمسكش الحالة الأخطر: الصفحة اللي بتيجي **كبيرة وفاضية من
-- النص**. متجر سلة اتقاس فعليًا (ديسمبر ٢٠٢٦) وصفحته ٨٨ ألف بايت وفيها ١٩٢ كلمة بس،
-- والباقي سكربتات وستايل. وكالة تسويق موقعها متبني بجافاسكربت بتعدّي بالظبط كده:
-- صفر إشارات، حجم كبير، فتتسجّل `clear` وتروح لمندوب يكلمها.
--
-- نفس العمى اللي خلّى تقرير العميل يقول «مافيش حسابات سوشيال» لمتجر عنده إنستقرام
-- وسناب وتيك توك. الحكم لازم يبقى على النص الظاهر، مش على البايتات.
--
-- التغيير:
--   1) بنحسب الكلمات الظاهرة بعد شيل <script> و <style> وكل الوسوم.
--   2) «مش مقروءة» = صفر إشارات مع (حجم < 2000 **أو** كلمات ظاهرة < 40 **أو** الصفحة
--      نفسها بتقول «فعّل الجافاسكربت»).
--   3) الصفوف اللي اتحكم عليها بالقاعدة القديمة بصفر إشارات بترجع الطابور تتقرا تاني.

create or replace function public.competitor_screen_tick(
  p_batch int default 40, p_include_strict boolean default false)
returns table (archived int, scored int, fetched int)
language plpgsql security definer set search_path = public as $fn$
declare
  n_arch int := 0; n_score int := 0; n_fetch int := 0; v_min int;
  v_backlog int;
begin
  v_min := public.setting_num('competitor_min_signals', 3)::int;

  delete from net._http_response where created < now() - interval '10 minutes';
  select count(*) into v_backlog from net._http_response;

  update public.competitor_queue q set
    state = 'scored', hit_count = a.evidence_hits, hits = coalesce(a.evidence, '')
  from (
    select distinct on (public.competitor_host(website)) public.competitor_host(website) as host,
           evidence, evidence_hits
    from public.leads_archive_competitor where evidence_hits is not null
    order by public.competitor_host(website), archived_at desc
  ) a
  where q.state = 'queued' and q.host = a.host;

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

  update public.competitor_queue
  set state = case when coalesce(hit_count, -1) < 0 or hit_count >= v_min
                   then 'review' else 'clear' end
  where state = 'scored' and strict;

  with resp as (
    select q.lead_id,
           left(r.content, 250000) as content,
           length(r.content) as clen,
           -- النص الظاهر: شيل السكربتات والستايل الأول (دول أغلب حجم صفحة سلة)،
           -- وبعدين كل الوسوم، والباقي هو اللي الزائر بيقراه فعلاً.
           coalesce(array_length(regexp_split_to_array(
             btrim(regexp_replace(
               regexp_replace(left(r.content, 250000),
                 '<(script|style)[^>]*>.*?</\1\s*>', ' ', 'gis'),
               '<[^>]*>', ' ', 'g')),
             '\s+'), 1), 0) as vwords,
           (lower(left(r.content, 250000)) like '%enable-javascript.com%'
             or lower(left(r.content, 250000)) like '%enable javascript%'
             or left(r.content, 250000) like '%تفعيل الجافا%') as no_js
    from public.competitor_queue q
    join net._http_response r on r.id = q.req_id
    where q.state = 'fetching' and r.status_code between 200 and 299 and r.content is not null
  ),
  scored_rows as (
    select resp.lead_id, resp.clen, resp.vwords, resp.no_js,
           count(*) filter (where lower(resp.content) ~ s.pat) as hit_count,
           string_agg(s.label, ' · ') filter (where lower(resp.content) ~ s.pat) as hits
    from resp cross join public.competitor_signals s
    where s.is_active
    group by resp.lead_id, resp.clen, resp.vwords, resp.no_js
  ),
  judged as (
    select sr.*,
           (sr.hit_count = 0 and (sr.clen < 2000 or sr.vwords < 40 or sr.no_js)) as unreadable
    from scored_rows sr
  ),
  upd as (
    update public.competitor_queue q
       set state = case when j.unreadable then 'review' else 'scored' end,
           hit_count = j.hit_count,
           hits = case when j.unreadable
                       then 'الفلتر مش شايف نص الصفحة ('
                            || j.vwords || ' كلمة ظاهرة من ' || j.clen || ' بايت'
                            || case when j.no_js then '، والصفحة بتطلب جافاسكربت' else '' end
                            || ') — محتاجة عين بشرية'
                       else j.hits end
      from judged j where j.lead_id = q.lead_id
    returning 1
  )
  select count(*) into n_score from upd;

  update public.competitor_queue q
     set state = case when r.status_code = 429 or r.status_code >= 500
                      then 'queued' else 'review' end,
         attempts = q.attempts + 1,
         hit_count = null,
         hits = case when r.status_code = 429 or r.status_code >= 500 then null
                     else 'الموقع رد بكود ' || r.status_code || ' — الفلتر معرفش يقرا صفحته' end,
         req_id = null
    from net._http_response r
   where r.id = q.req_id and q.state = 'fetching'
     and (r.status_code not between 200 and 299 or r.content is null);

  update public.competitor_queue
     set attempts = attempts + 1,
         state    = case when attempts + 1 >= 3 then 'review' else 'queued' end,
         hits     = case when attempts + 1 >= 3
                         then 'الموقع مافتحش بعد ٣ محاولات — الفلتر معرفش يحكم عليه'
                         else null end,
         hit_count = null,
         req_id    = null
   where state = 'fetching' and fired_at < now() - interval '45 seconds';

  if v_backlog > 2000 then
    return query select n_arch, n_score, 0;
    return;
  end if;

  with picked as (
    select lead_id, host from public.competitor_queue
    where state = 'queued' and (p_include_strict or not strict)
    order by strict, queued_at limit least(p_batch, 40)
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
end $fn$;

-- الصفوف اللي اتحكم عليها بالقاعدة القديمة وطلعت بصفر إشارات: مش معروف إذا كانت
-- نضيفة فعلاً ولا إحنا اللي ماقريناهاش. بترجع الطابور تتقرا تاني بالقاعدة الجديدة.
-- ⚠ بترجع آخر الطابور (strict بيترتب الأخير في 099)، فأي شيت جديد لسه بيسبقها.
-- بنعيد فحص الصفوف اللي جات من غربلة الأسماء بس (strict = false): دول اللي اسمهم أو
-- دومينهم فيه كلمة وكالة **و** مقدرناش نقرا صفحتهم، فـ«نضيف» عليهم كان أضعف حكم ممكن،
-- وهما اللي المندوبين بيشتغلوا عليهم. عددهم ٢٨٤ وقت الميجريشن.
-- صفوف المسح العام (strict = true، حوالي ١٠٥٥٢) مش بترجع هنا عن قصد: مالهمش قرينة من
-- الاسم أصلاً، وإرجاعهم كان هيزوّد طابور المراجعة بآلاف من غير ما يغيّر حاجة في الشغل.
update public.competitor_queue
   set state = 'queued', attempts = 0, req_id = null, hits = null, hit_count = null,
       queued_at = now()
 where state = 'clear' and coalesce(hit_count, 0) = 0 and not strict;
