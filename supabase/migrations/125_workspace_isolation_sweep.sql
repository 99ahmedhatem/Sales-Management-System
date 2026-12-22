-- 125 — «أدمن المساحة ما يشوفش حاجة من مساحة تانية» — الجرد الكامل
--
-- أحمد بعت صورة لشاشة «نشاط النهاردة» وفيها فريق «انطلاق» كله بالأسماء،
-- وقال: «علي مينفعش يشوف أي حاجة في السستم التاني غير لما أنا أقول».
--
-- ⚠ الصورة كانت متاخدة وهو داخل بـ «اشتغل كـ علي» (admin_impersonation)،
--   يعني كانت **شاشة علي الحقيقية**. دي أدق طريقة للفحص وهي موجودة في
--   السستم أصلاً — استخدمها بدل ما تخمّن.
--
-- الطريقة: بدل ما نصلّح دالة ورا دالة، اتعمل **جرد** لكل دالة SECURITY DEFINER
-- بتلمس users/leads/deals/payments/meetings/contracts/contact_attempts/
-- lead_contacts/activity_logs/audit_log/notifications، بتشيّك my_role()،
-- ومفيش كلمة workspace في جسمها → **51 دالة**.
-- وبعدين اتنادوا **كلهم** بحساب علي فعلياً في بلوك بيرجع نفسه، واتقارنوا
-- بنتيجة أحمد. ده اللي كشف الحقيقة:
--
--   • أغلبهم بيرفضه أصلاً (دوره manager) أو بيرجّع بتاعه هو بس:
--     visible_user_ids=1 · get_users_presence=«aly» · get_team_performance=«aly» ·
--     get_target_progress_v2=«aly» · search_my_leads=1 · my_follow_ups=[] ·
--     get_meeting_requests_manage=[]
--   • واللي كانوا بيسرّبوا فعلاً:
--     daily_activity · contact_stats · contact_funnel · get_team_lead_stats ·
--     discovery_tags · sql_check_progress · domain_age_enqueue · social_read_tick
--
-- ⚠⚠ daily_activity كانت بترجّع **كل** المستخدمين النشطين لأي حد دوره
--    admin **أو manager**. وأدمن المساحة دوره manager — فعلي كان شايف فريق
--    «انطلاق» بالأسماء، وعدد محاولات كل واحد، وعدد العملاء المسنودة له.
--    ده مش تسريب أرقام، ده كشف بالموظفين نفسهم.
--
-- ⚠ discovery_tags كانت بترجّع خريطة الداتا كلها بأعدادها:
--    «سوشيال عُمان - دفعة 2 (5,615)» · «براندات المؤثرين - الكويت (349)» …
--
-- ⚠ domain_age_enqueue و social_read_tick دول ماكينة تشغيل «انطلاق» و**بيكتبوا**
--   على عملائها. علي كان يقدر يشغّلهم. اتمنعوا من المتصفح خالص (الكرون بيشتغل
--   بـ service_role ومابيتأثرش). الـ revoke من public مش من authenticated —
--   المنحة الافتراضية بتروح لـ PUBLIC (درس 083/084).
--
-- التحقق بعد التطبيق (بحساب علي): نشاط النهاردة = «aly mohamed» بس ·
-- discovery_tags = 0 · عدّاد فحص المواقع = 0 · إحصائيات المواقع = عميله هو بس.
-- وبحساب أحمد (بعد إيقاف «اشتغل كـ» مؤقتاً جوه بلوك بيرجع نفسه):
-- 7 تاجات · 27,667 موقع · 7 مستخدمين — كله زي ما كان.

CREATE OR REPLACE FUNCTION public.contact_funnel(p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.acting_uid(); r text := public.my_role();
        ws uuid := public.my_workspace(); su boolean := public.is_super_admin();
        f timestamptz := coalesce(p_from, date_trunc('month', now()));
        t timestamptz := coalesce(p_to, now());
begin
  return (
    select coalesce(jsonb_agg(x order by x.sent desc), '[]'::jsonb) from (
      select a.user_id, u.full_name, u.role,
             count(*) sent,
             count(*) filter (where a.replied) replied,
             count(*) filter (where a.interested is true) interested,
             count(*) filter (where a.interested is false) not_interested,
             round(100.0 * count(*) filter (where a.replied) / nullif(count(*),0), 1) reply_rate,
             round(100.0 * count(*) filter (where a.interested is true) / nullif(count(*) filter (where a.replied),0), 1) interest_rate_of_replies,
             round(avg(extract(epoch from (a.replied_at - a.sent_at))/3600.0) filter (where a.replied_at is not null), 1) avg_hours_to_reply
        from public.contact_attempts a join public.users u on u.id = a.user_id
       where a.sent_at >= f and a.sent_at <= t
         and (su or u.workspace_id = ws)
         and (r = 'admin' or public.is_ws_admin() or a.user_id = me
              or (r = 'manager' and a.user_id in (select id from public.users where manager_id = me)))
       group by a.user_id, u.full_name, u.role
    ) x
  );
end $function$
;

CREATE OR REPLACE FUNCTION public.contact_stats(p_from timestamp with time zone DEFAULT NULL::timestamp with time zone, p_to timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS TABLE(user_id uuid, full_name text, role text, today bigint, in_period bigint, total bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with b as (
    select coalesce(p_from, date_trunc('month', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo') as f,
           coalesce(p_to, now() + interval '1 second') as t,
           date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo' as d
  )
  select u.id, u.full_name, u.role,
         count(c.lead_id) filter (where c.contacted_at >= b.d),
         count(c.lead_id) filter (where c.contacted_at >= b.f and c.contacted_at < b.t),
         count(c.lead_id)
  from public.users u
  cross join b
  left join public.lead_contacts c on c.user_id = u.id
  where u.status = 'active'
    and (public.is_super_admin() or u.workspace_id = public.my_workspace())
    and (public.my_role() = 'admin' or public.is_ws_admin() or u.id = public.acting_uid()
         or (public.my_role() = 'manager' and u.manager_id = public.acting_uid()))
  group by u.id, u.full_name, u.role
  order by 5 desc, u.full_name
$function$
;

CREATE OR REPLACE FUNCTION public.daily_activity(p_date date DEFAULT NULL::date)
 RETURNS TABLE(user_id uuid, full_name text, role text, attempts integer, calls integer, whatsapp integer, leads_touched integer, replies integer, interested integer, assigned_total integer)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with d as (select coalesce(p_date, (now() at time zone 'Africa/Cairo')::date) as day)
  select u.id, u.full_name, u.role,
    coalesce(a.attempts, 0)::int,
    coalesce(a.calls, 0)::int,
    coalesce(a.wa, 0)::int,
    coalesce(a.leads_touched, 0)::int,
    coalesce(a.replies, 0)::int,
    coalesce(a.interested, 0)::int,
    (select count(*) from public.leads l where l.assigned_to = u.id)::int
  from public.users u
  cross join d
  left join lateral (
    select count(*) attempts,
           count(*) filter (where c.channel = 'call') calls,
           count(*) filter (where c.channel = 'whatsapp') wa,
           count(distinct c.lead_id) leads_touched,
           count(*) filter (where c.replied) replies,
           count(*) filter (where c.interested) interested
    from public.contact_attempts c
    where c.user_id = u.id
      and (c.created_at at time zone 'Africa/Cairo')::date = d.day
  ) a on true
  where u.status = 'active'
    and (public.is_super_admin() or u.workspace_id = public.my_workspace())
    and (public.my_role() in ('admin','manager') or public.is_ws_admin() or u.id = public.acting_uid())
  order by coalesce(a.attempts,0) desc, u.full_name;
$function$
;

CREATE OR REPLACE FUNCTION public.discovery_tags()
 RETURNS TABLE(tag text, results integer, leads integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with r as (
    select x.tag, count(*)::int n from public.discovery_results x
     where x.tag is not null group by x.tag),
  l as (
    select y.tag, count(*)::int n from public.leads y
     where y.tag is not null
       and (public.is_super_admin() or y.workspace_id = public.my_workspace())
     group by y.tag)
  select coalesce(r.tag, l.tag), coalesce(r.n, 0), coalesce(l.n, 0)
  from r full join l on l.tag = r.tag
  -- ⚠ discovery_results مالهاش مساحة (محرك الاكتشاف بتاع «انطلاق» وحده)،
  --   فالأدمن الأساسي بس هو اللي بيشوف الجدول ده أصلاً.
  where public.is_super_admin()
  order by 1
$function$
;

CREATE OR REPLACE FUNCTION public.get_team_lead_stats(p_user_ids uuid[])
 RETURNS TABLE(user_id uuid, total bigint, contacted bigint, converted bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if p_user_ids is null or cardinality(p_user_ids) = 0 then return; end if;

  -- مستخدم من مساحة تانية: مرفوض قبل أي حساب
  if not public.is_super_admin() and exists (
    select 1 from public.users u
    where u.id = any(p_user_ids) and u.workspace_id is distinct from public.my_workspace()
  ) then
    raise exception 'You can only count clients for yourself or your team';
  end if;

  if public.my_role() is distinct from 'admin' and not public.is_ws_admin() and exists (
    select 1 from unnest(p_user_ids) as requested(id)
    where requested.id <> public.acting_uid()
      and not exists (select 1 from public.users u where u.id = requested.id and u.manager_id = public.acting_uid())
  ) then
    raise exception 'You can only count clients for yourself or your team';
  end if;

  return query
    select l.assigned_to, count(*),
           count(*) filter (where l.status not in ('New', 'Assigned')),
           count(*) filter (where l.status in ('Subscribed', 'Converted'))
    from public.leads l
    where l.assigned_to = any(p_user_ids)
      and (public.is_super_admin() or l.workspace_id = public.my_workspace())
    group by l.assigned_to;
end $function$
;

CREATE OR REPLACE FUNCTION public.sql_check_progress()
 RETURNS TABLE(total_with_site bigint, checked bigint, remaining bigint, in_flight bigint, working bigint, not_working bigint, last_check timestamp with time zone, finished boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with s as (
    select count(*) filter (where website is not null and btrim(website)<>'') as total,
           count(*) filter (where website_checked_at is not null) as chk,
           count(*) filter (where website is not null and btrim(website)<>'' and website_checked_at is null
                              and website_status_source is distinct from 'manual') as rem,
           count(*) filter (where website_checked_at is not null and website_status='working') as w,
           count(*) filter (where website_checked_at is not null and website_status='not_working') as nw,
           max(website_checked_at) as lc
    from public.leads
    where public.is_super_admin() or public.acting_uid() is null),
  q as (select count(*) as n from public.website_check_queue)
  select s.total, s.chk, s.rem, q.n, s.w, s.nw, s.lc, (s.rem = 0 and q.n = 0) from s, q;
$function$
;

revoke all on function public.domain_age_enqueue(integer) from public, anon, authenticated;
revoke all on function public.social_read_tick(integer) from public, anon, authenticated;
