-- 126 — «اشتغل كـ» متقيّدة بالمساحة
--
-- أحمد: «المفروض إني أنا اللي بضيف [مستخدمين] بس، ولو في حد تبعه أنا اللي
-- أحطه تحته» — فزرار «إضافة مستخدم» و«ادخل على سيستمه» اتشالوا من شاشة
-- أدمن المساحة (`AdminUsers.tsx`, prop `workspaceAdmin`).
--
-- ⚠ ده إخفاء من الواجهة. المنع الحقيقي هنا:
--   • إضافة مستخدم: الـ Edge Function `admin-create-user` بتشيّك
--     `my_role() = 'admin'`، ودور أدمن المساحة في الداتابيز `manager` → مرفوض.
--   • «اشتغل كـ»: الدالة دي، وكانت بتشيّك `role='admin'` بس من غير مساحة.
--
-- دور أدمن المساحة `manager` فهي رافضاه أصلاً النهارده، بس القاعدة بقت
-- «امنع بالافتراضي»: لو دوره اتغيّر يوم لأي سبب، مايقدرش يدخل على حساب حد
-- من مساحة تانية. الأدمن الأساسي (`is_super_admin`) بيعدّي على كل المساحات.
--
-- اتجرب: علي → أحمد = «Only admin can view as another user».
--         علي وهو أدمن → أحمد = «المستخدم ده مش في مساحتك».
--         أحمد → Mohmd و أحمد → علي = شغّالة (أدمن أساسي).

create or replace function public.start_impersonation(p_target uuid)
 returns jsonb language plpgsql security definer set search_path to 'public'
as $function$
declare me uuid := auth.uid(); tr text; my_ws uuid; target_ws uuid; su boolean;
begin
  if me is null then raise exception 'Not signed in'; end if;
  if not exists (select 1 from public.users where id = me and role='admin') then
    raise exception 'Only admin can view as another user'; end if;
  if p_target = me then raise exception 'Cannot view as yourself'; end if;

  select role, workspace_id into tr, target_ws from public.users where id = p_target;
  if tr is null then raise exception 'User not found'; end if;

  select workspace_id, is_super_admin into my_ws, su from public.users where id = me;
  if not coalesce(su,false) and target_ws is distinct from my_ws then
    raise exception 'المستخدم ده مش في مساحتك';
  end if;

  update public.admin_impersonation set ended_at = now() where admin_id = me and ended_at is null;
  insert into public.admin_impersonation(admin_id, target_user_id) values (me, p_target);
  return public.current_impersonation();
end $function$;
