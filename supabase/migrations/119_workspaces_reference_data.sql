-- 119 — البيانات المرجعية لكل مساحة
-- الباقات وقوالب الواتساب وخدمات عرض السعر والعروض: كل مساحة بتوعها.
-- أسعار «انطلاق» لازم تكون مخفية تماماً عن أي مساحة تانية.

do $$
declare t text;
begin
  foreach t in array array['packages','whatsapp_templates','quote_services','quotes'] loop
    execute format('alter table public.%I add column if not exists workspace_id uuid references public.workspaces(id)', t);
    execute format('update public.%I set workspace_id = (select id from public.workspaces where is_primary) where workspace_id is null', t);
    execute format('alter table public.%I alter column workspace_id set not null', t);
    execute format('create index if not exists %I on public.%I (workspace_id)', t||'_workspace_idx', t);
    execute format('drop trigger if exists %I on public.%I', t||'_set_workspace', t);
    execute format('create trigger %I before insert on public.%I for each row execute function public.set_workspace_id()', t||'_set_workspace', t);
    execute format('drop policy if exists %I on public.%I', t||'_workspace_gate', t);
    execute format($p$create policy %I on public.%I as restrictive for all to public
      using (workspace_id = (select public.my_workspace()) or (select public.is_super_admin()))
      with check (workspace_id = (select public.my_workspace()) or (select public.is_super_admin()))$p$,
      t||'_workspace_gate', t);
  end loop;
end $$;

-- ⚠ المفاتيح الفريدة كانت عامة على السستم كله:
--     quote_services مفتاحها الأساسي = code
--     packages عندها unique على name
--   يعني أدمن مساحة تانية لو عمل خدمة بكود 'seo'، الـ on conflict كان
--   **هيعدّل صف «انطلاق»** بدل ما يعمل صف جديد. دي كانت هتعدي من غير ما حد ياخد باله.
alter table public.quote_services drop constraint if exists quote_services_pkey;
alter table public.quote_services add constraint quote_services_pkey primary key (workspace_id, code);

alter table public.packages drop constraint if exists packages_name_key;
alter table public.packages add constraint packages_name_workspace_key unique (workspace_id, name);
