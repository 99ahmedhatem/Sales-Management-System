-- 103_import_leads_social.sql
-- الشيت بقى يقدر يجيب حسابات السوشيال مع كل صف.
--
-- ⚠ وفيه حفرة لازم تتسد مع ده: `import_leads` بيتخطى أي صف رقمه موجود أصلاً
-- (منع التكرار). يعني لو أحمد رفع شيت فيه ٣٠٠ عميل، ١٠٠ منهم موجودين في
-- الـ ٢٥ ألف، الـ ١٠٠ دول كانوا هيترموا **وحسابات السوشيال بتاعتهم معاهم** —
-- والنتيجة «اتخطى ١٠٠» من غير ما حد يعرف إن فيه بيانات ضاعت. فبقى فيه خطوة
-- تالتة: العميل الموجود اللي **مفيش عنده سوشيال خالص** بياخد اللي في الشيت.
-- بيملا الفاضي بس، عمره ما بيستبدل حاجة موجودة.
--
-- الرد بقى فيه عمود رابع `social_filled` عشان الرقم ده ما يبقاش مخفي —
-- وتغيير نوع الرد معناه drop قبل create (ممنوع تغييره بـ create or replace).

drop function if exists public.import_leads(jsonb, boolean, text, text[]);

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
           -- كل رابط بيتطبّع ويتفلتر هنا، فاللي بيتحفظ رابط صالح أو ولا حاجة
           public.social_clean(
             case when jsonb_typeof(x->'social') = 'object' then x->'social' else '{}'::jsonb end
           ) as social
    from jsonb_array_elements(p_rows) x;
  -- الصف بدون رقم هاتف صالح لا يُضاف كعميل جديد
  update _src set phone = null where public.phone_key(phone) is null;
  -- مفتاح الموقع زي ما التريجر بيحسبه
  update _src set website_key = coalesce(website_key, public.site_key(coalesce(public.site_home(coalesce(public.repair_dash_url(website), website)), website))) where true;

  -- 1) عميل موجود بنفس الموقع وملوش رقم: خد الرقم من الشيت (لو الرقم مش مستخدم عند عميل تاني)
  with cand as (
    select distinct on (public.phone_key(s.phone)) l.id as lead_id, s.phone
    from _src s join public.leads l on l.website_key = s.website_key
    where s.phone is not null and (l.phone is null or btrim(l.phone) = '' or l.phone_key is null)
      and not exists (select 1 from public.leads o where o.phone_key = public.phone_key(s.phone))
    order by public.phone_key(s.phone), l.id
  )
  update public.leads l set phone = c.phone, phone_source = 'manual' from cand c where l.id = c.lead_id and true;
  get diagnostics n_upd = row_count;

  -- 2) عملاء جدد (لازم رقم)، والمكرر بيتخطى
  with ins as (
    insert into public.leads (name, phone, phone_source, company, region, source, notes, quantity,
                              website, website_key, customer_number, is_salla_store, data_quality, lead_types,
                              social)
    select s.name, s.phone, 'manual', s.company, s.region, s.source, s.notes, s.quantity,
           s.website, s.website_key,
           coalesce(s.customer_number, nextval(pg_get_serial_sequence('public.leads','customer_number'))), p_is_salla, p_data_quality, case when coalesce(cardinality(p_types),0) > 0 then p_types when p_is_salla then array['salla'] else array['custom'] end,
           s.social
    from _src s where s.phone is not null
    on conflict do nothing
    returning 1
  )
  select count(*) into n_ins from ins;

  -- 3) العميل الموجود اللي مفيش عنده سوشيال: خد اللي في الشيت.
  -- المطابقة بالرقم (phone_key) لأن الشيت ده أصلاً ملوش مواقع.
  -- distinct on عشان لو الشيت فيه نفس الرقم مرتين ناخد صف واحد.
  with cand as (
    select distinct on (l.id) l.id as lead_id, s.social
    from _src s
    join public.leads l on l.phone_key = public.phone_key(s.phone)
    where s.phone is not null
      and s.social <> '{}'::jsonb
      and (l.social is null or l.social = '{}'::jsonb)
    order by l.id
  )
  update public.leads l set social = c.social, updated_at = now()
  from cand c where l.id = c.lead_id;
  get diagnostics n_soc = row_count;

  return query select n_in, n_ins + n_upd, n_in - n_ins - n_upd, n_soc;
end $function$;

-- ⚠ الترتيب: المنحة الافتراضية لـ PUBLIC، فالـ revoke بعد المنح (درس 083/084)
grant execute on function public.import_leads(jsonb, boolean, text, text[]) to authenticated, service_role;
revoke execute on function public.import_leads(jsonb, boolean, text, text[]) from public;
