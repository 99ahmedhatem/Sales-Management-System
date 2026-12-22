-- 122 — دوال الفلوس والعملات والعدّادات، متفلترة بالمساحة
--
-- ⚠ نفس سبب 120: الـ RLS مابيشتغلش جوه دوال SECURITY DEFINER، فالفلترة هنا
--   مكتوبة بالإيد جوه كل دالة.
--
-- أهم تلات حاجات اتصلحت هنا:
--
-- 1) can_access_deal / can_view_deal كانوا بيقولوا «my_role()='admin' → ادخل»
--    من غير أي فلترة مساحة. دول البوابة اللي بيعتمد عليها record_payment و
--    confirm_payment و create_installment_plan و set_deal_commission — يعني
--    أدمن مساحة تانية كان هيوصل لفلوس «انطلاق» من خمس دوال مرة واحدة.
--
-- 2) cancel_deal كانت my_role()='admin' وبس — إلغاء صفقات أي مساحة.
--    approve_deal كانت بتقبل admin/manager من غير فلترة مساحة كمان.
--
-- 3) create_deal: العملة بتتاخد من **بلد العميل** لو اللي بيقفل مادخلش عملة.
--    ⚠ لو مفيش سعر صرف مسجّل للعملة دي، الصفقة بتترفض برسالة عربية واضحة.
--       السستم مابيخترعش سعر صرف أبداً. استخدم missing_fx_rates() عشان تعرف
--       إيه الناقص — آخر مرة اتشغّلت: OMR (9,873 عميل) و KWD (393) وأول حاجة
--       محتاجة سعر.
--    ⚠ لازم drop للنسخة القديمة الأول: زيادة باراميترات بـ create or replace
--       بتعمل overload تاني والاتنين بـ defaults → النداء بيترفض كـ ambiguous.
--
-- ⚠ phone_key مابينفعش لمعرفة البلد: بيشيل كود الدولة ويسيب آخر ٩ أرقام بس
--   (+96560937154 → 560937154)، فـ lead_currency بتقرا من l.phone الكامل.
--   اتمسك بالاختبار: عميل كويزي من غير بلد كان بيرجّع SAR.
--   وكمان: البلد المكتوبة بتكسب الرقم — عميل كويتي برقم سعودي يفضل KWD.
--
-- get_effective_profile بقت ترجّع is_workspace_admin / is_super_admin /
-- workspace_id / workspace_name / base_currency. الواجهة بتخلي role = 'admin'
-- لأدمن المساحة عشان الشاشات تظهر، **والدور في الداتابيز بيفضل manager** —
-- فكل دالة عامة بترفضه من نفسها. الحماية في الداتابيز مش في الواجهة.

drop function if exists public.create_deal(uuid, uuid, numeric, date, text);

CREATE OR REPLACE FUNCTION public.approve_deal(target_deal_id uuid, override_reason_text text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  caller_role text; caller_status text;
  deal_row public.deals%rowtype;
  latest_review public.contract_reviews%rowtype;
  override_reason text; override_words integer;
  v_admin boolean;
begin
  select u.role, u.status into caller_role, caller_status
  from public.users u where u.id = public.acting_uid();
  if caller_role is null
     or (caller_role not in ('admin','manager') and not public.is_ws_admin())
     or caller_status is distinct from 'active'
  then
    raise exception 'Only an active admin or manager can approve deals';
  end if;

  select * into deal_row from public.deals d where d.id = target_deal_id for update;
  if not found or deal_row.status not in ('contract_uploaded', 'pending_approval') then
    raise exception 'Deal is not waiting for approval';
  end if;

  -- ⚠ البوابة الجديدة: الصفقة لازم تكون في مساحتك (إلا الأدمن الأساسي)
  if not public.is_super_admin()
     and deal_row.workspace_id is distinct from public.my_workspace() then
    raise exception 'الصفقة دي مش في مساحتك';
  end if;

  -- «أدمن فعلي» = أدمن أساسي، أو أدمن/أدمن-مساحة والصفقة في مساحته
  v_admin := public.is_super_admin()
             or ((caller_role = 'admin' or public.is_ws_admin())
                 and deal_row.workspace_id is not distinct from public.my_workspace());

  if deal_row.contract_path is null then
    raise exception 'Upload a signed contract before approving this deal';
  end if;

  if not v_admin and caller_role = 'manager'
     and deal_row.closed_by_user_id is distinct from public.acting_uid()
     and not exists (
       select 1 from public.users team_member
       where team_member.manager_id = public.acting_uid()
         and team_member.id in (deal_row.sales_user_id, deal_row.telesales_user_id))
  then
    raise exception 'You can only approve deals from your team';
  end if;

  select * into latest_review from public.contract_reviews r
   where r.deal_id = target_deal_id order by r.created_at desc, r.id desc limit 1;
  if not found then raise exception 'Complete the contract review before approving this deal'; end if;
  if latest_review.status in ('queued','processing') then
    raise exception 'Wait for the current contract review to finish';
  end if;

  if latest_review.status <> 'passed' then
    if not v_admin then raise exception 'The latest contract review must pass before approval'; end if;
    override_reason := trim(coalesce(override_reason_text, ''));
    override_words := cardinality(regexp_split_to_array(override_reason, '\s+'));
    if override_reason = '' or override_words < 5 then
      raise exception 'Admin override requires a written reason of at least five words';
    end if;
  end if;

  update public.deals
     set status = 'approved',
         approved_by = public.acting_uid(),
         approved_at = now(),
         approval_override_reason = case when latest_review.status = 'passed' then null else override_reason end,
         updated_at = now()
   where id = target_deal_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.can_access_deal(p_deal_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1 from public.deals d
    where d.id = p_deal_id and (
      public.is_super_admin()
      or ((public.my_role() = 'admin' or public.is_ws_admin())
          and d.workspace_id is not distinct from public.my_workspace())
      or public.acting_uid() in (d.closed_by_user_id, d.sales_user_id, d.telesales_user_id)
      or exists (select 1 from public.users u
                 where u.manager_id = public.acting_uid()
                   and u.id in (d.closed_by_user_id, d.sales_user_id, d.telesales_user_id))
    )
  )
$function$
;

CREATE OR REPLACE FUNCTION public.can_view_deal(p_deal_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.acting_uid(); r text := public.my_role(); d public.deals; team uuid[];
begin
  if me is null or r is null then return false; end if;
  select * into d from public.deals where id = p_deal_id;
  if not found then return false; end if;
  if public.is_super_admin() then return true; end if;
  if (r = 'admin' or public.is_ws_admin())
     and d.workspace_id is not distinct from public.my_workspace() then
    return true;
  end if;
  if r = 'admin' then return false; end if;   -- أدمن مساحة تانية: لأ
  if r = 'manager' then
    select array_agg(u.id) into team from public.users u where u.manager_id = me;
    return coalesce(d.sales_user_id = any(coalesce(team,'{}')) or d.telesales_user_id = any(coalesce(team,'{}')) or d.closed_by_user_id = any(coalesce(team,'{}')), false)
           or me in (d.sales_user_id, d.telesales_user_id, d.closed_by_user_id);
  end if;
  return me in (d.sales_user_id, d.telesales_user_id, d.closed_by_user_id);
end $function$
;

CREATE OR REPLACE FUNCTION public.cancel_deal(p_deal_id uuid, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ws uuid;
begin
  if public.my_role() <> 'admin' and not public.is_ws_admin() then
    raise exception 'Only admin can cancel deals';
  end if;
  select workspace_id into v_ws from public.deals where id = p_deal_id;
  if not found then raise exception 'Deal not found or already cancelled'; end if;
  if not public.is_super_admin() and v_ws is distinct from public.my_workspace() then
    raise exception 'الصفقة دي مش في مساحتك';
  end if;
  update public.deals
     set status = 'cancelled',
         notes = coalesce(notes || E'\n', '') || 'Cancelled: ' || coalesce(p_reason, '-'),
         updated_at = now()
   where id = p_deal_id and status <> 'cancelled';
  if not found then raise exception 'Deal not found or already cancelled'; end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.count_unassigned_leads(p_country text DEFAULT NULL::text, p_quality text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select count(*) from public.leads l
  where (public.my_role() in ('admin','manager') or public.is_ws_admin())
    and l.workspace_id = (select public.my_workspace())
    and l.assigned_to is null
    and (p_country is null or l.region = p_country)
    and (p_quality is null or l.data_quality = p_quality)
$function$
;

CREATE OR REPLACE FUNCTION public.create_deal(target_lead_id uuid, target_package_id uuid, target_price_sar numeric, target_start_date date, deal_notes text DEFAULT NULL::text, p_currency text DEFAULT NULL::text, p_price_amount numeric DEFAULT NULL::numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare caller_role text; lead_owner uuid; pkg public.packages%rowtype;
        v_commission_percent numeric; created_deal_id uuid;
        v_ws uuid; v_base text; v_cur text; v_amount numeric; v_fx numeric; v_price_base numeric;
        v_cur_ar text;
begin
  if target_start_date is null then raise exception 'Choose a deal start date'; end if;

  lead_owner := public._deal_check_access(target_lead_id);

  select l.workspace_id into v_ws from public.leads l where l.id = target_lead_id;
  if v_ws is null then raise exception 'العميل ده مش مربوط بمساحة عمل'; end if;
  select w.base_currency into v_base from public.workspaces w where w.id = v_ws;

  -- العملة: اللي اتكتبت، وإلا عملة بلد العميل
  v_cur := coalesce(nullif(btrim(p_currency),''), public.lead_currency(target_lead_id), v_base);
  v_amount := coalesce(p_price_amount, target_price_sar);

  if v_cur = v_base then
    v_fx := 1;
  else
    v_fx := public.fx_to_base(v_ws, v_cur, target_start_date);
    if v_fx is null then
      select name_ar into v_cur_ar from public.country_currencies where currency = v_cur limit 1;
      raise exception 'العميل ده من % وعملته % — سجّل سعر صرف % مقابل % الأول من شاشة أسعار الصرف',
        coalesce(v_cur_ar,'بلد تانية'), v_cur, v_cur, v_base;
    end if;
  end if;

  if v_amount is null or v_amount < 0 then
    raise exception 'اكتب قيمة الصفقة بـ %', v_cur;
  end if;
  v_price_base := round(v_amount * v_fx, 2);

  select role into caller_role from public.users where id = public.acting_uid();

  select * into pkg from public.packages p
   where p.id = target_package_id and p.is_active = true
     and p.workspace_id = v_ws and public.can_use_package(p.id);
  if not found then raise exception 'Choose an active package'; end if;

  select commission_percent into v_commission_percent from public.users where id = public.acting_uid();

  insert into public.deals (lead_id, package_id, sales_user_id, telesales_user_id, closed_by_user_id,
    package_name, package_duration_months, list_price_sar, min_price_sar, price_sar, below_min_price,
    start_date, end_date, notes, commission_percent, commission_sar,
    currency, price_amount, fx_to_base, workspace_id)
  values (target_lead_id, target_package_id,
    case when caller_role = 'sales' or (caller_role = 'sales_telesales' and lead_owner is distinct from public.acting_uid())
         then public.acting_uid() else null end,
    lead_owner, public.acting_uid(),
    pkg.name, pkg.duration_months, pkg.price_sar, pkg.min_price_sar, v_price_base,
    v_price_base < pkg.min_price_sar,
    target_start_date, (target_start_date + make_interval(months => pkg.duration_months) - interval '1 day')::date,
    nullif(trim(deal_notes),''),
    coalesce(v_commission_percent,0), round(v_price_base * coalesce(v_commission_percent,0) / 100, 2),
    v_cur, v_amount, v_fx, v_ws)
  returning id into created_deal_id;

  return created_deal_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.fx_to_base(p_workspace uuid, p_currency text, p_date date DEFAULT CURRENT_DATE)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when p_currency is null then 1
    when p_currency = (select base_currency from public.workspaces where id = p_workspace) then 1
    else (select r.to_base from public.fx_rates r
          where r.workspace_id = p_workspace and r.currency = p_currency
            and r.effective_date <= p_date
          order by r.effective_date desc limit 1)
  end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_duplicate_stats()
 RETURNS TABLE(duplicate_groups bigint, extra_rows bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select count(*), coalesce(sum(n - 1), 0)
  from (select count(*) as n from public.leads
         where phone_key is not null
           and workspace_id = (select public.my_workspace())
         group by phone_key having count(*) > 1) g
  where public.my_role() = 'admin' or public.is_ws_admin()
$function$
;

CREATE OR REPLACE FUNCTION public.get_effective_profile()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'id', eu.id, 'full_name', eu.full_name, 'role', eu.role, 'status', eu.status,
    'email', eu.email, 'manager_id', eu.manager_id,
    'real_id', ru.id, 'real_name', ru.full_name, 'real_role', ru.role,
    'impersonating', (eu.id is distinct from ru.id),
    'is_workspace_admin', coalesce(eu.is_workspace_admin, false),
    'is_super_admin', coalesce(eu.is_super_admin, false),
    'workspace_id', eu.workspace_id,
    'workspace_name', w.name,
    'base_currency', w.base_currency
  )
  from public.users ru
  left join public.users eu on eu.id = public.acting_uid()
  left join public.workspaces w on w.id = eu.workspace_id
  where ru.id = auth.uid()
$function$
;

CREATE OR REPLACE FUNCTION public.get_lead_status_counts()
 RETURNS TABLE(status text, total bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ws uuid;
begin
  if public.my_role() is distinct from 'admin' and not public.is_ws_admin() then
    raise exception 'Only admin can read global lead counts';
  end if;
  v_ws := public.my_workspace();
  return query
    select l.status::text, count(*) from public.leads l
    where l.workspace_id = v_ws group by l.status;
end $function$
;

CREATE OR REPLACE FUNCTION public.get_leads_counts()
 RETURNS TABLE(total bigint, unassigned bigint, without_phone bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_ws uuid;
begin
  if public.my_role() is distinct from 'admin' and not public.is_ws_admin() then
    raise exception 'Only admin can read global lead counts';
  end if;
  v_ws := public.my_workspace();
  return query
    select count(*),
           count(*) filter (where assigned_to is null),
           count(*) filter (where phone is null or phone = '')
    from public.leads where workspace_id = v_ws;
end $function$
;

CREATE OR REPLACE FUNCTION public.lead_currency(p_lead_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_region text; v_phone text; v_ws uuid; v_cur text;
begin
  select l.region, l.phone, l.workspace_id into v_region, v_phone, v_ws
  from public.leads l where l.id = p_lead_id;
  if not found then return null; end if;

  -- (1) البلد المكتوبة هي الأصل — عميل كويتي برقم سعودي يفضل كويتي
  select c.currency into v_cur from public.country_currencies c
   where lower(c.country) = lower(btrim(coalesce(v_region,'')));
  if v_cur is not null then return v_cur; end if;

  -- (2) وإلا كود الدولة في الرقم، بأطول تطابق (212 المغرب قبل 21، 20 مصر …)
  if v_phone is not null then
    select c.currency into v_cur from public.country_currencies c
     where c.phone_cc is not null
       and regexp_replace(v_phone, '\D', '', 'g') like c.phone_cc || '%'
     order by length(c.phone_cc) desc
     limit 1;
    if v_cur is not null then return v_cur; end if;
  end if;

  -- (3) وإلا العملة الأساسية للمساحة
  return (select w.base_currency from public.workspaces w where w.id = v_ws);
end $function$
;

CREATE OR REPLACE FUNCTION public.missing_fx_rates()
 RETURNS TABLE(currency text, leads_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with mine as (
    select coalesce(c.currency, w.base_currency) as cur
    from public.leads l
    join public.workspaces w on w.id = l.workspace_id
    left join public.country_currencies c on lower(c.country) = lower(btrim(coalesce(l.region,'')))
    where l.workspace_id = public.my_workspace()
  )
  select m.cur, count(*)
  from mine m
  where m.cur is not null
    and m.cur <> (select base_currency from public.workspaces where id = public.my_workspace())
    and not exists (
      select 1 from public.fx_rates r
      where r.workspace_id = public.my_workspace() and r.currency = m.cur)
  group by m.cur
  order by count(*) desc;
$function$
;

CREATE OR REPLACE FUNCTION public.set_fx_rate(p_currency text, p_to_base numeric, p_date date DEFAULT CURRENT_DATE)
 RETURNS fx_rates
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.fx_rates; v_ws uuid;
begin
  if public.my_role() <> 'admin' and not public.is_ws_admin() then
    raise exception 'الأدمن بس يقدر يحدّد أسعار الصرف';
  end if;
  if coalesce(btrim(p_currency),'') = '' then raise exception 'اكتب كود العملة'; end if;
  if p_to_base is null or p_to_base <= 0 then raise exception 'سعر الصرف لازم يكون أكبر من صفر'; end if;
  v_ws := public.my_workspace();
  if v_ws is null then raise exception 'المستخدم مش مربوط بمساحة عمل'; end if;
  insert into public.fx_rates (workspace_id, currency, to_base, effective_date, set_by)
  values (v_ws, upper(btrim(p_currency)), p_to_base, p_date, public.acting_uid())
  on conflict (workspace_id, currency, effective_date)
    do update set to_base = excluded.to_base, set_by = excluded.set_by
  returning * into r;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_workspace_from_deal()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.workspace_id is null then
    select d.workspace_id into new.workspace_id from public.deals d where d.id = new.deal_id;
    if new.workspace_id is null then
      new.workspace_id := coalesce(public.my_workspace(), (select id from public.workspaces where is_primary));
    end if;
  end if;
  return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.set_workspace_from_lead()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.workspace_id is null then
    select l.workspace_id into new.workspace_id from public.leads l where l.id = new.lead_id;
    if new.workspace_id is null then
      new.workspace_id := coalesce(public.my_workspace(), (select id from public.workspaces where is_primary));
    end if;
  end if;
  return new;
end $function$
;

revoke all on function public.set_fx_rate(text, numeric, date) from public, anon;
grant execute on function public.set_fx_rate(text, numeric, date) to authenticated;
revoke all on function public.create_deal(uuid, uuid, numeric, date, text, text, numeric) from public, anon;
grant execute on function public.create_deal(uuid, uuid, numeric, date, text, text, numeric) to authenticated;
revoke all on function public.missing_fx_rates() from public, anon;
grant execute on function public.missing_fx_rates() to authenticated;
revoke all on function public.lead_currency(uuid) from public, anon;
grant execute on function public.lead_currency(uuid) to authenticated;
