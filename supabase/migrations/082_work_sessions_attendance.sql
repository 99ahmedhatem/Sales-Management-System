-- 082: حضور المستخدمين — كل واحد دخل الساعة كام وقعد قد إيه.
--
-- مبني على نبضة 074 اللي شغالة أصلاً: المتصفح بينادي heartbeat() كل دقيقة طول ما التاب
-- ظاهر. 074 كانت بتستبدل آخر نبضة في users.last_seen_at وخلاص — يعني مفيش تاريخ. هنا
-- بنجمّع النبضات دي في جلسات، فيبقى عندنا بداية ونهاية ومدة لكل قعدة.
--
-- ⚠ المدة معناها «الوقت اللي السستم كان مفتوح وظاهر قدامه»، مش «الوقت اللي اشتغله».
-- تاب مقفول أو كمبيوتر نايم = نبضة مابتتبعتش، والجلسة بتتقفل لوحدها. والعكس: تاب سايب
-- مفتوح من غير شغل بيتحسب. فالرقم ده مؤشر حضور، مش قياس إنتاجية — والشاشة بتقول كده.
--
-- زي heartbeat() بالظبط، الجلسة بتتسجّل على auth.uid() مش acting_uid(): الأدمن وهو
-- متقمّص موظف مالوش يزوّد ساعات الموظف. دي نفس قاعدة 074، وخليها كده.

create table if not exists public.work_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.users(id) on delete cascade,
  started_at   timestamptz not null default now(),
  last_beat_at timestamptz not null default now(),
  ended_at     timestamptz,
  beats        integer not null default 1
);

create index if not exists work_sessions_user_started on public.work_sessions (user_id, started_at desc);
create index if not exists work_sessions_open on public.work_sessions (user_id) where ended_at is null;

alter table public.work_sessions enable row level security;

-- قراءة: نفسه · الأدمن الكل · المدير فريقه. الكتابة من الـ RPCs بس (security definer).
drop policy if exists ws_read on public.work_sessions;
create policy ws_read on public.work_sessions for select to authenticated
  using (
    user_id = public.acting_uid()
    or public.my_role() = 'admin'
    or exists (select 1 from public.users u where u.id = work_sessions.user_id and u.manager_id = public.acting_uid())
  );

/** فجوة أكبر من كده = قعدة جديدة، مش استكمال للقديمة. أوسع من دقيقة النبضة عشان نبضة
    متأخرة أو تاب اتخفى ثواني ما يقطعوش الجلسة. */
create or replace function public.session_gap() returns interval
  language sql immutable as $function$ select interval '5 minutes' $function$;

create or replace function public.heartbeat()
returns timestamptz
language plpgsql
security definer
set search_path to 'public'
as $function$
declare me uuid := auth.uid(); v_id uuid;
begin
  if me is null then return null; end if;
  update public.users set last_seen_at = now() where id = me;

  -- امتداد الجلسة المفتوحة لو النبضة الأخيرة لسه قريبة
  update public.work_sessions
     set last_beat_at = now(), beats = beats + 1
   where user_id = me and ended_at is null and last_beat_at > now() - public.session_gap()
   returning id into v_id;

  if v_id is null then
    -- أي جلسة قديمة سايبة مفتوحة بتتقفل على آخر نبضة ليها، مش على دلوقتي
    update public.work_sessions set ended_at = last_beat_at
     where user_id = me and ended_at is null;
    insert into public.work_sessions(user_id) values (me);
  end if;

  return now();
end $function$;

create or replace function public.go_offline()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare me uuid := auth.uid();
begin
  if me is null then return; end if;
  update public.users set last_seen_at = null where id = me;
  -- خروج صريح: كان موجود لحد دلوقتي فعلًا
  update public.work_sessions set ended_at = now(), last_beat_at = now()
   where user_id = me and ended_at is null;
end $function$;

/**
 * الحضور يوم بيوم. الجلسة اللي بتعدي نص الليل بتتقسّم على اليومين بتوقيت القاهرة،
 * فمجموع الدقايق في اليوم صح مهما كانت الجلسة بدأت امتى.
 * الصلاحيات: الأدمن الكل · المدير نفسه وفريقه · أي حد تاني نفسه بس.
 */
create or replace function public.get_attendance(
  p_from date default null, p_to date default null, p_user_ids uuid[] default null
)
returns table (
  user_id uuid, full_name text, role text, day date,
  first_seen timestamptz, last_seen timestamptz, minutes integer, sessions integer
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  with me as (select public.acting_uid() as uid, public.my_role() as role),
  bounds as (
    select coalesce(p_from, date_trunc('month', (now() at time zone 'Africa/Cairo'))::date) as d1,
           coalesce(p_to,   (now() at time zone 'Africa/Cairo')::date)                      as d2
  ),
  picked as (
    select u.id, u.full_name, u.role
    from public.users u, me
    where (me.role = 'admin' or u.id = me.uid or u.manager_id = me.uid)
      and (p_user_ids is null or u.id = any(p_user_ids))
  ),
  s as (
    select w.id, w.user_id, w.started_at, coalesce(w.ended_at, w.last_beat_at) as ended_at
    from public.work_sessions w, bounds b
    where w.started_at >= (b.d1::timestamp at time zone 'Africa/Cairo')
      and w.started_at <  ((b.d2 + 1)::timestamp at time zone 'Africa/Cairo')
  ),
  parts as (
    select s.id, s.user_id,
           (gs at time zone 'Africa/Cairo')::date as day,
           greatest(s.started_at, gs)                   as a,
           least(s.ended_at, gs + interval '1 day')     as b
    from s
    cross join lateral generate_series(
      date_trunc('day', s.started_at at time zone 'Africa/Cairo') at time zone 'Africa/Cairo',
      date_trunc('day', s.ended_at   at time zone 'Africa/Cairo') at time zone 'Africa/Cairo',
      interval '1 day'
    ) as gs
  )
  select p.user_id, pk.full_name, pk.role, p.day,
         min(p.a) as first_seen,
         max(p.b) as last_seen,
         -- جلسة بنبضة واحدة مدتها صفر؛ بنحسبها دقيقة، وهي فعلًا دقيقة النبضة
         greatest(1, round(sum(extract(epoch from (p.b - p.a))) / 60))::int as minutes,
         count(distinct p.id)::int as sessions
  from parts p
  join picked pk on pk.id = p.user_id
  where p.b >= p.a
  group by p.user_id, pk.full_name, pk.role, p.day
  order by p.day desc, pk.full_name
$function$;

/** ملخص الفترة لكل مستخدم: كام يوم، كام ساعة، متوسط اليوم، ومتوسط ميعاد الدخول والخروج. */
create or replace function public.get_attendance_summary(
  p_from date default null, p_to date default null, p_user_ids uuid[] default null
)
returns table (
  user_id uuid, full_name text, role text,
  days_present integer, total_minutes integer, avg_minutes integer,
  avg_first_in time, avg_last_out time, last_day date
)
language sql
stable
security definer
set search_path to 'public'
as $function$
  select a.user_id, a.full_name, a.role,
         count(*)::int                                   as days_present,
         sum(a.minutes)::int                             as total_minutes,
         round(avg(a.minutes))::int                      as avg_minutes,
         -- متوسط الميعاد بتوقيت القاهرة: بنحوّل لثواني من أول اليوم وناخد المتوسط
         (interval '1 second' * round(avg(extract(epoch from ((a.first_seen at time zone 'Africa/Cairo')::time)))))::time as avg_first_in,
         (interval '1 second' * round(avg(extract(epoch from ((a.last_seen  at time zone 'Africa/Cairo')::time)))))::time as avg_last_out,
         max(a.day)                                      as last_day
  from public.get_attendance(p_from, p_to, p_user_ids) a
  group by a.user_id, a.full_name, a.role
  order by sum(a.minutes) desc
$function$;

revoke all on function public.get_attendance(date, date, uuid[]) from public;
revoke all on function public.get_attendance_summary(date, date, uuid[]) from public;
grant execute on function public.get_attendance(date, date, uuid[]) to authenticated;
grant execute on function public.get_attendance_summary(date, date, uuid[]) to authenticated;

comment on table public.work_sessions is
  'Sessions built from the 074 heartbeat: one row per sitting, extended while beats keep arriving. Written only by heartbeat()/go_offline(), always under auth.uid() so an impersonating admin never adds hours to the person they are impersonating.';
