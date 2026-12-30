-- 127 — جلب حسابات السوشيال من موقع العميل
--
-- أحمد: «ادخل على العملاء اللي موجودة في السستم، تجيب لكل واحد السوشيال
-- ميديا بتاعته تضيفها في السستم — سواء تيك توك أو انستجرام وهكذا».
--
-- الوضع وقت التنفيذ: 38,485 عميل، منهم 9,126 عنده سوشيال و29,359 لأ.
-- من دول 27,567 عنده **موقع** — دول اللي ينفع نقرا حساباتهم من موقعهم.
-- والباقي (1,792) ملوش لا موقع ولا سوشيال، ومحتاج بحث مدفوع (Serper) — مش هنا.
--
-- ⚠ مفيش HTML بيتخزّن. بنقرا الرد من net._http_response ونرميه — عشان المساحة.
--   جدول الطابور نفسه ~4 ميجا لـ 27 ألف صف، وينفع يتشال بعد ما يخلص.
--
-- المعدل: 30 موقع/دقيقة → حوالي 15 ساعة للـ 27 ألف. الكرون بيطفّي نفسه
-- أول ما الطابور يفضى (نفس سلوك social-read).

create table if not exists public.social_find_queue (
  lead_id uuid primary key references public.leads(id) on delete cascade,
  url text not null,
  state text not null default 'queued' check (state in ('queued','sent','done','failed')),
  req_id bigint,
  attempts int not null default 0,
  found int,
  note text,
  sent_at timestamptz,
  queued_at timestamptz not null default now()
);
create index if not exists social_find_queue_state_idx on public.social_find_queue (state, queued_at);

alter table public.social_find_queue enable row level security;
drop policy if exists social_find_queue_super on public.social_find_queue;
create policy social_find_queue_super on public.social_find_queue for select to public
  using ((select public.is_super_admin()));
revoke all on public.social_find_queue from public, anon, authenticated;
grant select on public.social_find_queue to authenticated;

CREATE OR REPLACE FUNCTION public.social_find_tick(p_batch integer DEFAULT 25)
 RETURNS TABLE(harvested integer, filled integer, failed integer, left_in_queue integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'net'
AS $function$
declare n_h int := 0; n_f int := 0; n_x int := 0; n_left int; n_open int; j bigint;
begin
  if public.my_role() is distinct from 'admin' and current_user <> 'postgres' then
    raise exception 'admin only';
  end if;

  create temp table _found on commit drop as
  select q.lead_id, public.socials_from_html(r.content) as s
  from public.social_find_queue q
  join net._http_response r on r.id = q.req_id
  where q.state = 'sent' and r.status_code between 200 and 299;
  get diagnostics n_h = row_count;

  -- الموجود عند العميل عمره ما بيتستبدل (اليمين بيكسب — قاعدة 105)
  -- ⚠ والـ not exists عشان لو الحساب ده بتاع عميل تاني ما يقعش على الفهرس الفريد
  update public.leads l
     set social = f.s || l.social, updated_at = now()
  from _found f
  where l.id = f.lead_id
    and f.s <> '{}'::jsonb
    and (f.s || l.social) <> l.social
    and not exists (
      select 1 from public.leads o
      where o.social_key = public.social_primary(f.s || l.social) and o.id <> l.id);
  get diagnostics n_f = row_count;

  update public.social_find_queue q
     set state = 'done',
         found = (select count(*)::int from jsonb_object_keys(f.s)),
         note  = case when f.s = '{}'::jsonb then 'مفيش حسابات في الصفحة' else 'تمام' end
  from _found f where q.lead_id = f.lead_id;

  update public.social_find_queue q
     set state = case when q.attempts >= 2 then 'failed' else 'queued' end,
         note = 'الموقع رد ' || coalesce(r.status_code::text,'?'),
         req_id = null, sent_at = null
  from net._http_response r
  where r.id = q.req_id and q.state = 'sent' and r.status_code not between 200 and 299;
  get diagnostics n_x = row_count;

  update public.social_find_queue q
     set state = case when q.attempts >= 2 then 'failed' else 'queued' end,
         note = 'الموقع مارجعش', req_id = null
  where q.state = 'sent' and q.sent_at < now() - interval '3 minutes';

  with nxt as (
    select lead_id, url from public.social_find_queue
    where state = 'queued' order by queued_at limit greatest(p_batch, 0)
  ), fired as (
    select n.lead_id, net.http_get(url := n.url, timeout_milliseconds := 10000) as rid from nxt n
  )
  update public.social_find_queue q
     set state = 'sent', req_id = f.rid, sent_at = now(), attempts = q.attempts + 1
  from fired f where q.lead_id = f.lead_id;

  select count(*) filter (where state='queued'), count(*) filter (where state='sent')
    into n_left, n_open from public.social_find_queue;

  if n_left = 0 and n_open = 0 then
    select jobid into j from cron.job where jobname = 'social-find';
    if j is not null then perform cron.alter_job(j, active := false); end if;
  end if;

  return query select n_h, n_f, n_x, n_left;
end $function$
;

CREATE OR REPLACE FUNCTION public.socials_from_html(p_html text)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
AS $function$
declare
  m text[]; u text; h text; plat text; norm text; digits text;
  out_j jsonb := '{}'::jsonb;
  bad text := '(sharer|/share|share\?|/intent|intent/|/dialog|/plugins|/tr\?|/embed|/oauth|/login|/signup|/accounts|/policies|/help|/legal|/privacy|/terms|/p/|/reel|/explore|/hashtag|/search|/watch|shareArticle|/widgets|/badge)';
begin
  if p_html is null or length(p_html) < 50 then return '{}'::jsonb; end if;

  for m in
    select regexp_matches(
      p_html,
      '(https?://(?:[a-z0-9-]+\.)?(instagram\.com|tiktok\.com|facebook\.com|fb\.com|twitter\.com|x\.com|snapchat\.com|linkedin\.com|youtube\.com|youtu\.be|wa\.me|api\.whatsapp\.com)/[^"''<>\s)\\]{1,160})',
      'gi')
  loop
    u := m[1];
    h := lower(m[2]);
    continue when u ~* bad;

    plat := case
      when h = 'instagram.com'                     then 'instagram'
      when h = 'tiktok.com'                        then 'tiktok'
      when h in ('facebook.com','fb.com')          then 'facebook'
      when h in ('twitter.com','x.com')            then 'twitter'
      when h = 'snapchat.com'                      then 'snapchat'
      when h = 'linkedin.com'                      then 'linkedin'
      when h in ('youtube.com','youtu.be')         then 'youtube'
      when h in ('wa.me','api.whatsapp.com')       then 'whatsapp'
      else null end;
    continue when plat is null;
    continue when out_j ? plat;

    -- ⚠ الواتساب لازم يتفحص: رقم بطول غلط = محادثة مع حد تاني
    if plat = 'whatsapp' then
      digits := regexp_replace(u, '\D', '', 'g');
      continue when length(digits) < 9 or length(digits) > 13;
    end if;

    norm := public.social_url(plat, u);
    if norm is not null then
      -- فحص تاني بعد التطبيع، عشان social_url ممكن تغيّر الشكل
      if plat = 'whatsapp' then
        digits := regexp_replace(norm, '\D', '', 'g');
        continue when length(digits) < 9 or length(digits) > 13;
      end if;
      out_j := out_j || jsonb_build_object(plat, norm);
    end if;
  end loop;

  return public.social_clean(out_j);
end $function$
;

revoke all on function public.social_find_tick(integer) from public, anon, authenticated;

-- البذرة: عملاء المساحة الأساسية اللي عندهم موقع ومفيش ليهم سوشيال
-- (المواقع المعروف إنها واقعة بتتستثنى)
insert into public.social_find_queue (lead_id, url)
select l.id, l.website
from public.leads l
where l.workspace_id = (select id from public.workspaces where is_primary)
  and coalesce(l.social_count,0) = 0
  and l.website is not null and btrim(l.website) <> ''
  and coalesce(l.website_status,'') <> 'not_working'
on conflict (lead_id) do nothing;

select cron.schedule('social-find', '* * * * *', 'select public.social_find_tick(30)');

-- ===== ملاحظات التحقق =====
-- اتجربت على ٣٠ موقع حقيقي قبل التشغيل الكامل: ٢٥ ردّوا، ١٤ طلع منهم حسابات.
-- وأول ٧٦ موقع في التشغيل الكامل: ٤٩ طلع منهم حسابات (٦٤٪).
--
-- ⚠⚠ أهم حاجة اتمسكت في التجربة دي: **٢ من ٧ روابط واتساب طلعوا ١٤ رقم
--    بدل ١٢** (wa.me/96655335790500 · wa.me/96655687774300). الرقم ده بيفتح
--    محادثة حد تاني خالص. على 27 ألف موقع كان هيدخل آلاف الأرقام الغلط
--    والمندوب يبعتلهم — نفس الفخ المسجّل في 102/103 بالظبط.
--    الحل: عدد أرقام الواتساب لازم يكون بين ٩ و١٣، **والفحص مرتين**:
--    على الرابط الخام وبعد التطبيع بـ social_url.
--
-- ⚠ فخ في الاختبار نفسه: `socials_from_html` بترفض أي نص أقل من ٥٠ حرف
--   (حارس الصفحة الفاضية). نصوص اختبار قصيرة بترجّع {} فتفتكر الدالة بايظة
--   وهي سليمة. حط حشو في نص الاختبار.
