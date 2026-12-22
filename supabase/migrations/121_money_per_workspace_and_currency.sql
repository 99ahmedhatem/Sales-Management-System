-- 121 — فلوس كل مساحة لوحدها + عملة الصفقة حسب بلد العميل
--
-- ⚠ وقت تطبيق الميجريشن دي كانت كل جداول الفلوس **فاضية** (صفر صفقات، صفر
--   دفعات، صفر اجتماعات، صفر عقود)، فمفيش ترحيل داتا هنا. لو اتشغّلت على قاعدة
--   فيها صفقات، راجع الـ backfill الأول.
--
-- الصفقات كانت بالريال السعودي بس: price_sar / list_price_sar / min_price_sar
-- ومفيش عمود عملة خالص، وجدول exchange_rates فيه سعر واحد (sar_to_egp).
-- أحمد: «لو حد دخل عميل تعب عمان هيحط الفلوس بالعملة العماني وهكذا بالنسبة
-- لأي دولة احنا شغالين فيها».

alter table public.workspaces add column if not exists base_currency text not null default 'SAR';

-- price_sar فضل اسمه زي ما هو (كل التقارير بتقرا منه) بس معناه بقى
-- «المبلغ بالعملة الأساسية للمساحة». المبلغ الأصلي في price_amount بعملته.
alter table public.deals add column if not exists currency text not null default 'SAR';
alter table public.deals add column if not exists price_amount numeric;
alter table public.deals add column if not exists fx_to_base numeric not null default 1;
update public.deals set price_amount = price_sar where price_amount is null;

alter table public.packages add column if not exists currency text not null default 'SAR';

-- أسعار الصرف: لكل مساحة، لكل عملة، مقابل العملة الأساسية، بتاريخ.
create table if not exists public.fx_rates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id),
  currency text not null,
  to_base numeric not null check (to_base > 0),
  effective_date date not null default current_date,
  set_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (workspace_id, currency, effective_date)
);
create index if not exists fx_rates_lookup_idx on public.fx_rates (workspace_id, currency, effective_date desc);
alter table public.fx_rates enable row level security;
drop policy if exists fx_rates_workspace_gate on public.fx_rates;
create policy fx_rates_workspace_gate on public.fx_rates
  as restrictive for all to public
  using (workspace_id = (select public.my_workspace()) or (select public.is_super_admin()))
  with check (workspace_id = (select public.my_workspace()) or (select public.is_super_admin()));
drop policy if exists fx_rates_read on public.fx_rates;
create policy fx_rates_read on public.fx_rates for select to public using (true);
revoke all on public.fx_rates from public, anon, authenticated;
grant select on public.fx_rates to authenticated;

-- عملة كل بلد. البلد بتتاخد من leads.region (قيم نضيفة في القاعدة:
-- Saudi Arabia 26,994 · Oman 9,999 · Kuwait 373 …)، ولو فاضية بنرجع لكود
-- الدولة في leads.phone.
create table if not exists public.country_currencies (
  country text primary key,
  currency text not null,
  name_ar text,
  phone_cc text
);

insert into public.country_currencies (country, currency, name_ar, phone_cc) values
  ('Saudi Arabia','SAR','السعودية','966'),
  ('Oman','OMR','عُمان','968'),
  ('Kuwait','KWD','الكويت','965'),
  ('UAE','AED','الإمارات','971'),
  ('United Arab Emirates','AED','الإمارات','971'),
  ('Qatar','QAR','قطر','974'),
  ('Bahrain','BHD','البحرين','973'),
  ('Egypt','EGP','مصر','20'),
  ('Jordan','JOD','الأردن','962'),
  ('Iraq','IQD','العراق','964'),
  ('Lebanon','LBP','لبنان','961'),
  ('Yemen','YER','اليمن','967'),
  ('Palestine','ILS','فلسطين','970'),
  ('Syria','SYP','سوريا','963'),
  ('Libya','LYD','ليبيا','218'),
  ('Tunisia','TND','تونس','216'),
  ('Algeria','DZD','الجزائر','213'),
  ('Morocco','MAD','المغرب','212'),
  ('Sudan','SDG','السودان','249'),
  ('Mauritania','MRU','موريتانيا','222'),
  ('Turkey','TRY','تركيا','90'),
  ('United Kingdom','GBP','بريطانيا','44'),
  ('United States','USD','أمريكا','1')
on conflict (country) do update
  set currency = excluded.currency, name_ar = excluded.name_ar, phone_cc = excluded.phone_cc;

alter table public.country_currencies enable row level security;
drop policy if exists country_currencies_read on public.country_currencies;
create policy country_currencies_read on public.country_currencies for select to public using (true);
revoke all on public.country_currencies from public, anon, authenticated;
grant select on public.country_currencies to authenticated;

-- ===== ربط جداول الفلوس بالمساحة =====
-- المساحة بتتاخد من العميل (أو من الصفقة)، **مش** من اللي بينادي — عشان لو
-- عميل اتسلّم لمساحة تانية، صفقاته واجتماعاته تمشي معاه صح.
do $$
declare t text; src text;
begin
  foreach t in array array['deals','meetings','contracts','payments','deal_commissions'] loop
    src := case when t in ('payments','deal_commissions') then 'deal' else 'lead' end;
    execute format('alter table public.%I add column if not exists workspace_id uuid references public.workspaces(id)', t);
    execute format('create index if not exists %I on public.%I (workspace_id)', t||'_workspace_idx', t);
    execute format('drop trigger if exists %I on public.%I', t||'_set_workspace', t);
    execute format('create trigger %I before insert on public.%I for each row execute function public.set_workspace_from_%s()',
                   t||'_set_workspace', t, src);
    execute format('drop policy if exists %I on public.%I', t||'_workspace_gate', t);
    execute format($p$create policy %I on public.%I as restrictive for all to public
      using (workspace_id is null or workspace_id = (select public.my_workspace()) or (select public.is_super_admin()))
      with check (workspace_id is null or workspace_id = (select public.my_workspace()) or (select public.is_super_admin()))$p$,
      t||'_workspace_gate', t);
  end loop;
end $$;

-- عدّادات شاشة العملاء كانت بتقرا الجدول كله (62 ميجا) عشان تحسب تلات أرقام:
-- 877ms. الإندكس ده فيه الأعمدة التلاتة فالقراءة بتبقى من الإندكس: 346ms.
create index if not exists leads_counts_cover_idx
  on public.leads (workspace_id) include (assigned_to, phone);
