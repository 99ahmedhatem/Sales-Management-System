-- 120 — فلترة البيانات المرجعية + الاستيراد جوه الدوال نفسها
--
-- ⚠⚠ ليه الملف ده موجود أصلاً: الـ RLS مابيشتغلش جوه الدوال الـ SECURITY DEFINER،
--    لأن مالكها postgres وعنده BYPASSRLS. يعني بوابات 118 و119 بتحمي القراءة
--    المباشرة بس. أي دالة SECURITY DEFINER بترجّع داتا من غير فلترة مساحة = تسريب.
--
-- التغييرات هنا:
--  • list_packages / list_quote_services / list_quotes / count_quotes / get_quote
--    → بترجّع بتاع مساحة النداء بس (حتى للأدمن الأساسي، عشان أسعار «انطلاق»
--      ما تتخلطش بأسعار مساحة تانية في نفس القايمة).
--  • set_quote_status / upsert_quote_service / upsert_whatsapp_template
--    → الكتابة متمنوعة برّه المساحة، والـ upsert بقى على (workspace_id, code).
--  • is_ws_admin() → علامة «أدمن على مساحته هو»، بديل آمن لدور 'admin' الكامل.
--  • import_leads → بيستورد في مساحة اللي بينادي بس، والمطابقة كلها متفلترة،
--    + قاعدة التسليم + قفل أمان.
--
-- ⚠ ليه مابنديش لأدمن المساحة دور 'admin': الدور ده بيتشيّك في 121 دالة، منها
--   21 دالة بتقرا/تكتب في كل العملاء من غير فلترة مساحة (get_leads_counts،
--   import_leads، domain_age_enqueue، competitor_review_list ... إلخ).
--   is_workspace_admin هو «امنع بالافتراضي»: أي دالة جديدة بتشيّك my_role()='admin'
--   هترفضه من نفسها، فالقايمة مابتبقاش بايتة زي ما حصل في 117.

-- ===== الجداول/الأعمدة اللي الدوال اللي تحت بتعتمد عليها =====

-- علامة «أدمن على مساحته هو» (بديل آمن لدور 'admin' الكامل)
alter table public.users add column if not exists is_workspace_admin boolean not null default false;

-- سجل التسليم: كل عميل كان عندنا ورفعه صاحب مساحة تانية.
-- مفيش حذف ولا أرشفة — العميل بينتقل، والسجل بيفضل للأدمن الأساسي.
create table if not exists public.lead_handovers (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  from_workspace uuid not null references public.workspaces(id),
  to_workspace uuid not null references public.workspaces(id),
  decision text not null check (decision in ('moved','kept')),
  reason text,
  matched_on text,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists lead_handovers_to_idx on public.lead_handovers (to_workspace, created_at desc);
create index if not exists lead_handovers_lead_idx on public.lead_handovers (lead_id);

alter table public.lead_handovers enable row level security;
drop policy if exists lead_handovers_super_only on public.lead_handovers;
create policy lead_handovers_super_only on public.lead_handovers
  for select to public using ((select public.is_super_admin()));
revoke all on public.lead_handovers from public, anon, authenticated;
grant select on public.lead_handovers to authenticated;

-- ===== الدوال =====

CREATE OR REPLACE FUNCTION public.count_quotes(p_q text DEFAULT NULL::text, p_status text DEFAULT NULL::text)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select count(*) from public.quotes q
  where q.workspace_id = public.my_workspace()
    and q.status <> 'archived'
    and (p_status is null or p_status = '' or q.status = p_status)
    and (p_q is null or btrim(p_q) = '' or
         q.client_name ilike '%'||btrim(p_q)||'%' or
         q.quote_code  ilike '%'||btrim(p_q)||'%' or
         q.headline    ilike '%'||btrim(p_q)||'%');
$function$
;

CREATE OR REPLACE FUNCTION public.get_quote(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select to_jsonb(q) || jsonb_build_object('owner_name', u.full_name)
  from public.quotes q left join public.users u on u.id = q.created_by
  where q.id = p_id
    and (q.workspace_id = public.my_workspace() or public.is_super_admin());
$function$
;

CREATE OR REPLACE FUNCTION public.import_leads(p_rows jsonb, p_is_salla boolean DEFAULT false, p_data_quality text DEFAULT 'normal'::text, p_types text[] DEFAULT NULL::text[])
 RETURNS TABLE(received integer, inserted integer, skipped integer, social_filled integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare n_in integer; n_ins integer; n_upd integer := 0; n_soc integer := 0;
        v_ws uuid; v_me uuid; n_match integer; n_moved integer := 0;
begin
  if public.my_role() <> 'admin' and not public.is_ws_admin() then
    raise exception 'Only admin can import leads';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'p_rows must be a JSON array'; end if;
  if p_data_quality not in ('high','medium','normal') then raise exception 'Invalid data quality'; end if;
  v_ws := public.my_workspace();
  v_me := public.acting_uid();
  if v_ws is null then raise exception 'المستخدم مش مربوط بمساحة عمل'; end if;
  n_in := jsonb_array_length(p_rows);

  create temp table _src on commit drop as
    select nullif(btrim(x->>'name'),'') as name, nullif(btrim(x->>'phone'),'') as phone,
           nullif(x->>'company','') as company, nullif(x->>'region','') as region,
           nullif(x->>'source','') as source, nullif(x->>'notes','') as notes,
           coalesce(nullif(x->>'quantity','')::int, 0) as quantity,
           nullif(x->>'website','') as website, nullif(x->>'website_key','') as website_key,
           nullif(x->>'customer_number','')::bigint as customer_number,
           public.social_clean(
             case when jsonb_typeof(x->'social') = 'object' then x->'social' else '{}'::jsonb end
           ) as social
    from jsonb_array_elements(p_rows) x;
  update _src set phone = null where public.phone_key(phone) is null;
  update _src set website_key = coalesce(website_key, public.site_key(coalesce(public.site_home(coalesce(public.repair_dash_url(website), website)), website))) where true;

  create temp table _match on commit drop as
    select distinct on (l.id) l.id as lead_id, l.workspace_id as from_ws,
      case when s.phone is not null and l.phone_key = public.phone_key(s.phone) then 'phone'
           when s.website_key is not null and l.website_key = s.website_key then 'website'
           else 'social' end as matched_on,
      (exists (select 1 from public.meetings mm where mm.lead_id = l.id)
       or exists (select 1 from public.meeting_requests mr where mr.lead_id = l.id)
       or exists (select 1 from public.deals dd where dd.lead_id = l.id)
       or exists (select 1 from public.contracts cc where cc.lead_id = l.id)
       or exists (select 1 from public.lead_contacts lc where lc.lead_id = l.id)
       or l.last_contact_at is not null or l.last_contact_by is not null
       or coalesce(l.status,'New') <> 'New') as has_work
    from _src s
    join public.leads l
      on (s.phone is not null and l.phone_key = public.phone_key(s.phone))
      or (s.website_key is not null and l.website_key = s.website_key)
      or (s.social <> '{}'::jsonb and l.social_key is not null
          and l.social_key = public.social_primary(s.social))
    where l.workspace_id <> v_ws
    order by l.id;

  select count(*) into n_match from _match;

  if n_match > 200 and n_match > (n_in * 4 / 10) then
    raise exception 'الاستيراد اتوقف: % صف طابقوا عملاء في مساحة تانية من أصل % — راجع عمود الموقع/الرقم قبل ما تكمل', n_match, n_in;
  end if;

  if n_match > 0 then
    insert into public.lead_handovers (lead_id, from_workspace, to_workspace, decision, reason, matched_on, created_by)
    select m.lead_id, m.from_ws, v_ws,
           case when m.has_work then 'kept' else 'moved' end,
           case when m.has_work then 'فيه شغل حقيقي (اجتماع/صفقة/عقد/تواصل) — فضل مكانه' else 'اتسلّم بالكامل' end,
           m.matched_on, v_me
    from _match m;

    update public.leads l
       set workspace_id = v_ws, assigned_to = v_me, was_distributed = true, updated_at = now()
      from _match m
     where l.id = m.lead_id and not m.has_work;
    get diagnostics n_moved = row_count;
  end if;

  with cand as (
    select distinct on (public.phone_key(s.phone)) l.id as lead_id, s.phone
    from _src s join public.leads l on l.website_key = s.website_key and l.workspace_id = v_ws
    where s.phone is not null and (l.phone is null or btrim(l.phone) = '' or l.phone_key is null)
      and not exists (select 1 from public.leads o where o.phone_key = public.phone_key(s.phone))
    order by public.phone_key(s.phone), l.id
  )
  update public.leads l set phone = c.phone, phone_source = 'manual' from cand c where l.id = c.lead_id and true;
  get diagnostics n_upd = row_count;

  with ins as (
    insert into public.leads (name, phone, phone_source, company, region, source, notes, quantity,
                              website, website_key, customer_number, is_salla_store, data_quality, lead_types,
                              social, workspace_id)
    select s.name, s.phone, 'manual', s.company, s.region, s.source, s.notes, s.quantity,
           s.website, s.website_key,
           coalesce(s.customer_number, nextval(pg_get_serial_sequence('public.leads','customer_number'))), p_is_salla, p_data_quality,
           case when coalesce(cardinality(p_types),0) > 0 then p_types when p_is_salla then array['salla'] else array['custom'] end,
           s.social, v_ws
    from _src s
    where s.phone is not null or s.social <> '{}'::jsonb
    on conflict do nothing
    returning 1
  )
  select count(*) into n_ins from ins;

  with pairs as (
    select l.id as lead_id, l.social as cur, e.key as k, e.value as v
    from _src s
    join public.leads l
      on l.workspace_id = v_ws
     and ((s.phone is not null and l.phone_key = public.phone_key(s.phone))
       or (l.social_key is not null and l.social_key = public.social_primary(s.social)))
    cross join lateral jsonb_each_text(s.social) e
    where s.social <> '{}'::jsonb
  ), cand as (
    select lead_id, cur, (jsonb_object_agg(k, v) || cur) as merged
    from pairs group by lead_id, cur
  )
  update public.leads l
  set social = c.merged, updated_at = now()
  from cand c
  where l.id = c.lead_id and c.merged <> c.cur
    and not exists (select 1 from public.leads o
                    where o.social_key = public.social_primary(c.merged) and o.id <> l.id);
  get diagnostics n_soc = row_count;

  return query select n_in, n_ins + n_upd + n_moved, n_in - n_ins - n_upd - n_moved, n_soc;
end $function$
;

CREATE OR REPLACE FUNCTION public.is_ws_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce((select u.is_workspace_admin or u.is_super_admin
                   from public.users u where u.id = public.acting_uid()), false);
$function$
;

CREATE OR REPLACE FUNCTION public.list_packages()
 RETURNS TABLE(id uuid, name text, description text, features text[], duration_months integer, price_sar numeric, min_price_sar numeric, is_active boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_min boolean; v_ws uuid;
begin
  if not public.has_permission('packages.view', public.acting_uid()) then raise exception 'not allowed'; end if;
  v_min := public.has_permission('packages.view_min_price', public.acting_uid());
  v_ws  := public.my_workspace();
  return query
    select p.id, p.name, p.description, p.features, p.duration_months, p.price_sar,
           case when v_min then p.min_price_sar else null end, p.is_active
    from public.packages p
    where p.workspace_id = v_ws
      and ((p.is_active and public.can_use_package(p.id)) or public.my_role() = 'admin')
    order by p.name, p.duration_months;
end $function$
;

CREATE OR REPLACE FUNCTION public.list_quote_services(p_all boolean DEFAULT false)
 RETURNS SETOF quote_services
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select * from public.quote_services
  where workspace_id = public.my_workspace()
    and (is_active or (p_all and public.my_role() = 'admin'))
  order by sort, title_ar;
$function$
;

CREATE OR REPLACE FUNCTION public.list_quotes(p_q text DEFAULT NULL::text, p_status text DEFAULT NULL::text, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS TABLE(id uuid, quote_code text, client_name text, client_phone text, client_website text, headline text, duration_label text, currency text, total_amount numeric, status text, created_at timestamp with time zone, created_by uuid, owner_name text, lead_id uuid, services text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select q.id, q.quote_code, q.client_name, q.client_phone, q.client_website,
         q.headline, q.duration_label, q.currency, q.total_amount,
         q.status, q.created_at, q.created_by, u.full_name, q.lead_id, q.services
  from public.quotes q
  left join public.users u on u.id = q.created_by
  where q.workspace_id = public.my_workspace()
    and q.status <> 'archived'
    and (p_status is null or p_status = '' or q.status = p_status)
    and (p_q is null or btrim(p_q) = '' or
         q.client_name ilike '%'||btrim(p_q)||'%' or
         q.quote_code  ilike '%'||btrim(p_q)||'%' or
         q.headline    ilike '%'||btrim(p_q)||'%')
  order by q.created_at desc, q.id desc
  limit greatest(1, least(coalesce(p_limit,50), 200)) offset greatest(0, coalesce(p_offset,0));
$function$
;

CREATE OR REPLACE FUNCTION public.set_quote_status(p_id uuid, p_status text)
 RETURNS quotes
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.quotes; v_owner uuid; v_ws uuid;
begin
  if p_status not in ('draft','sent','accepted','rejected','archived') then
    raise exception 'حالة غير معروفة';
  end if;
  select created_by, workspace_id into v_owner, v_ws from public.quotes where id = p_id;
  if not found then raise exception 'العرض مش موجود'; end if;
  if v_ws is distinct from public.my_workspace() and not public.is_super_admin() then
    raise exception 'العرض ده مش في مساحتك';
  end if;
  if v_owner is distinct from public.acting_uid() and public.my_role() not in ('admin','manager') then
    raise exception 'العرض ده مش بتاعك';
  end if;
  update public.quotes set status = p_status where id = p_id returning * into r;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION public.upsert_quote_service(p_code text, p_title_ar text, p_latin text DEFAULT NULL::text, p_tagline_ar text DEFAULT NULL::text, p_blocks jsonb DEFAULT '[]'::jsonb, p_deliverable_ar text DEFAULT NULL::text, p_sort integer DEFAULT 100, p_is_active boolean DEFAULT true)
 RETURNS quote_services
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r public.quote_services; v_ws uuid;
begin
  if public.my_role() <> 'admin' then raise exception 'الأدمن بس يقدر يعدّل الخدمات'; end if;
  if coalesce(btrim(p_code),'') = '' then raise exception 'كود الخدمة مطلوب'; end if;
  if coalesce(btrim(p_title_ar),'') = '' then raise exception 'اسم الخدمة مطلوب'; end if;
  if jsonb_typeof(p_blocks) <> 'array' then raise exception 'blocks لازم تكون مصفوفة'; end if;
  v_ws := public.my_workspace();
  if v_ws is null then raise exception 'المستخدم مش مربوط بمساحة عمل'; end if;
  insert into public.quote_services as q
    (workspace_id, code, title_ar, latin, tagline_ar, blocks, deliverable_ar, sort, is_active)
  values (v_ws, btrim(p_code), btrim(p_title_ar), nullif(btrim(p_latin),''),
          nullif(btrim(p_tagline_ar),''), p_blocks, nullif(btrim(p_deliverable_ar),''),
          p_sort, p_is_active)
  on conflict (workspace_id, code) do update set
    title_ar = excluded.title_ar, latin = excluded.latin, tagline_ar = excluded.tagline_ar,
    blocks = excluded.blocks, deliverable_ar = excluded.deliverable_ar,
    sort = excluded.sort, is_active = excluded.is_active
  returning * into r;
  return r;
end $function$
;

CREATE OR REPLACE FUNCTION public.upsert_whatsapp_template(p_id uuid, p_stage text, p_title text, p_body text, p_active boolean DEFAULT true, p_sort integer DEFAULT 0)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare rid uuid; v_ws uuid;
begin
  if public.my_role() <> 'admin' then raise exception 'Only admin can edit templates'; end if;
  v_ws := public.my_workspace();
  if p_id is null then
    insert into public.whatsapp_templates (workspace_id, stage, title, body, is_active, sort_order)
    values (v_ws, p_stage, p_title, p_body, p_active, p_sort) returning id into rid;
  else
    update public.whatsapp_templates
       set stage = p_stage, title = p_title, body = p_body,
           is_active = p_active, sort_order = p_sort, updated_at = now()
     where id = p_id
       and (workspace_id = v_ws or public.is_super_admin())
     returning id into rid;
    if rid is null then raise exception 'Template not found'; end if;
  end if;
  return rid;
end $function$
;
