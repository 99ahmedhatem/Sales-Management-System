-- 111 — عمر الدومين لازم يتسأل على الدومين الأساسي، مش على السَب-دومين
--
-- ⚠ الغلط: الطابور (108) كان بيسأل بالاسم الكامل زي ما هو، فـ `store.halaqmap.com`
-- و `academy.hsoub.com` و `prod1.kafaratplus.com` رجعوا من WHOIS «No match for» —
-- والرد **صح**: السَب-دومين مش دومين مسجّل، المسجّل هو `halaqmap.com`. واحنا
-- سجّلنا `not_found` على العميل وكأنها حقيقة عنه.
--
-- الحجم: **1,989 عميل** عندهم سَب-دومين — ٨٪ من كل المواقع في القاعدة. كلهم
-- كانوا هيفضلوا من غير عمر وهم ليهم عمر. والـ141 اللي ظهروا في الفحص دول اللي
-- القارئ كان وصلهم بس وقت الكشف.
--
-- ولولا إن العيّنة اتقرت بالعين ماحدش كان هيلاحظ: الشارة بتسكت على `not_found`،
-- فمافيش غلط باين على الشاشة — مجرد ١٩٨٩ عميل من غير معلومة. **رد سالب على
-- سؤال غلط مش معلومة عن العميل** (نفس درس 095 و100).
--
-- السؤال الصح: «الدومين الأساسي اتسجّل إمتى؟» — وده عمر العميل فعلاً، لأن
-- `store.aircare-co.com` عمره هو عمر `aircare-co.com`.
--
-- واللواحق المزدوجة لازم تتعامل: `shop.attiehmedico.com.sa` دومينه المسجّل
-- `attiehmedico.com.sa` (تلات مقاطع) مش `com.sa` — فاللاحقة المزدوجة قايمة
-- معروفة، لأن قاعدة «آخر مقطعين» بتطلّع `com.sa` وهي مش دومين حد.
--
-- وكمان: **كُشك** (`*.kushk.om` · `*.kushk.io`) منصة متاجر زي سلة وزد — ٢٥ عميل.
-- عمر دومينهم هو عمر كُشك مش العميل، فبيتعلّموا platform_store.

create or replace function public.registrable_domain(p_host text) returns text
language sql immutable parallel safe as $$
  with p as (
    select a, array_length(a, 1) as n from (
      select string_to_array(
        lower(regexp_replace(regexp_replace(coalesce(p_host,''), '^www\.', ''), '/.*$', '')),
        '.') as a
    ) s
  )
  select case
    when n is null or n = 0 then null
    when n <= 2 then array_to_string(a, '.')
    when (a[n-1] || '.' || a[n]) in (
      'com.sa','net.sa','org.sa','edu.sa','gov.sa','med.sa','pub.sa','sch.sa',
      'com.om','co.om','net.om','org.om','edu.om','gov.om',
      'com.ae','net.ae','org.ae','ac.ae','gov.ae','sch.ae',
      'com.eg','net.eg','org.eg','edu.eg','gov.eg',
      'com.bh','net.bh','org.bh','edu.bh','gov.bh',
      'com.kw','net.kw','org.kw','edu.kw','gov.kw',
      'com.qa','net.qa','org.qa','edu.qa','gov.qa',
      'com.jo','com.lb','com.ly','com.ye','com.sd','com.tn','com.sy','com.ps',
      'co.ma','org.ma','ac.ma','co.uk','org.uk','ac.uk','com.tr'
    ) then array_to_string(a[n-2 : n], '.')
    else array_to_string(a[n-1 : n], '.')
  end
  from p
$$;
grant execute on function public.registrable_domain(text) to authenticated, service_role;
revoke execute on function public.registrable_domain(text) from public;

-- اتختبرت على: store.halaqmap.com→halaqmap.com · shop.attiehmedico.com.sa→
-- attiehmedico.com.sa · raf-advanced.sa→raf-advanced.sa · a.b.c.co.uk→c.co.uk

create or replace function public.domain_age_kind(p_host text) returns text
language sql immutable parallel safe as $$
  select case
    when p_host is null or btrim(p_host) = '' then null
    when p_host ~* '(^|\.)salla\.sa(/|$)' or p_host ~* '(^|\.)zid\.store$'
      or p_host ~* '(^|\.)kushk\.(om|io|sa)$'
      or p_host ~* '(^|\.)(salla|zid)\.(sa|store|com)(/|$)' then 'platform'
    when p_host ~* '\.(com|net)$'  then 'whois'
    when p_host ~* '\.(sa|om)$'    then 'ssl'
    else 'rdap'
  end
$$;
grant execute on function public.domain_age_kind(text) to authenticated, service_role;
revoke execute on function public.domain_age_kind(text) from public;

create or replace function public.domain_age_enqueue(p_limit int default 5000)
returns table (queued int, platform_marked int)
language plpgsql security definer set search_path to 'public' as $$
declare n_q int := 0; n_p int := 0;
begin
  if public.my_role() is distinct from 'admin' and current_user <> 'postgres' then
    raise exception 'admin only';
  end if;

  update public.leads
  set domain_note = 'platform_store', domain_registered_at = null, domain_age_source = null,
      domain_checked_at = now(), updated_at = now()
  where website_key is not null
    and public.domain_age_kind(website_key) = 'platform'
    and (domain_checked_at is null or domain_note <> 'platform_store');
  get diagnostics n_p = row_count;

  insert into public.domain_age_queue (lead_id, host, kind)
  select l.id,
         public.registrable_domain(l.website_key),
         public.domain_age_kind(l.website_key)
  from public.leads l
  where l.website_key is not null
    and l.domain_checked_at is null
    and public.registrable_domain(l.website_key) is not null
    and public.domain_age_kind(l.website_key) in ('whois','rdap','ssl')
  order by (l.assigned_to is null) desc, l.created_at desc
  limit greatest(p_limit, 0)
  on conflict (lead_id) do nothing;
  get diagnostics n_q = row_count;

  return query select n_q, n_p;
end $$;
grant execute on function public.domain_age_enqueue(int) to authenticated, service_role;
revoke execute on function public.domain_age_enqueue(int) from public;

-- التصحيح اللي اتشغّل مرة واحدة على الموجود:
--   update public.domain_age_queue q set host = public.registrable_domain(q.host)
--   from public.leads l where l.id = q.lead_id
--     and public.registrable_domain(q.host) is not null
--     and public.registrable_domain(q.host) <> q.host;
--
--   update public.leads l set domain_note = null, domain_checked_at = null
--   where l.domain_note = 'not_found'
--     and public.registrable_domain(split_part(l.website_key,'/',1))
--         <> split_part(regexp_replace(l.website_key,'^www\.',''),'/',1);
--
--   update public.domain_age_queue q set state='queued', attempts=0, claimed_at=null
--   from public.leads l where l.id=q.lead_id and l.domain_checked_at is null
--     and q.state in ('done','failed');
