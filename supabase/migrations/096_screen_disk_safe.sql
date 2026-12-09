-- 096_screen_disk_safe.sql
--
-- ⚠ التعديل ده سببه عطل حقيقي: يوم 2026-12-09 فحص المنافسين ملا قرص الداتابيز
-- وأوقف المشروع كله. السستم فضل ساعتين مايقدرش يكتب أي حاجة — لا تسجيل
-- محاولات التواصل ولا أي شغل للفريق.
--
-- السبب: `pg_net` بيخزّن **نص كل صفحة بالكامل** في `net._http_response`.
-- 25,000 طلب × ~48 كيلو = **1180 ميجا** على قرص الخطة المجانية (500 ميجا).
-- بيانات انطلاق الحقيقية كلها 180 ميجا بس — يعني الجدول المؤقت أكل القرص لوحده.
--
-- الحساب البسيط ده كان ممكن يتعمل في دقيقة قبل التشغيل. الدرس:
-- **أي حاجة بتتخزّن مع كل عملية، احسب حجمها × عدد العمليات قبل ما تشغّل.**
--
-- التعديل بيعمل تلات حاجات تمنع التكرار:
--   1) التنضيف بيحصل **في أول التيك** قبل ما يتبعت أي طلب جديد — مش في الآخر
--      ومش في مهمة منفصلة ممكن تقف لوحدها وتسيب الفحص شغال.
--   2) حد أقصى للطلبات الجارية: لو الجدول كبر عن 2000 صف، التيك ما يبعتش
--      طلبات جديدة خالص لحد ما ينضف.
--   3) السرعة 40/دقيقة بدل 120 (كمان بتقلل حجب سلة وكلاودفلير).
--
-- ملاحظة على القراءة: كان بيقرا 400,000 حرف من كل صفحة. العلامات كلها بتظهر
-- في أول الصفحة (العنوان، القوائم، الوصف)، فـ 50,000 كافية — وده بيقلل الشغل
-- على المعالج كمان. المساحة نفسها بتتحل بالتنضيف لأن pg_net بيخزّن الرد كامل
-- بغض النظر عن اللي إحنا بنقراه.

create or replace function public.competitor_screen_tick(
  p_batch integer default 40,
  p_include_strict boolean default false
)
returns table(archived integer, scored integer, fetched integer)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  n_arch int := 0; n_score int := 0; n_fetch int := 0; v_min int;
  v_backlog int;
begin
  v_min := public.setting_num('competitor_min_signals', 3)::int;

  -- ⚠ (1) التنضيف الأول وقبل أي حاجة. الردود عمرها أكتر من 10 دقايق
  -- مستحيل تكون لسه مطلوبة: مهلة الاتصال 8 ثواني ومهلة الصف 45 ثانية.
  delete from net._http_response where created < now() - interval '10 minutes';

  -- (2) صمام أمان: لو الجدول متكدّس، ما نبعتش طلبات جديدة خالص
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

  update public.competitor_queue set state = 'review'
  where state = 'scored' and strict;

  with resp as (
    select q.lead_id, left(r.content, 50000) as content, length(r.content) as clen
    from public.competitor_queue q
    join net._http_response r on r.id = q.req_id
    where q.state = 'fetching' and r.status_code between 200 and 299 and r.content is not null
  ),
  scored_rows as (
    select resp.lead_id, resp.clen,
           count(*) filter (where lower(resp.content) ~ s.pat) as hit_count,
           string_agg(s.label, ' · ') filter (where lower(resp.content) ~ s.pat) as hits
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

  -- 429 و5xx = حجب مؤقت بسبب سرعتنا، مش حكم على الموقع → يرجع الطابور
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

  -- ⚠ مهلة pg_net نفسها 8 ثواني، فالرد اللي ما جاش في 45 ثانية عمره ما هييجي
  update public.competitor_queue
     set attempts = attempts + 1,
         state    = case when attempts + 1 >= 3 then 'review' else 'queued' end,
         hits     = case when attempts + 1 >= 3
                         then 'الموقع مافتحش بعد ٣ محاولات — الفلتر معرفش يحكم عليه'
                         else null end,
         hit_count = null,
         req_id    = null
   where state = 'fetching' and fired_at < now() - interval '45 seconds';

  -- (2) تطبيق صمام الأمان: متكدّس = ما نضيفش عليه
  if v_backlog > 2000 then
    return query select n_arch, n_score, 0;
    return;
  end if;

  with picked as (
    select lead_id, host from public.competitor_queue
    where state = 'queued' and (p_include_strict or not strict)
    order by queued_at limit least(p_batch, 40)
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

-- مهمة تنضيف مستقلة كمان: لو الفحص اتوقف وفي ردود متعلقة، تتمسح برضه
select cron.schedule('http-response-gc', '*/5 * * * *',
  $$ delete from net._http_response where created < now() - interval '10 minutes';
     delete from cron.job_run_details where end_time < now() - interval '2 days'; $$);
