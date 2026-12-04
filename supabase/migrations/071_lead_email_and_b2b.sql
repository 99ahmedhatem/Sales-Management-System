-- 071: contact email taken from the client's website + the B2B / B2C mark
--
--   · leads.email             = the contact email found on the client's site
--   · leads.email_source      = 'auto_scraped' (found by the enrichment script) or 'manual'
--   · leads.email_enriched_at = when the site was checked
--   · leads.email_enrich_note = found · found_personal (gmail and the like: weaker for campaigns)
--                               · no_email_on_site · site_unreachable · email_in_use
--   · leads.is_b2b            = true for companies (contracting, law, factories, supply, software,
--                               agencies…), false for shops (B2C)
--
-- ⚠ Already applied on Supabase (the columns and the enrichment script are live); this file is the
-- repo's record of them. Safe to run again: every statement is "if not exists".

alter table public.leads add column if not exists email             text;
alter table public.leads add column if not exists email_source      text;
alter table public.leads add column if not exists email_enriched_at timestamptz;
alter table public.leads add column if not exists email_enrich_note text;
alter table public.leads add column if not exists is_b2b            boolean;

-- The campaign list = clients with a business email, and the B2B / B2C split.
create index if not exists leads_email_idx        on public.leads (email) where email is not null;
create index if not exists leads_email_note_idx   on public.leads (email_enrich_note);
create index if not exists leads_is_b2b_idx       on public.leads (is_b2b);

notify pgrst, 'reload schema';

-- check
select
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'leads'
      and column_name in ('email', 'email_source', 'email_enriched_at', 'email_enrich_note', 'is_b2b')) as new_columns, -- 5
  (select count(*) from public.leads where email is not null)                     as with_email,
  (select count(*) from public.leads where email_enrich_note = 'found')           as business_email,
  (select count(*) from public.leads where is_b2b)                                as b2b;
