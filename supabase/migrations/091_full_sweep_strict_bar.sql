-- 091: فحص القايمة كلها، بحد أعلى للعملاء اللي مفيش عليهم شك مسبق.
--
-- ⚠ حد الـ٣ علامات اتقاس على عملاء **اسمهم أو دومينهم بيقول وكالة أصلاً**. هناك الدليل
-- من الصفحة بيأكّد شك موجود، ونسبة الوكالات في الدفعة دي كانت عالية (٢٤ من ٦٠٢).
--
-- لكن الـ٢٤ ألف الباقيين مفيش عليهم أي شك مسبق — نسبة الوكالات فيهم أقل بكتير. ونفس
-- الحد على مجموعة نسبة الإيجابي فيها ضعيفة بيقلب النتيجة: أغلب اللي هيتشال هيبقى غلط،
-- مش لأن الفحص اتغيّر، لكن لأن احتمال الوكالة من الأول أقل. ده مش تشدد زيادة، ده
-- تصحيح: قوة الدليل المطلوبة بتزيد لما الشك المبدئي يقل.
--
-- فالحد عليهم ٥ علامات بدل ٣. والنتيجة الأهم: اللي ما يعدّيش بيفضل عميل.
alter table public.competitor_queue
  add column if not exists strict boolean not null default false;

insert into public.app_settings (key, value)
values ('competitor_min_signals_strict', '5')
on conflict (key) do nothing;

create or replace function public.competitor_screen_tick(p_batch int default 60)
returns table (archived int, scored int, fetched int)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare n_arch int := 0; n_score int := 0; n_fetch int := 0; v_min int; v_strict int;
begin
  v_min    := public.setting_num('competitor_min_signals', 3)::int;
  v_strict := public.setting_num('competitor_min_signals_strict', 5)::int;

  -- دومين اتحكم عليه قبل كده = الحكم نفسه. ده دليل مباشر مش استنتاج، فبيسري على
  -- الاتنين: اللي عليه شك واللي مفيش عليه.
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

  if to_regclass('pg_temp._moved') is not null then drop table _moved; end if;
  create temp table _moved on commit drop as
  with moved as (
    insert into public.leads_archive_competitor
    select l.*, now(), q.hits, q.hit_count
    from public.competitor_queue q join public.leads l on l.id = q.lead_id
    where q.state = 'scored'
      and q.hit_count >= case when q.strict then v_strict else v_min end
    on conflict (id) do nothing
    returning id
  )
  select id from moved;

  select count(*) into n_arch from _moved;
  delete from public.leads l using _moved m where m.id = l.id;

  update public.competitor_queue set state = 'clear'
  where state = 'scored'
    and coalesce(hit_count, 0) < case when strict then v_strict else v_min end;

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

  -- اللي عليه شك الأول: نتيجته أهم وأسرع فايدة
  with picked as (
    select lead_id, host from public.competitor_queue
    where state = 'queued' order by strict, queued_at limit p_batch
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

revoke all on function public.competitor_screen_tick(int) from public;
grant execute on function public.competitor_screen_tick(int) to service_role;

-- باقي القايمة كلها، بالحد الأعلى
insert into public.competitor_queue (lead_id, host, strict)
select l.id, public.competitor_host(l.website), true
from public.leads l
where public.competitor_host(l.website) is not null
on conflict (lead_id) do nothing;

-- دفعة أكبر عشان الـ٢٤ ألف يخلصوا في ساعتين تقريبًا بدل سبع ساعات
select cron.unschedule('competitor-screen') where exists (select 1 from cron.job where jobname = 'competitor-screen');
select cron.schedule('competitor-screen', '* * * * *', $cron$ select public.competitor_screen_tick(200); $cron$);
