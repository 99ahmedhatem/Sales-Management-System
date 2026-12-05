-- 073: تتبّع التواصل (رد / مهتم / القناة / التوقيتات) + تذكير المتابعة + تقرير تحليل العميل
-- ⚠ الحالة: مُطبَّق بالفعل على Supabase (شُغِّل من المحادثة). الملف ده بيسجّله في الريبو.
-- بيعتمد على: can_view_lead() · my_role() · acting_uid() · leads · users · notifications

-- ============ 1) محاولات التواصل ============
-- كل محاولة سطر: مين، إمتى، بأي قناة، رد ولا لأ وإمتى، مهتم ولا لأ.
-- الملخص بيتحفظ على leads عشان الفلاتر تفضل سريعة على 25 ألف عميل.
create table if not exists public.contact_attempts (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  channel text not null default 'whatsapp' check (channel in ('whatsapp','call','email','visit','other')),
  sent_at timestamptz not null default now(),
  replied boolean not null default false,
  replied_at timestamptz,
  interested boolean,                    -- null = لسه · true = مهتم · false = مش مهتم
  interested_at timestamptz,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists idx_ca_lead on public.contact_attempts(lead_id, sent_at desc);
create index if not exists idx_ca_user_sent on public.contact_attempts(user_id, sent_at desc);
create index if not exists idx_ca_sent on public.contact_attempts(sent_at desc);

alter table public.leads
  add column if not exists last_contact_at timestamptz,
  add column if not exists last_contact_by uuid references public.users(id),
  add column if not exists last_channel text,
  add column if not exists replied_at timestamptz,
  add column if not exists is_interested boolean,
  add column if not exists next_follow_up_at timestamptz,
  add column if not exists follow_up_note text,
  add column if not exists follow_up_notified_at timestamptz,
  add column if not exists contact_attempts_count int not null default 0;

create index if not exists idx_leads_last_contact on public.leads(last_contact_at desc) where last_contact_at is not null;
create index if not exists idx_leads_replied on public.leads(replied_at desc) where replied_at is not null;
create index if not exists idx_leads_interested on public.leads(is_interested) where is_interested is not null;
create index if not exists idx_leads_followup on public.leads(next_follow_up_at) where next_follow_up_at is not null;

create or replace function public.trg_contact_attempt_sync() returns trigger
 language plpgsql security definer set search_path = public as $$
declare v_lead uuid := coalesce(new.lead_id, old.lead_id);
begin
  update public.leads l set
    last_contact_at = s.last_sent, last_contact_by = s.last_by, last_channel = s.last_channel,
    replied_at = s.first_reply, is_interested = s.interested, contact_attempts_count = s.n,
    contacted_at = s.last_sent, contacted_by = s.last_by, updated_at = now()
  from (
    select count(*) n, max(a.sent_at) last_sent, min(a.replied_at) first_reply,
           (array_agg(a.user_id order by a.sent_at desc))[1] last_by,
           (array_agg(a.channel order by a.sent_at desc))[1] last_channel,
           (array_agg(a.interested order by a.interested_at desc nulls last))[1] interested
      from public.contact_attempts a where a.lead_id = v_lead
  ) s where l.id = v_lead;
  return null;
end $$;

drop trigger if exists contact_attempts_sync on public.contact_attempts;
create trigger contact_attempts_sync after insert or update or delete on public.contact_attempts
 for each row execute function public.trg_contact_attempt_sync();

alter table public.contact_attempts enable row level security;
drop policy if exists ca_read on public.contact_attempts;
create policy ca_read on public.contact_attempts for select to authenticated using (public.can_view_lead(lead_id));
drop policy if exists ca_admin on public.contact_attempts;
create policy ca_admin on public.contact_attempts for all to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

-- ============ 2) دوال التسجيل ============
create or replace function public.log_contact(p_lead uuid, p_channel text default 'whatsapp', p_note text default null)
 returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := public.acting_uid(); v_id uuid;
begin
  if not public.can_view_lead(p_lead) then raise exception 'مش مسموح لك بالعميل ده'; end if;
  if p_channel not in ('whatsapp','call','email','visit','other') then raise exception 'قناة غير معروفة'; end if;
  insert into public.contact_attempts(lead_id, user_id, channel, note)
  values (p_lead, me, p_channel, nullif(btrim(p_note), '')) returning id into v_id;
  return (select jsonb_build_object('attempt_id', v_id, 'sent_at', a.sent_at, 'channel', a.channel)
            from public.contact_attempts a where a.id = v_id);
end $$;

create or replace function public.set_contact_replied(p_lead uuid, p_on boolean default true)
 returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := public.acting_uid(); v_id uuid; r record;
begin
  if not public.can_view_lead(p_lead) then raise exception 'مش مسموح لك بالعميل ده'; end if;
  select id into v_id from public.contact_attempts where lead_id = p_lead order by sent_at desc limit 1;
  if v_id is null then
    insert into public.contact_attempts(lead_id, user_id, channel) values (p_lead, me, 'other') returning id into v_id;
  end if;
  update public.contact_attempts
     set replied = coalesce(p_on, true),
         replied_at = case when coalesce(p_on, true) then coalesce(replied_at, now()) else null end
   where id = v_id;
  select sent_at, replied, replied_at, round(extract(epoch from (replied_at - sent_at))/3600.0, 1) hours_to_reply
    into r from public.contact_attempts where id = v_id;
  return jsonb_build_object('sent_at', r.sent_at, 'replied', r.replied, 'replied_at', r.replied_at, 'hours_to_reply', r.hours_to_reply);
end $$;

create or replace function public.set_contact_interested(p_lead uuid, p_value boolean)
 returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := public.acting_uid(); v_id uuid;
begin
  if not public.can_view_lead(p_lead) then raise exception 'مش مسموح لك بالعميل ده'; end if;
  select id into v_id from public.contact_attempts where lead_id = p_lead order by sent_at desc limit 1;
  if v_id is null then
    insert into public.contact_attempts(lead_id, user_id, channel) values (p_lead, me, 'other') returning id into v_id;
  end if;
  update public.contact_attempts
     set interested = p_value, interested_at = case when p_value is null then null else now() end
   where id = v_id;
  return (select jsonb_build_object('interested', interested, 'interested_at', interested_at)
            from public.contact_attempts where id = v_id);
end $$;

-- ============ 3) المتابعة والتذكير ============
create or replace function public.set_follow_up(p_lead uuid, p_at timestamptz, p_note text default null)
 returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.can_view_lead(p_lead) then raise exception 'مش مسموح لك بالعميل ده'; end if;
  if p_at is not null and p_at < now() - interval '1 day' then raise exception 'اختار وقت في المستقبل'; end if;
  update public.leads set next_follow_up_at = p_at, follow_up_note = nullif(btrim(p_note), ''), updated_at = now()
   where id = p_lead;
  return (select jsonb_build_object('next_follow_up_at', next_follow_up_at, 'note', follow_up_note)
            from public.leads where id = p_lead);
end $$;

create or replace function public.my_follow_ups(p_until timestamptz default null, p_limit int default 200)
 returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := public.acting_uid(); r text := public.my_role();
        cutoff timestamptz := coalesce(p_until, now() + interval '1 day');
begin
  return (select coalesce(jsonb_agg(x order by x.next_follow_up_at), '[]'::jsonb) from (
    select l.id, l.client_code, l.name, l.phone, l.company, l.next_follow_up_at, l.follow_up_note,
           l.last_contact_at, l.last_channel, l.replied_at, l.is_interested,
           l.assigned_to, u.full_name owner_name, (l.next_follow_up_at <= now()) is_due
      from public.leads l left join public.users u on u.id = l.assigned_to
     where l.next_follow_up_at is not null and l.next_follow_up_at <= cutoff
       and (r = 'admin' or l.assigned_to = me
            or (r = 'manager' and l.assigned_to in (select id from public.users where manager_id = me)))
     order by l.next_follow_up_at limit greatest(p_limit, 0)) x);
end $$;

-- اقتراح وقت المتابعة من الساعة اللي العميل بيرد فيها عادةً (بتوقيت القاهرة)
create or replace function public.suggest_follow_up(p_lead uuid, p_days int default 2)
 returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_hour int; v_src text; v_at timestamptz;
begin
  if not public.can_view_lead(p_lead) then raise exception 'مش مسموح لك بالعميل ده'; end if;
  select extract(hour from (replied_at at time zone 'Africa/Cairo'))::int into v_hour
    from public.contact_attempts where lead_id = p_lead and replied_at is not null
   order by replied_at desc limit 1;
  if v_hour is not null then v_src := 'وقت رد العميل قبل كده';
  else
    select extract(hour from (replied_at at time zone 'Africa/Cairo'))::int into v_hour
      from public.contact_attempts where replied_at is not null group by 1 order by count(*) desc limit 1;
    if v_hour is not null then v_src := 'أكتر ساعة بيرد فيها العملاء'; end if;
  end if;
  if v_hour is null then v_hour := 12; v_src := 'مفيش بيانات كفاية — الافتراضي 12 ظهرًا'; end if;
  v_at := ((current_date + make_interval(days => greatest(p_days, 0)))::timestamp + make_interval(hours => v_hour))
            at time zone 'Africa/Cairo';
  return jsonb_build_object('suggested_at', v_at, 'hour_cairo', v_hour, 'reason', v_src);
end $$;

-- للكرون / run_daily_jobs
create or replace function public.notify_due_follow_ups()
 returns int language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  with due as (
    select l.id, l.assigned_to, l.name from public.leads l
     where l.next_follow_up_at is not null and l.next_follow_up_at <= now() and l.assigned_to is not null
       and (l.follow_up_notified_at is null or l.follow_up_notified_at < l.next_follow_up_at)
     limit 500
  ), sent as (
    insert into public.notifications (user_id, type, title, message)
    select d.assigned_to, 'reminder', 'متابعة مستحقة', 'موعد متابعة العميل ' || coalesce(d.name, '-')
      from due d returning 1
  ), marked as (
    update public.leads l set follow_up_notified_at = now() from due d where l.id = d.id returning 1
  ) select count(*) into n from marked;
  return n;
end $$;

-- ============ 4) نسب الرد والاهتمام لكل موظف ============
create or replace function public.contact_funnel(p_from timestamptz default null, p_to timestamptz default null)
 returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := public.acting_uid(); r text := public.my_role();
        f timestamptz := coalesce(p_from, date_trunc('month', now())); t timestamptz := coalesce(p_to, now());
begin
  return (select coalesce(jsonb_agg(x order by x.sent desc), '[]'::jsonb) from (
    select a.user_id, u.full_name, u.role,
           count(*) sent,
           count(*) filter (where a.replied) replied,
           count(*) filter (where a.interested is true) interested,
           count(*) filter (where a.interested is false) not_interested,
           round(100.0 * count(*) filter (where a.replied) / nullif(count(*), 0), 1) reply_rate,
           round(100.0 * count(*) filter (where a.interested is true) / nullif(count(*) filter (where a.replied), 0), 1) interest_rate_of_replies,
           round(avg(extract(epoch from (a.replied_at - a.sent_at))/3600.0) filter (where a.replied_at is not null), 1) avg_hours_to_reply
      from public.contact_attempts a join public.users u on u.id = a.user_id
     where a.sent_at >= f and a.sent_at <= t
       and (r = 'admin' or a.user_id = me
            or (r = 'manager' and a.user_id in (select id from public.users where manager_id = me)))
     group by a.user_id, u.full_name, u.role) x);
end $$;

-- ============ 5) تقرير تحليل العميل ============
-- الواجهة: request_lead_report → supabase.functions.invoke('analyze-lead', { report_id }) → get_lead_report
-- الإيدج فنكشن analyze-lead بتسحب الموقع (المنصة، السوشيال، بيكسلات التتبع، عمر الدومين من RDAP)
-- وتبعت الحقائق لـ Claude. محتاجة ANTHROPIC_API_KEY في أسرار Supabase.
create table if not exists public.lead_reports (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  requested_by uuid references public.users(id),
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  facts jsonb,
  report_md text,
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists idx_lead_reports_lead on public.lead_reports(lead_id, created_at desc);
create index if not exists idx_lead_reports_queued on public.lead_reports(status) where status = 'queued';

alter table public.lead_reports enable row level security;
drop policy if exists lr_read on public.lead_reports;
create policy lr_read on public.lead_reports for select to authenticated using (public.can_view_lead(lead_id));
drop policy if exists lr_admin on public.lead_reports;
create policy lr_admin on public.lead_reports for all to authenticated
  using (public.my_role() = 'admin') with check (public.my_role() = 'admin');

create or replace function public.request_lead_report(p_lead uuid)
 returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := public.acting_uid(); v_id uuid; v_recent record;
begin
  if not public.can_view_lead(p_lead) then raise exception 'مش مسموح لك بالعميل ده'; end if;
  select id, status into v_recent from public.lead_reports
   where lead_id = p_lead and status in ('queued','running') and created_at > now() - interval '5 minutes'
   order by created_at desc limit 1;
  if found then return jsonb_build_object('report_id', v_recent.id, 'status', v_recent.status, 'reused', true); end if;
  insert into public.lead_reports(lead_id, requested_by) values (p_lead, me) returning id into v_id;
  return jsonb_build_object('report_id', v_id, 'status', 'queued', 'reused', false);
end $$;

create or replace function public.get_lead_report(p_lead uuid)
 returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_view_lead(p_lead) then raise exception 'مش مسموح لك بالعميل ده'; end if;
  return (select coalesce(to_jsonb(r), 'null'::jsonb) from (
    select id, status, report_md, facts, error, created_at, finished_at
      from public.lead_reports where lead_id = p_lead order by created_at desc limit 1) r);
end $$;

-- ============ 6) الصلاحيات ============
grant execute on function public.log_contact(uuid,text,text), public.set_contact_replied(uuid,boolean),
  public.set_contact_interested(uuid,boolean), public.set_follow_up(uuid,timestamptz,text),
  public.my_follow_ups(timestamptz,int), public.suggest_follow_up(uuid,int),
  public.contact_funnel(timestamptz,timestamptz), public.request_lead_report(uuid),
  public.get_lead_report(uuid) to authenticated;
revoke execute on function public.notify_due_follow_ups() from anon, authenticated;
