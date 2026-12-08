-- 094_daily_activity.sql
--
-- عدّاد النشاط اليومي: مين عمل كام محاولة تواصل النهاردة، ومين عمل صفر.
--
-- السبب: البيانات موجودة في contact_attempts من تعديل 073 ومحدش بيشوفها.
-- القياس قبل التعديل ده: ٣ موظفين من ٧ مالمسوش ولا عميل، واللي شغّالين بيعملوا
-- ٤-٥ محاولات في اليوم — رقم محدش كان يعرفه، لا المدير ولا الموظف نفسه.
--
-- ⚠ الـ left join lateral من جدول users (مش aggregate على contact_attempts) هو
-- بيت القصيد: الموظف اللي معملش حاجة بيرجع بصفر مش بيختفي. group by على
-- contact_attempts كان هيخفي بالظبط الصفوف اللي احنا عاملين الشاشة عشانها.
--
-- التاريخ بتوقيت القاهرة مش UTC: الموظف بيتحاسب على يومه هو.
--
-- الصلاحيات: الأدمن والمدير بيشوفوا كل الموظفين النشطين، وأي حد تاني بيشوف
-- سطره هو بس. الفلترة جوه الدالة (security definer) مش في الواجهة.

create or replace function public.daily_activity(p_date date default null)
returns table (
  user_id uuid,
  full_name text,
  role text,
  attempts int,
  calls int,
  whatsapp int,
  leads_touched int,
  replies int,
  interested int,
  assigned_total int
)
language sql
security definer
set search_path to 'public'
as $function$
  with d as (select coalesce(p_date, (now() at time zone 'Africa/Cairo')::date) as day)
  select u.id, u.full_name, u.role,
    coalesce(a.attempts, 0)::int,
    coalesce(a.calls, 0)::int,
    coalesce(a.wa, 0)::int,
    coalesce(a.leads_touched, 0)::int,
    coalesce(a.replies, 0)::int,
    coalesce(a.interested, 0)::int,
    (select count(*) from public.leads l where l.assigned_to = u.id)::int
  from public.users u
  cross join d
  left join lateral (
    select count(*) attempts,
           count(*) filter (where c.channel = 'call') calls,
           count(*) filter (where c.channel = 'whatsapp') wa,
           count(distinct c.lead_id) leads_touched,
           count(*) filter (where c.replied) replies,
           count(*) filter (where c.interested) interested
    from public.contact_attempts c
    where c.user_id = u.id
      and (c.created_at at time zone 'Africa/Cairo')::date = d.day
  ) a on true
  where u.status = 'active'
    and (public.my_role() in ('admin','manager') or u.id = public.acting_uid())
  order by coalesce(a.attempts,0) desc, u.full_name;
$function$;

-- الافتراضي في بوستجرس إن EXECUTE بيروح لـ PUBLIC، فلازم السحب الصريح ده
revoke all on function public.daily_activity(date) from public;
grant execute on function public.daily_activity(date) to authenticated, service_role;
