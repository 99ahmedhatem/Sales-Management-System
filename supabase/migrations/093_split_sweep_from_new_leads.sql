-- 093: فصل فرز العملاء الجداد عن المسح الشامل.
--
-- ⚠ الاتنين كانوا على نفس جوب الكرون. فلما وقفت المسح الشامل (اللي دقته ضعيفة على
-- القايمة القديمة) وقفت معاه فرز الاستيراد الجديد (اللي دقته ~96%) — والعميل الجديد
-- بقى يتحجز في الطابور ومحدش يقراه، في صمت. الدرس: جوب واحد بيخدم غرضين، إيقاف
-- أحدهما بيطفّي التاني من غير ما حد ياخد باله.
--
-- دلوقتي الكرون بياخد اللي عليه شك بس (strict = false). صفوف المسح الشامل بتتقيّم
-- ومابتتأرشفش — بتروح لحالة 'review' والأدمن هو اللي يقرر.
--
-- والأرشفة التلقائية للي عليه شك بس عن قصد: العلامات مش مميِّزة كفاية على مجموعة
-- نسبة الوكالات فيها ضعيفة. اتقاس على عيّنة اتحققت منها بفتح المواقع: منظّم معارض
-- (pajill.com) ومتجر إلكتروني (fatemahbusines.com) اتشالوا غلط بالحد الصارم.
create or replace function public.competitor_screen_tick(
  p_batch int default 60, p_include_strict boolean default false)
returns table (archived int, scored int, fetched int)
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

  -- المسح الشامل بيوقف هنا: مرشّح للمراجعة، مش قرار
  update public.competitor_queue set state = 'review'
  where state = 'scored' and strict;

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

  update public.competitor_queue
     set state = 'clear', hit_count = -1, hits = 'الموقع مافتحش'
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

revoke all on function public.competitor_screen_tick(int, boolean) from public;
grant execute on function public.competitor_screen_tick(int, boolean) to service_role;
drop function if exists public.competitor_screen_tick(int);

-- الصفوف اللي كانت طايرة لما الجوب وقف: رجّعهم للطابور بدل ما يفضلوا معلّقين للأبد
update public.competitor_queue set state = 'queued', req_id = null, fired_at = null
where state = 'fetching';

select cron.unschedule('competitor-screen') where exists (select 1 from cron.job where jobname = 'competitor-screen');
select cron.schedule('competitor-screen', '* * * * *',
  $cron$ select public.competitor_screen_tick(60, false); $cron$);
