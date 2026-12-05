-- 071: contact email taken from the client's website + the B2B / B2C mark
--
--   · leads.email             = the contact email found on the client's site
--   · leads.email_source      = 'auto_scraped' (found by the enrichment function) or 'manual'
--   · leads.email_enriched_at = when the site was checked
--   · leads.email_enrich_note = found · found_personal (gmail and the like: weaker for campaigns)
--                               · no_email_on_site · site_unreachable · email_in_use · bad_url
--                               · failed_repeatedly
--   · leads.is_b2b            = true for companies (contracting, law, factories, supply, software,
--                               agencies…), false for shops (B2C)
--
-- How it runs: the Edge Function `enrich-emails` opens the client's site and pulls the contact
-- address (info@ and the like). pg_cron calls `enrich_emails_tick()` every minute in small
-- batches — a big batch makes the worker fall over.
--
-- ⚠ Already applied on Supabase (columns, functions and the enrichment loop are live); this file
-- is the repo's record of them. Safe to run again: every statement is idempotent, EXCEPT part 2,
-- which re-runs the B2B keyword pass (harmless, it only ever sets the flag).
--
-- Depends on: my_role() · leads

-- ---------- 1) the email and segment columns ----------
alter table public.leads
  add column if not exists email                   text,
  add column if not exists email_source            text,
  add column if not exists email_enriched_at       timestamptz,
  add column if not exists email_enrich_claimed_at timestamptz,
  add column if not exists email_enrich_note       text,
  add column if not exists email_enrich_attempts   int not null default 0,
  add column if not exists is_b2b                  boolean;

comment on column public.leads.email is 'إيميل التواصل المستخرج من موقع العميل';
comment on column public.leads.email_enrich_note is 'found | found_personal | no_email_on_site | site_unreachable | email_in_use | bad_url | failed_repeatedly';
comment on column public.leads.is_b2b is 'شركة (مقاولات، محاماة، مصانع، توريد، وكالات…) مش متجر تجزئة';

-- The campaign list = clients with a business email, and the B2B / B2C split.
create index if not exists idx_leads_email       on public.leads(lower(email)) where email is not null;
create index if not exists idx_leads_b2b         on public.leads(is_b2b) where is_b2b = true;
create index if not exists idx_leads_email_claim on public.leads(email_enrich_claimed_at) where email is null;

-- ---------- 2) marking the company segment ----------
-- Keyword pass over the name/company. Salla and Zid shops are excluded: they are retail.
update public.leads set is_b2b = false where is_b2b is null;

update public.leads set is_b2b = true
where (coalesce(name,'') || ' ' || coalesce(company,'')) ~* 'جمله|جملة|بالجمله|بالجملة|wholesale|مصنع|مصانع|factory|توريد|موردين|supplier|مقاولات|معدات|تجهيزات|equipment|حلول|solutions|استشار|consult|محاماة|محاماه|قانوني|law|برمج|software|تقنية|تقنيه|انظمة|أنظمة|systems|وكالة|وكاله|agency|شحن|logistics|خدمات الشركات|للشركات|b2b'
  and website not ilike '%salla.sa%'
  and website not ilike '%zid.store%'
  and website not ilike '%.salla.%';

-- ---------- 3) claiming a batch of sites to check (service_role / the Edge Function only) ----------
-- It counts the attempts: a site that fails 3 times is marked and left alone, so it never loops.
create or replace function public.claim_leads_for_email(p_limit int default 25, p_only_b2b boolean default true)
 returns table(id uuid, website text)
 language plpgsql security definer set search_path = public as $$
begin
  update public.leads
     set email_enriched_at = now(), email_enrich_note = 'failed_repeatedly', email_enrich_claimed_at = null
   where email is null and email_enriched_at is null and email_enrich_attempts >= 3;

  return query
  with picked as (
    select l.id from public.leads l
     where l.email is null
       and l.website is not null
       and l.email_enriched_at is null
       and l.email_enrich_attempts < 3
       and (l.email_enrich_claimed_at is null or l.email_enrich_claimed_at < now() - interval '5 minutes')
       and (not p_only_b2b or l.is_b2b = true)
     order by l.email_enrich_attempts, l.id
     limit greatest(p_limit, 0)
     for update skip locked
  ), claimed as (
    update public.leads l
       set email_enrich_claimed_at = now(), email_enrich_attempts = l.email_enrich_attempts + 1
      from picked p where l.id = p.id
    returning l.id, l.website
  )
  select c.id, c.website from claimed c;
end $$;

-- ---------- 4) saving the addresses that were found ----------
-- An address already used by another client is not duplicated. Free providers are marked found_personal.
create or replace function public.save_enriched_emails(p_rows jsonb)
 returns integer language plpgsql security definer set search_path = public as $$
declare n int := 0; r record; v_email text; v_note text;
begin
  for r in select * from jsonb_to_recordset(p_rows) as x(id uuid, email text, note text) loop
    v_email := lower(nullif(btrim(r.email), ''));
    if v_email is not null and v_email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[a-z]{2,}$' then
      if exists (select 1 from public.leads where lower(email) = v_email and id <> r.id) then
        update public.leads set email_enriched_at = now(), email_enrich_note = 'email_in_use', email_enrich_claimed_at = null
         where id = r.id;
      else
        v_note := case when v_email ~* '@(gmail|hotmail|yahoo|outlook|icloud|live|msn)\.' then 'found_personal' else 'found' end;
        update public.leads
           set email = v_email, email_source = 'auto_scraped', email_enriched_at = now(),
               email_enrich_note = v_note, email_enrich_claimed_at = null, updated_at = now()
         where id = r.id;
        n := n + 1;
      end if;
    else
      update public.leads
         set email_enriched_at = now(),
             email_enrich_note = coalesce(nullif(btrim(r.note), ''), 'no_email_on_site'),
             email_enrich_claimed_at = null
       where id = r.id;
    end if;
  end loop;
  return n;
end $$;

revoke execute on function public.claim_leads_for_email(int, boolean) from anon, authenticated;
revoke execute on function public.save_enriched_emails(jsonb) from anon, authenticated;

-- ---------- 5) kicking off the Edge Function ----------
-- ⚠ Replace <ENRICH_SECRET> with the value in Supabase secrets before running this file.
--   The live function already carries the real secret; never commit it here.
create or replace function public.enrich_emails_tick(p_batch int default 8, p_only_b2b boolean default true)
 returns bigint language plpgsql security definer set search_path = public as $$
declare rid bigint;
begin
  if public.my_role() is distinct from 'admin' and current_user not in ('postgres', 'supabase_admin') then
    raise exception 'Only admin';
  end if;
  select net.http_post(
    url := 'https://zchhqqsagrqyexzpfrms.supabase.co/functions/v1/enrich-emails?batch=' || p_batch
           || case when p_only_b2b then '' else '&all=1' end,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-enrich-secret', '<ENRICH_SECRET>'),
    timeout_milliseconds := 150000
  ) into rid;
  return rid;
end $$;

-- The automatic loop (small batches: a big page knocks the worker over)
-- select cron.schedule('enrich-emails', '* * * * *', $cron$select public.enrich_emails_tick(8, true);$cron$);
-- select cron.alter_job((select jobid from cron.job where jobname = 'enrich-emails'), active := false);  -- to stop it

notify pgrst, 'reload schema';

-- ---------- 6) check ----------
-- select count(*) filter (where is_b2b)                              as b2b,
--        count(*) filter (where is_b2b and email is not null)         as with_email,
--        count(*) filter (where is_b2b and email_enriched_at is null) as remaining
--   from public.leads;
