-- 124 — أسعار الصرف بتتحدّث لوحدها كل يوم
--
-- أحمد: «هات التسعيرات من على النت وخليها على طول update».
--
-- المصدر: ExchangeRate-API (open.er-api.com) — مجاني، من غير مفتاح، بيتحدّث
-- مرة في اليوم. **شرط استخدامه نسبة المصدر**، ومكتوبة في شاشة أسعار الصرف
-- (`AdminFxRates.tsx`) — ماتشيلهاش.
--
-- نفس ميكانيكا محرك الاكتشاف: دالة بتبعت الطلب (pg_net غير متزامن) ودالة
-- بتلم الرد بعدها. مفيش `await` مفتوح جوه نداء واحد.
--   fx-sync-send    → '40 4 * * *'   (7:40 صباحاً بتوقيت القاهرة)
--   fx-sync-collect → '*/10 * * * *' (بترجّع صفر فوراً لو مفيش طلب مستني)
-- ⚠ لازم تتأكد إنهم في `cron.job` فعلاً، مش إن الدوال موجودة بس (درس 087).
--
-- ⚠ الطلب بيتبعت بـ base = USD **مرة واحدة بس**، والباقي cross rate:
--   سعر العملة C مقابل العملة الأساسية B = rates[B] / rates[C].
--   كده طلب واحد بيخدم كل المساحات مهما كانت عملتها الأساسية.
--
-- ⚠ مابيكتبش صف جديد لو السعر زي آخر سعر مسجّل — وإلا السجل يتملى صفوف
--   متكررة كل يوم ومايبقاش مقروء. والعملات اللي احنا شغالين بيها بس
--   (`country_currencies`)، مش الـ 160 عملة اللي الـ API بيرجّعها.
--
-- ⚠ `http-response-gc` بيمسح `net._http_response` القديم كل ٥ دقايق،
--   فالـ collect لازم يلحق الرد. كل ١٠ دقايق كفاية بفارق كبير.
--
-- التحقق بعد التطبيق: الأسعار المربوطة بالدولار لازم تطابق سعر ربطها بالظبط —
-- ده أرخص فحص للحساب كله:
--   AED 1.0211 (3.75 ÷ 3.6725) · QAR 1.0302 (3.75 ÷ 3.64)
--   BHD 9.9734 (3.75 ÷ 0.376) · OMR 9.7530 (3.75 ÷ 0.3845)
-- لو واحد منهم بعيد، يبقى في حاجة غلط في الـ cross rate مش في المصدر.

create table if not exists public.fx_sync_state (
  id boolean primary key default true check (id),
  request_id bigint,
  sent_at timestamptz,
  collected_at timestamptz,
  last_result text,
  rows_written integer
);
insert into public.fx_sync_state (id) values (true) on conflict (id) do nothing;

alter table public.fx_sync_state enable row level security;
drop policy if exists fx_sync_state_read on public.fx_sync_state;
create policy fx_sync_state_read on public.fx_sync_state for select to public
  using ((select public.is_super_admin()));
revoke all on public.fx_sync_state from public, anon, authenticated;
grant select on public.fx_sync_state to authenticated;

CREATE OR REPLACE FUNCTION public.fx_sync_collect()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'net'
AS $function$
declare
  st public.fx_sync_state;
  resp record;
  body jsonb;
  rates jsonb;
  n integer := 0;
  w record;
  cur text;
  base_rate numeric;
  cur_rate numeric;
  val numeric;
  latest numeric;
begin
  select * into st from public.fx_sync_state where id;
  if st.request_id is null or st.collected_at is not null then return 0; end if;

  select status_code, content into resp
  from net._http_response where id = st.request_id;
  if not found then return 0; end if;   -- لسه مارجعش، نسيبه للمرة الجاية

  if resp.status_code is distinct from 200 then
    update public.fx_sync_state
       set collected_at = now(), last_result = 'HTTP ' || coalesce(resp.status_code::text,'?'), rows_written = 0
     where id;
    return 0;
  end if;

  begin
    body := resp.content::jsonb;
  exception when others then
    update public.fx_sync_state set collected_at = now(), last_result = 'رد مش JSON', rows_written = 0 where id;
    return 0;
  end;

  if body->>'result' is distinct from 'success' then
    update public.fx_sync_state
       set collected_at = now(), last_result = 'المصدر رد: ' || coalesce(body->>'result','?'), rows_written = 0
     where id;
    return 0;
  end if;

  rates := body->'rates';

  for w in select id, base_currency from public.workspaces where is_active loop
    base_rate := nullif(rates->>w.base_currency, '')::numeric;
    if base_rate is null or base_rate = 0 then continue; end if;

    -- العملات اللي احنا شغالين بيها فعلاً بس
    for cur in select distinct c.currency from public.country_currencies c loop
      if cur = w.base_currency then continue; end if;
      cur_rate := nullif(rates->>cur, '')::numeric;
      if cur_rate is null or cur_rate = 0 then continue; end if;

      -- سعر وحدة واحدة من cur بالعملة الأساسية للمساحة
      val := round(base_rate / cur_rate, 6);
      if val <= 0 then continue; end if;

      -- ماتكتبش صف جديد لو السعر زي آخر سعر مسجّل — السجل يفضل مقروء
      select r.to_base into latest from public.fx_rates r
       where r.workspace_id = w.id and r.currency = cur
       order by r.effective_date desc limit 1;
      if latest is not null and latest = val then continue; end if;

      insert into public.fx_rates (workspace_id, currency, to_base, effective_date, set_by)
      values (w.id, cur, val, current_date, null)
      on conflict (workspace_id, currency, effective_date)
        do update set to_base = excluded.to_base;
      n := n + 1;
    end loop;
  end loop;

  update public.fx_sync_state
     set collected_at = now(),
         last_result = 'تمام · ' || coalesce(body->>'time_last_update_utc','') ,
         rows_written = n
   where id;
  return n;
end $function$
;

CREATE OR REPLACE FUNCTION public.fx_sync_send()
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'net'
AS $function$
declare rid bigint;
begin
  select net.http_get(
           url := 'https://open.er-api.com/v6/latest/USD',
           timeout_milliseconds := 20000
         ) into rid;
  update public.fx_sync_state
     set request_id = rid, sent_at = now(), collected_at = null, last_result = null
   where id;
  return rid;
end $function$
;

-- ⚠ الدالتين دول للكرون بس — مفيش حد يناديهم من المتصفح.
revoke all on function public.fx_sync_send() from public, anon, authenticated;
revoke all on function public.fx_sync_collect() from public, anon, authenticated;

select cron.schedule('fx-sync-send',    '40 4 * * *',   'select public.fx_sync_send()');
select cron.schedule('fx-sync-collect', '*/10 * * * *', 'select public.fx_sync_collect()');
