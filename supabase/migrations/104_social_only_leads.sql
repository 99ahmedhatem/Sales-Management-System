-- 104_social_only_leads.sql
-- عميل هويته الوحيدة حساب سوشيال: لا موقع ولا رقم تليفون.
--
-- السبب: شيت «بائعين سوشيال من غير متجر» (ديسمبر ٢٠٢٦) — ٢٥٠ صف، ٢٢٢ تيك توك
-- و٢٨ إنستقرام، و**١١٦ منهم من غير أي رقم تليفون**. `import_leads` كان بيرفض أي صف
-- من غير رقم لأن الرقم هو مفتاح منع التكرار، فنص الشيت كان هيترمي.
--
-- الحل: الحساب نفسه يبقى مفتاح التكرار لما مفيش رقم.

-- الحساب الأساسي للعميل: أول منصة موجودة بترتيب ثابت.
-- ⚠ plpgsql مش sql: العمود المحسوب مابيقبلش subquery ودالة sql ممكن تتفكّ (نفس درس 102).
create or replace function public.social_primary(p_social jsonb)
returns text language plpgsql immutable parallel safe as $$
declare k text;
begin
  if jsonb_typeof(p_social) <> 'object' then return null; end if;
  foreach k in array array['instagram','tiktok','snapchat','twitter','facebook','linkedin','youtube','whatsapp']
  loop
    if p_social ? k then return p_social ->> k; end if;
  end loop;
  return null;
end $$;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='leads' and column_name='social_key'
  ) then
    alter table public.leads
      add column social_key text
      generated always as (public.social_primary(social)) stored;
  end if;
end $$;

comment on column public.leads.social_key is
  'الحساب الأساسي (أول منصة موجودة بترتيب ثابت) — مفتاح منع التكرار للعميل اللي ملوش رقم. محسوب، ممنوع الكتابة عليه.';

-- حساب واحد = عميل واحد. الصفوف القديمة كلها social = {} فمفتاحها null وماتتأثرش.
create unique index if not exists leads_social_key_uniq
  on public.leads (social_key) where social_key is not null;

-- ─────────────────────────────────────────── الاستيراد
-- الصف بقى يعدّي لو معاه **رقم أو حساب**. والمكرر بيتخطى بـ on conflict زي ما هو،
-- وده بقى بيغطي تكرار الحساب كمان بفضل الفهرس اللي فوق.
create or replace function public.import_leads(
  p_rows jsonb,
  p_is_salla boolean default false,
  p_data_quality text default 'normal',
  p_types text[] default null
)
returns table(received integer, inserted integer, skipped integer, social_filled integer)
language plpgsql security definer set search_path to 'public'
as $function$
declare n_in integer; n_ins integer; n_upd integer := 0; n_soc integer := 0;
begin
  if public.my_role() <> 'admin' then raise exception 'Only admin can import leads'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'p_rows must be a JSON array'; end if;
  if p_data_quality not in ('high','medium','normal') then raise exception 'Invalid data quality'; end if;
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

  -- 1) عميل موجود بنفس الموقع وملوش رقم: خد الرقم من الشيت
  with cand as (
    select distinct on (public.phone_key(s.phone)) l.id as lead_id, s.phone
    from _src s join public.leads l on l.website_key = s.website_key
    where s.phone is not null and (l.phone is null or btrim(l.phone) = '' or l.phone_key is null)
      and not exists (select 1 from public.leads o where o.phone_key = public.phone_key(s.phone))
    order by public.phone_key(s.phone), l.id
  )
  update public.leads l set phone = c.phone, phone_source = 'manual' from cand c where l.id = c.lead_id and true;
  get diagnostics n_upd = row_count;

  -- 2) عملاء جدد: **رقم أو حساب سوشيال**. المكرر (رقم · موقع · حساب) بيتخطى.
  with ins as (
    insert into public.leads (name, phone, phone_source, company, region, source, notes, quantity,
                              website, website_key, customer_number, is_salla_store, data_quality, lead_types,
                              social)
    select s.name, s.phone, 'manual', s.company, s.region, s.source, s.notes, s.quantity,
           s.website, s.website_key,
           coalesce(s.customer_number, nextval(pg_get_serial_sequence('public.leads','customer_number'))), p_is_salla, p_data_quality, case when coalesce(cardinality(p_types),0) > 0 then p_types when p_is_salla then array['salla'] else array['custom'] end,
           s.social
    from _src s
    where s.phone is not null or s.social <> '{}'::jsonb
    on conflict do nothing
    returning 1
  )
  select count(*) into n_ins from ins;

  -- 3) العميل الموجود اللي مفيش عنده سوشيال: خد اللي في الشيت (بيملا الفاضي بس)
  with cand as (
    select distinct on (l.id) l.id as lead_id, s.social
    from _src s
    join public.leads l on l.phone_key = public.phone_key(s.phone)
    where s.phone is not null
      and s.social <> '{}'::jsonb
      and (l.social is null or l.social = '{}'::jsonb)
      -- الحساب ده مش مسجّل على عميل تاني (الفهرس الفريد هيرفضه أصلاً)
      and not exists (
        select 1 from public.leads o
        where o.social_key = public.social_primary(s.social) and o.id <> l.id
      )
    order by l.id
  )
  update public.leads l set social = c.social, updated_at = now()
  from cand c where l.id = c.lead_id;
  get diagnostics n_soc = row_count;

  return query select n_in, n_ins + n_upd, n_in - n_ins - n_upd, n_soc;
end $function$;

grant execute on function public.import_leads(jsonb, boolean, text, text[]) to authenticated, service_role;
revoke execute on function public.import_leads(jsonb, boolean, text, text[]) from public;

grant execute on function public.social_primary(jsonb) to authenticated, service_role;
revoke execute on function public.social_primary(jsonb) from public;

-- ─────────────────────────────────────────── رسالة واضحة بدل خطأ بوستجريس
-- إضافة حساب لعميل ممكن تخلّي مفتاحه يتصادم مع عميل تاني شايل نفس الحساب.
-- من غير المعالجة دي المستخدم بيشوف نص خطأ إنجليزي عن unique index.
create or replace function public.set_lead_social(p_lead_id uuid, p_social jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v jsonb; other text;
begin
  if not public.can_edit_lead(p_lead_id) then
    raise exception 'ما عندك صلاحية تعديل هذا العميل';
  end if;
  v := public.social_clean(p_social);

  select l.client_code into other
  from public.leads l
  where l.social_key = public.social_primary(v) and l.id <> p_lead_id
  limit 1;
  if other is not null then
    raise exception 'الحساب ده مسجّل على عميل تاني (%)', other;
  end if;

  update public.leads set social = v, updated_at = now() where id = p_lead_id;
  if not found then raise exception 'العميل غير موجود'; end if;
  return v;
end $$;

grant execute on function public.set_lead_social(uuid, jsonb) to authenticated, service_role;
revoke execute on function public.set_lead_social(uuid, jsonb) from public;
