-- 118 — مساحات العمل: الأساس
-- الفكرة: «انطلاق» هي المساحة الأساسية، وكل مساحة جديدة (زي «علي») معزولة عنها.
-- أحمد = أدمن أساسي (is_super_admin) بيشوف كل المساحات؛ أي حد تاني بيشوف مساحته بس.
--
-- ⚠⚠ أهم حاجة تتعرف هنا: الدوال الـ SECURITY DEFINER مالكها postgres، و postgres
--    عنده BYPASSRLS. يعني الـ RLS **مابيشتغلش جوه أي دالة SECURITY DEFINER**.
--    البوابات اللي تحت بتحمي القراءة المباشرة من PostgREST بس.
--    أي دالة بترجّع داتا عامة لازم تتفلتر بإيدينا. شوف 119 و 121.

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  is_primary boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index if not exists workspaces_one_primary on public.workspaces (is_primary) where is_primary;

insert into public.workspaces (name, is_primary)
select 'انطلاق', true where not exists (select 1 from public.workspaces where is_primary);

alter table public.users add column if not exists workspace_id uuid references public.workspaces(id);
alter table public.users add column if not exists is_super_admin boolean not null default false;
update public.users set workspace_id = (select id from public.workspaces where is_primary) where workspace_id is null;
alter table public.users alter column workspace_id set not null;
update public.users set is_super_admin = true where role = 'admin';

alter table public.leads add column if not exists workspace_id uuid references public.workspaces(id);
update public.leads set workspace_id = (select id from public.workspaces where is_primary) where workspace_id is null;
alter table public.leads alter column workspace_id set not null;
create index if not exists leads_workspace_idx on public.leads (workspace_id);

create or replace function public.my_workspace() returns uuid
language sql stable security definer set search_path to 'public' as $fn$
  select u.workspace_id from public.users u where u.id = public.acting_uid();
$fn$;

create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path to 'public' as $fn$
  select coalesce((select u.is_super_admin from public.users u where u.id = public.acting_uid()), false);
$fn$;

-- دالة واحدة بتملا workspace_id لأي جدول عند الإضافة
create or replace function public.set_workspace_id() returns trigger
language plpgsql security definer set search_path to 'public' as $fn$
begin
  if new.workspace_id is null then
    new.workspace_id := coalesce(public.my_workspace(),
                                 (select id from public.workspaces where is_primary));
  end if;
  return new;
end $fn$;

-- ⚠ مينفعش `alter column ... set default (select ...)` — بوستجرس بيرفض subquery
--   في DEFAULT. الـ trigger هو الحل.
drop trigger if exists leads_set_workspace on public.leads;
create trigger leads_set_workspace before insert on public.leads
  for each row execute function public.set_workspace_id();

drop trigger if exists users_set_workspace on public.users;
create trigger users_set_workspace before insert on public.users
  for each row execute function public.set_workspace_id();

-- ⚠⚠ لازم (select my_workspace()) مش my_workspace() — من غير الـ select
--    بوستجرس بينادي الدالة **لكل صف** (38 ألف نداء) والسستم بيقف.
--    نفس درس 052_leads_rls_initplan. وقعت فيه تاني هنا.
drop policy if exists leads_workspace_gate on public.leads;
create policy leads_workspace_gate on public.leads
  as restrictive for all to public
  using (workspace_id = (select public.my_workspace()) or (select public.is_super_admin()))
  with check (workspace_id = (select public.my_workspace()) or (select public.is_super_admin()));

-- بوابة المستخدمين: من غيرها، أدمن مساحة تانية يقدر يشوف ويمسح موظفين «انطلاق»
-- (سياسة users_select كانت qual = true، يعني كل مستخدم بيشوف كل المستخدمين).
drop policy if exists users_workspace_gate on public.users;
create policy users_workspace_gate on public.users
  as restrictive for all to public
  using (workspace_id = (select public.my_workspace()) or (select public.is_super_admin()))
  with check (workspace_id = (select public.my_workspace()) or (select public.is_super_admin()));
