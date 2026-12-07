-- 083: قفل ثغرة أرشيف العملاء، وسحب صلاحيات الزائر، وتثبيت search_path.
--
-- ⚠ الثغرة: جدول leads_archive_unreachable فيه ١٠٠٧ صف بأسماء وتليفونات عملاء و RLS
-- كان **مقفول** عليه. اتأكدت بنفسي: حساب تيليسيلز عادي (بـ set local role authenticated
-- وجيه بالـ jwt claim بتاعه) قرا الـ ١٠٠٧ صف كلهم. يعني أي حد معاه حساب في السستم كان
-- بيعدّي قواعد can_view_lead كلها ويسحب الأرشيف. باقي جداول الباك أب كلها مقفولة صح
-- بـ «أدمن بس»، ده الوحيد اللي سقط وقت ما اتعمل — غالبًا create table as من غير متابعة.
--
-- القاعدة اللي تمنع تكرارها: أي جدول جديد في public يتعمل عليه RLS **في نفس الميجريشن**
-- اللي بيعمله، مش في ميجريشن بعديها.

alter table public.leads_archive_unreachable enable row level security;

drop policy if exists "admin full access" on public.leads_archive_unreachable;
create policy "admin full access" on public.leads_archive_unreachable
  for all to authenticated
  using (public.my_role() = 'admin')
  with check (public.my_role() = 'admin');

-- نفس المعاملة لأرشيف «من غير تليفون»: RLS شغال بس من غير ولا بوليسي، يعني مقفول
-- على الكل بما فيهم الأدمن. نخليه زي إخواته: الأدمن يقرا، وغيره لأ.
drop policy if exists "admin full access" on public.leads_archive_no_phone;
create policy "admin full access" on public.leads_archive_no_phone
  for all to authenticated
  using (public.my_role() = 'admin')
  with check (public.my_role() = 'admin');

/*
 * سحب EXECUTE من الزائر غير المسجّل (anon) على كل دوال SECURITY DEFINER.
 *
 * الدوال دي بتشتغل بصلاحيات مالكها، يعني بتعدّي RLS بتصميمها. اختبرت أخطرهم قبل كده
 * وكلهم بيرجعوا فاضي للزائر (acting_uid() بيبقى null فالحراسة الداخلية ماسكة)، فمفيش
 * تسريب حصل. بس الاعتماد على إن كل دالة من ١٤١ دالة حارسة نفسها صح رهان خسران مع
 * الوقت: دالة واحدة جديدة تنسى السطر ده وتبقى مكشوفة للإنترنت كله بالمفتاح العام
 * اللي في الموقع. الصح إن الباب نفسه يبقى مقفول.
 *
 * السستم كله محتاج تسجيل دخول: صفحة اللوجين بتنادي supabase.auth بس، مفيش ولا rpc
 * واحدة بتتنادى قبل الدخول (اتأكدت من Login.tsx و CompleteAdminSetup.tsx).
 */
do $$
declare r record; n int := 0;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public'
      and p.prosecdef
      and has_function_privilege('anon', p.oid, 'EXECUTE')
      -- دوال الإضافات (pg_trgm وغيرها) مش بتاعتنا، ماناخدش قرار عنها
      and not exists (
        select 1 from pg_depend d
        where d.objid = p.oid and d.deptype = 'e'
      )
  loop
    execute format('revoke execute on function %s from anon', r.sig);
    n := n + 1;
  end loop;
  raise notice 'سحبنا EXECUTE من anon على % دالة', n;
end $$;

/*
 * تثبيت search_path على دوالنا اللي سايباه متغيّر.
 *
 * من غير تثبيت، الدالة بتدوّر على الجداول في المسار بتاع اللي بيناديها؛ مع SECURITY
 * DEFINER ده بيبقى طريق لتمرير جدول مزيّف بنفس الاسم. بنثبّته على public زي باقي
 * دوال السستم، وبنسيب دوال الإضافات زي ما هي.
 */
do $$
declare r record; n int := 0;
begin
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p
    join pg_namespace ns on ns.oid = p.pronamespace
    where ns.nspname = 'public'
      and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
      and not exists (
        select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%'
      )
  loop
    execute format('alter function %s set search_path to ''public''', r.sig);
    n := n + 1;
  end loop;
  raise notice 'ثبّتنا search_path على % دالة', n;
end $$;

comment on table public.leads_archive_unreachable is
  'Archived leads whose site never answered. RLS was missing here while every sibling backup table had it, so any signed-in user could read 1007 names and phones; 083 closed it. Admin only.';
