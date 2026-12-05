-- 074: مين موجود على السيستم دلوقتي (نقطة خضرا قصاد الاسم)
-- ⚠ الحالة: مُطبَّق بالفعل على Supabase (شُغِّل من المحادثة). الملف ده بيسجّله في الريبو.
--
-- المتصفح بينادي heartbeat() كل دقيقة وهو فاتح، والنقطة بتبقى خضرا لو آخر نبضة
-- من أقل من دقيقتين (الويندو أوسع من الـ interval عشان نبضة متأخرة ما تطفّيهاش).
-- بيعتمد على: users · acting_uid() · my_role()

alter table public.users add column if not exists last_seen_at timestamptz;
comment on column public.users.last_seen_at is 'آخر نبضة من متصفح المستخدم. أقل من دقيقتين = موجود دلوقتي.';
create index if not exists idx_users_last_seen on public.users(last_seen_at desc) where last_seen_at is not null;

-- ⚠ auth.uid() مش acting_uid(): لو الأدمن داخل على حساب حد بخاصية «الدخول كمستخدم»،
--   النبضة لازم تتسجّل للأدمن نفسه، وإلا الشخص ده هيبان أونلاين وهو مش فاتح السيستم.
create or replace function public.heartbeat()
 returns timestamptz language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return null; end if;
  update public.users set last_seen_at = now() where id = me;
  return now();
end $$;

-- عند تسجيل الخروج: يطفّي النقطة على طول بدل ما نستنى الويندو تعدّي
create or replace function public.go_offline()
 returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return; end if;
  update public.users set last_seen_at = null where id = me;
end $$;

-- قائمة جاهزة بالحالة (أدمن: الكل · مدير: نفسه + فريقه)
create or replace function public.get_users_presence(p_window_minutes int default 2)
 returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := public.acting_uid(); r text := public.my_role();
        w interval := make_interval(mins => greatest(coalesce(p_window_minutes, 2), 1));
begin
  if r not in ('admin', 'manager') then raise exception 'للأدمن والمدير فقط'; end if;
  return (select coalesce(jsonb_agg(x order by x.online desc, x.last_seen_at desc nulls last, x.full_name), '[]'::jsonb) from (
    select u.id, u.full_name, u.role, u.status, u.manager_id, u.last_seen_at, u.last_login,
           (u.last_seen_at is not null and u.last_seen_at > now() - w) online,
           case when u.last_seen_at is null then null
                else round(extract(epoch from (now() - u.last_seen_at))/60.0)::int end minutes_ago
      from public.users u
     where r = 'admin' or u.id = me or u.manager_id = me) x);
end $$;

grant execute on function public.heartbeat(), public.go_offline(), public.get_users_presence(int) to authenticated;

-- تحقق:
-- select public.heartbeat();
-- select jsonb_pretty(public.get_users_presence(2));
