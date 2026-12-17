-- 114_quotes.sql — عرض السعر (Quotes)
-- شاشة «عرض السعر» لكل الموظفين: يختار الخدمات، يكتب بنود السعر، ويطلع PDF بالهوية.
-- الخدمات نفسها في جدول يعدّله الأدمن من الشاشة، مش ثابتة في الكود.

-- ───────────────────────── كتالوج الخدمات ─────────────────────────
create table if not exists public.quote_services (
  code         text primary key,
  title_ar     text not null,
  latin        text,                                   -- يظهر جنب العنوان: UI/UX + Development
  tagline_ar   text,                                   -- سطر واحد تحت العنوان
  blocks       jsonb not null default '[]'::jsonb,     -- [{"h":"عنوان فرعي","items":["نقطة","نقطة"]}]
  deliverable_ar text,                                 -- صف الخدمة في جدول «ملخص الخدمات والمخرجات»
  sort         int  not null default 100,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

alter table public.quote_services enable row level security;

drop policy if exists quote_services_read on public.quote_services;
create policy quote_services_read on public.quote_services
  for select to authenticated using (true);
-- الكتابة عن طريق الـ RPC بس (security definer)

-- ───────────────────────── عروض الأسعار ─────────────────────────
create table if not exists public.quotes (
  id             uuid primary key default gen_random_uuid(),
  quote_code     text unique,
  lead_id        uuid references public.leads(id) on delete set null,
  client_name    text not null,
  client_phone   text,
  client_website text,
  headline       text not null,                        -- «باقة متكاملة لمدة 3 أشهر - السوق العُماني»
  intro          text,                                 -- فقرة «تجدون أدناه …»
  duration_label text,                                 -- «3 أشهر» / «شهر واحد»
  duration_months int,
  validity_days  int not null default 15,
  currency       text not null default 'SAR',
  services       text[] not null default '{}',         -- أكواد من quote_services بالترتيب
  items          jsonb  not null default '[]'::jsonb,  -- [{"label":"…","detail":"…","amount":3000}]
  total_amount   numeric(12,2),
  notes          text[] not null default '{}',         -- شروط وملاحظات
  payment_terms  text,
  status         text not null default 'draft'
                 check (status in ('draft','sent','accepted','rejected','archived')),
  created_by     uuid references public.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index if not exists quotes_created_at_idx on public.quotes (created_at desc, id desc);
create index if not exists quotes_lead_idx       on public.quotes (lead_id) where lead_id is not null;
create index if not exists quotes_created_by_idx on public.quotes (created_by);

alter table public.quotes enable row level security;

-- القرار: كل الموظفين يشوفوا كل العروض (عشان يرجعوا لعرض قديم ويبنوا عليه)
drop policy if exists quotes_read on public.quotes;
create policy quotes_read on public.quotes
  for select to authenticated using (true);
-- الكتابة عن طريق الـ RPC بس

-- كود العرض + updated_at
create or replace function public.quotes_before_write() returns trigger
language plpgsql set search_path to 'public' as $fn$
begin
  if new.quote_code is null then
    new.quote_code := 'QTN-' || upper(substr(replace(gen_random_uuid()::text,'-',''), 1, 8));
  end if;
  new.updated_at := now();
  return new;
end $fn$;

drop trigger if exists quotes_before_write on public.quotes;
create trigger quotes_before_write before insert or update on public.quotes
  for each row execute function public.quotes_before_write();

create or replace function public.quote_services_touch() returns trigger
language plpgsql set search_path to 'public' as $fn$
begin new.updated_at := now(); return new; end $fn$;

drop trigger if exists quote_services_touch on public.quote_services;
create trigger quote_services_touch before update on public.quote_services
  for each row execute function public.quote_services_touch();

-- ───────────────────────── RPCs ─────────────────────────

create or replace function public.list_quote_services(p_all boolean default false)
returns setof public.quote_services
language sql stable security definer set search_path to 'public' as $fn$
  select * from public.quote_services
  where is_active or (p_all and public.my_role() = 'admin')
  order by sort, title_ar;
$fn$;

create or replace function public.upsert_quote_service(
  p_code text, p_title_ar text, p_latin text default null,
  p_tagline_ar text default null, p_blocks jsonb default '[]'::jsonb,
  p_deliverable_ar text default null, p_sort int default 100,
  p_is_active boolean default true
) returns public.quote_services
language plpgsql security definer set search_path to 'public' as $fn$
declare r public.quote_services;
begin
  if public.my_role() <> 'admin' then raise exception 'الأدمن بس يقدر يعدّل الخدمات'; end if;
  if coalesce(btrim(p_code),'') = '' then raise exception 'كود الخدمة مطلوب'; end if;
  if coalesce(btrim(p_title_ar),'') = '' then raise exception 'اسم الخدمة مطلوب'; end if;
  if jsonb_typeof(p_blocks) <> 'array' then raise exception 'blocks لازم تكون مصفوفة'; end if;

  insert into public.quote_services as q
    (code, title_ar, latin, tagline_ar, blocks, deliverable_ar, sort, is_active)
  values (btrim(p_code), btrim(p_title_ar), nullif(btrim(p_latin),''),
          nullif(btrim(p_tagline_ar),''), p_blocks, nullif(btrim(p_deliverable_ar),''),
          p_sort, p_is_active)
  on conflict (code) do update set
    title_ar = excluded.title_ar, latin = excluded.latin, tagline_ar = excluded.tagline_ar,
    blocks = excluded.blocks, deliverable_ar = excluded.deliverable_ar,
    sort = excluded.sort, is_active = excluded.is_active
  returning * into r;
  return r;
end $fn$;

-- حفظ عرض (جديد أو تعديل). أي موظف يقدر ينشئ؛ التعديل لصاحب العرض أو مدير/أدمن.
create or replace function public.save_quote(p_quote jsonb)
returns public.quotes
language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_id uuid := nullif(p_quote->>'id','')::uuid;
  v_owner uuid;
  v_me uuid := public.acting_uid();
  v_total numeric;
  r public.quotes;
begin
  if v_me is null then raise exception 'مستخدم غير معروف'; end if;
  if coalesce(btrim(p_quote->>'client_name'),'') = '' then raise exception 'اسم العميل مطلوب'; end if;
  if coalesce(btrim(p_quote->>'headline'),'') = '' then raise exception 'عنوان العرض مطلوب'; end if;
  if jsonb_typeof(coalesce(p_quote->'items','[]'::jsonb)) <> 'array' then
    raise exception 'بنود السعر لازم تكون مصفوفة';
  end if;

  -- الإجمالي بيتحسب هنا، مش في المتصفح
  select coalesce(sum((x->>'amount')::numeric), 0)
    into v_total
    from jsonb_array_elements(coalesce(p_quote->'items','[]'::jsonb)) x
   where (x->>'amount') ~ '^-?\d+(\.\d+)?$';

  if v_id is not null then
    select created_by into v_owner from public.quotes where id = v_id;
    if v_owner is null and not exists (select 1 from public.quotes where id = v_id) then
      raise exception 'العرض مش موجود';
    end if;
    if v_owner is distinct from v_me and public.my_role() not in ('admin','manager') then
      raise exception 'العرض ده مش بتاعك';
    end if;

    update public.quotes set
      lead_id        = nullif(p_quote->>'lead_id','')::uuid,
      client_name    = btrim(p_quote->>'client_name'),
      client_phone   = nullif(btrim(p_quote->>'client_phone'),''),
      client_website = nullif(btrim(p_quote->>'client_website'),''),
      headline       = btrim(p_quote->>'headline'),
      intro          = nullif(btrim(p_quote->>'intro'),''),
      duration_label = nullif(btrim(p_quote->>'duration_label'),''),
      duration_months= nullif(p_quote->>'duration_months','')::int,
      validity_days  = coalesce(nullif(p_quote->>'validity_days','')::int, 15),
      currency       = coalesce(nullif(btrim(p_quote->>'currency'),''), 'SAR'),
      services       = coalesce(
                         (select array_agg(value::text) from jsonb_array_elements_text(
                            coalesce(p_quote->'services','[]'::jsonb)) value), '{}'),
      items          = coalesce(p_quote->'items','[]'::jsonb),
      total_amount   = v_total,
      notes          = coalesce(
                         (select array_agg(value::text) from jsonb_array_elements_text(
                            coalesce(p_quote->'notes','[]'::jsonb)) value), '{}'),
      payment_terms  = nullif(btrim(p_quote->>'payment_terms'),''),
      status         = coalesce(nullif(p_quote->>'status',''), status)
    where id = v_id
    returning * into r;
  else
    insert into public.quotes (
      lead_id, client_name, client_phone, client_website, headline, intro,
      duration_label, duration_months, validity_days, currency, services, items,
      total_amount, notes, payment_terms, status, created_by)
    values (
      nullif(p_quote->>'lead_id','')::uuid,
      btrim(p_quote->>'client_name'),
      nullif(btrim(p_quote->>'client_phone'),''),
      nullif(btrim(p_quote->>'client_website'),''),
      btrim(p_quote->>'headline'),
      nullif(btrim(p_quote->>'intro'),''),
      nullif(btrim(p_quote->>'duration_label'),''),
      nullif(p_quote->>'duration_months','')::int,
      coalesce(nullif(p_quote->>'validity_days','')::int, 15),
      coalesce(nullif(btrim(p_quote->>'currency'),''), 'SAR'),
      coalesce((select array_agg(value::text) from jsonb_array_elements_text(
                 coalesce(p_quote->'services','[]'::jsonb)) value), '{}'),
      coalesce(p_quote->'items','[]'::jsonb),
      v_total,
      coalesce((select array_agg(value::text) from jsonb_array_elements_text(
                 coalesce(p_quote->'notes','[]'::jsonb)) value), '{}'),
      nullif(btrim(p_quote->>'payment_terms'),''),
      coalesce(nullif(p_quote->>'status',''), 'draft'),
      v_me)
    returning * into r;
  end if;

  return r;
end $fn$;

create or replace function public.list_quotes(
  p_q text default null, p_status text default null,
  p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, quote_code text, client_name text, client_phone text, client_website text,
  headline text, duration_label text, currency text, total_amount numeric,
  status text, created_at timestamptz, created_by uuid, owner_name text,
  lead_id uuid, services text[])
language sql stable security definer set search_path to 'public' as $fn$
  select q.id, q.quote_code, q.client_name, q.client_phone, q.client_website,
         q.headline, q.duration_label, q.currency, q.total_amount,
         q.status, q.created_at, q.created_by, u.full_name, q.lead_id, q.services
  from public.quotes q
  left join public.users u on u.id = q.created_by
  where q.status <> 'archived'
    and (p_status is null or p_status = '' or q.status = p_status)
    and (p_q is null or btrim(p_q) = '' or
         q.client_name ilike '%'||btrim(p_q)||'%' or
         q.quote_code  ilike '%'||btrim(p_q)||'%' or
         q.headline    ilike '%'||btrim(p_q)||'%')
  order by q.created_at desc, q.id desc
  limit greatest(1, least(coalesce(p_limit,50), 200)) offset greatest(0, coalesce(p_offset,0));
$fn$;

create or replace function public.count_quotes(p_q text default null, p_status text default null)
returns bigint
language sql stable security definer set search_path to 'public' as $fn$
  select count(*) from public.quotes q
  where q.status <> 'archived'
    and (p_status is null or p_status = '' or q.status = p_status)
    and (p_q is null or btrim(p_q) = '' or
         q.client_name ilike '%'||btrim(p_q)||'%' or
         q.quote_code  ilike '%'||btrim(p_q)||'%' or
         q.headline    ilike '%'||btrim(p_q)||'%');
$fn$;

create or replace function public.get_quote(p_id uuid)
returns jsonb
language sql stable security definer set search_path to 'public' as $fn$
  select to_jsonb(q) || jsonb_build_object('owner_name', u.full_name)
  from public.quotes q left join public.users u on u.id = q.created_by
  where q.id = p_id;
$fn$;

create or replace function public.set_quote_status(p_id uuid, p_status text)
returns public.quotes
language plpgsql security definer set search_path to 'public' as $fn$
declare r public.quotes; v_owner uuid;
begin
  if p_status not in ('draft','sent','accepted','rejected','archived') then
    raise exception 'حالة غير معروفة';
  end if;
  select created_by into v_owner from public.quotes where id = p_id;
  if not found then raise exception 'العرض مش موجود'; end if;
  if v_owner is distinct from public.acting_uid() and public.my_role() not in ('admin','manager') then
    raise exception 'العرض ده مش بتاعك';
  end if;
  -- «أرشفة» مش حذف: الصف بيفضل مكانه ويختفي من القوايم بس
  update public.quotes set status = p_status where id = p_id returning * into r;
  return r;
end $fn$;

-- الصلاحيات: المنحة الافتراضية بتروح لـ PUBLIC، فلازم grant الأول وبعدين revoke
grant execute on function public.list_quote_services(boolean)  to authenticated, service_role;
grant execute on function public.upsert_quote_service(text,text,text,text,jsonb,text,int,boolean) to authenticated, service_role;
grant execute on function public.save_quote(jsonb)             to authenticated, service_role;
grant execute on function public.list_quotes(text,text,int,int) to authenticated, service_role;
grant execute on function public.count_quotes(text,text)       to authenticated, service_role;
grant execute on function public.get_quote(uuid)               to authenticated, service_role;
grant execute on function public.set_quote_status(uuid,text)   to authenticated, service_role;

revoke execute on function public.list_quote_services(boolean)  from public;
revoke execute on function public.upsert_quote_service(text,text,text,text,jsonb,text,int,boolean) from public;
revoke execute on function public.save_quote(jsonb)             from public;
revoke execute on function public.list_quotes(text,text,int,int) from public;
revoke execute on function public.count_quotes(text,text)       from public;
revoke execute on function public.get_quote(uuid)               from public;
revoke execute on function public.set_quote_status(uuid,text)   from public;
