-- 123 — بوابة العميل نفسها + الإحصائيات المجمّعة
--
-- ⚠⚠ أخطر حاجة في الملف ده: `can_view_lead` و `can_edit_lead` كانوا بيرجّعوا
--    true لأي حد دوره 'admin' **من غير أي فلترة مساحة**. ودول مش دالتين عاديين —
--    دول البوابة اللي بيعدّي منها: كارت العميل (`get_lead_card`)، تعديل بياناته
--    (`update_lead_details`)، التعليقات (`add_lead_comment`)، حسابات السوشيال
--    (`set_lead_social` · `leads_social`)، تتبّع التواصل كله (`log_contact` ·
--    `set_contact_replied` · `set_contact_interested` · `set_follow_up`)،
--    تقرير العميل (`claim_lead_report`)، و `bulk_set_lead_types`.
--    يعني أدمن مساحة تانية كان هيوصل لكل دي في ضربة واحدة.
--
--    وفي نفس الوقت كانوا بيظلموا أدمن المساحة: دوره `manager` فماكانش بيقدر
--    يعدّل غير العملاء المسنودين ليه شخصياً، وهو المفروض أدمن على مساحته كلها.
--
-- ⚠ `get_website_check_stats` كان بيرجّع أرقام **كل** عملاء السستم لأي مدير،
--   فأدمن مساحة تانية كان بيقرا حجم قاعدة «انطلاق» كلها:
--   working=7,950 · unchecked=20,999 · no_website=10,819.
--   مش أسماء، بس بيقوله إنت عندك كام. **دي اتمسكت بالاختبار مش بالقراءة** —
--   الكود شكله سليم تماماً، والمدير مسموح له أصلاً يشوفها جوه الشركة.
--   الدرس: بعد أي بوابة جديدة، شغّل كل دالة بحساب من المساحة التانية واقرا
--   الرقم اللي رجع. «الدالة محميّة بالدور» مش دليل إن الداتا متفلترة.
--
-- `get_auto_distribution`: عدّاد «المستنيين» كان بيعدّ كل غير الموزّعين في السستم.
--
-- القاعدة في الأربعة: الأدمن الأساسي يشوف كل حاجة · الأدمن/أدمن المساحة
-- جوه مساحته بس · الباقي زي ما كان بالظبط.
--
-- التحقق بعد التطبيق (لازم تطلع نفس الأرقام اللي قبله):
--   أحمد 38,486 · elsheikh 135 · Hanny 399 · Mohmd 200 · Jass 100 · ندى 99 · علي 1
--   و `count(*) from leads where can_view_lead(id)` لازم يساوي `count(*) from leads`
--   لكل واحد فيهم — لو اختلفوا يبقى في تسريب أو في حجب غلط.

CREATE OR REPLACE FUNCTION public.can_edit_lead(p_lead_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.acting_uid(); r text := public.my_role(); l public.leads; v_ws uuid;
begin
  if me is null or r is null then return false; end if;
  select * into l from public.leads where id = p_lead_id;
  if not found then return false; end if;

  if public.is_super_admin() then return true; end if;
  v_ws := public.my_workspace();
  if l.workspace_id is distinct from v_ws then return false; end if;
  if r = 'admin' or public.is_ws_admin() then return true; end if;

  if r in ('telesales', 'sales_telesales') then return coalesce(l.assigned_to = me, false); end if;
  if r = 'manager' then
    return coalesce(l.assigned_to = me, false)
        or coalesce(l.assigned_to in (select u.id from public.users u where u.manager_id = me), false);
  end if;
  return false;
end $function$
;

CREATE OR REPLACE FUNCTION public.can_view_lead(p_lead_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare me uuid := public.acting_uid(); r text := public.my_role(); l public.leads; v_ws uuid;
begin
  if me is null or r is null then return false; end if;
  select * into l from public.leads where id = p_lead_id;
  if not found then return false; end if;

  if public.is_super_admin() then return true; end if;
  v_ws := public.my_workspace();
  -- أي حد برّه مساحة العميل: لأ، مهما كان دوره
  if l.workspace_id is distinct from v_ws then return false; end if;
  if r = 'admin' or public.is_ws_admin() then return true; end if;

  if r = 'telesales' then return coalesce(l.assigned_to = me, false); end if;
  if r = 'sales_telesales' then
    return coalesce(l.assigned_to = me, false)
        or exists (select 1 from public.meetings m where m.lead_id = l.id and m.assigned_sales_id = me)
        or exists (select 1 from public.deals d where d.lead_id = l.id and d.sales_user_id = me);
  end if;
  if r = 'sales' then
    return exists (select 1 from public.meetings m where m.lead_id = l.id and m.assigned_sales_id = me)
        or exists (select 1 from public.deals d where d.lead_id = l.id and d.sales_user_id = me);
  end if;
  if r = 'manager' then
    return coalesce(l.assigned_to = me, false)
        or coalesce(l.assigned_to in (select u.id from public.users u where u.manager_id = me), false)
        or exists (select 1 from public.meetings m where m.lead_id = l.id
                   and m.assigned_sales_id in (select u.id from public.users u where u.manager_id = me));
  end if;
  return false;
end $function$
;

CREATE OR REPLACE FUNCTION public.get_auto_distribution()
 RETURNS TABLE(enabled boolean, user_ids uuid[], max_open integer, waiting bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select value from public.app_settings where key = 'auto_distribute_enabled'), 'false') = 'true',
         coalesce((select string_to_array(nullif(value, ''), ',')::uuid[] from public.app_settings where key = 'auto_distribute_users'), '{}'::uuid[]),
         (select nullif(value, '')::int from public.app_settings where key = 'auto_distribute_max_open'),
         (select count(*) from public.leads
           where assigned_to is null and workspace_id = (select public.my_workspace()))
  where public.my_role() = 'admin' or public.is_ws_admin()
$function$
;

CREATE OR REPLACE FUNCTION public.get_website_check_stats()
 RETURNS TABLE(bucket text, total bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select x.bucket, x.total from (
    select 'working' as bucket, count(*) as total from public.leads
      where website_status = 'working' and workspace_id = (select public.my_workspace())
    union all select 'not_working', count(*) from public.leads
      where website_status = 'not_working' and workspace_id = (select public.my_workspace())
    union all select 'unchecked', count(*) from public.leads
      where website is not null and btrim(website) <> '' and website_checked_at is null
        and workspace_id = (select public.my_workspace())
    union all select 'no_website', count(*) from public.leads
      where (website is null or btrim(website) = '') and workspace_id = (select public.my_workspace())
    union all select 'cat:' || website_check_category, count(*) from public.leads
      where website_check_category is not null and workspace_id = (select public.my_workspace())
      group by website_check_category
  ) x
  where public.my_role() in ('admin','manager') or public.is_ws_admin()
$function$
;

-- ⚠ أدوات اختبار اتعملت وقت فحص العزل (بتزوّر request.jwt.claim.sub عشان تقلّد
--   أي مستخدم). اتسابت بالصلاحية الافتراضية اللي بتروح لـ PUBLIC، يعني أي حساب
--   كان يقدر يناديها ويقرا بهوية حد تاني. اتشالت.
--   القاعدة: أي دالة اختبار تتشال في نفس الجلسة اللي اتعملت فيها.
drop function if exists public._probe(text);
drop function if exists public._probe(uuid, text);
drop function if exists public._probe2(uuid, text);
