# Sales Management System — AI Agent Guide

Read this file, then `docs/PRODUCT_SPEC.md` (business rules) and `docs/NEXT_TASKS.md` (what to build next).

Stack: React 19 + Vite + Tailwind v4 + TypeScript · Supabase (Postgres, Auth, Realtime, Storage, Edge Functions) · GitHub → Vercel. Package manager: **pnpm**.

## RULE #1 — the database is the source of truth

Before writing any query or RPC call, open `supabase/migrations/*.sql` and use the **exact** table, column and function names there. **Never invent a column or RPC name.** If something you need doesn't exist, add a new numbered migration file (`009_...sql`) and tell the user to run it. Past bug: the UI queried `deals.sales_user_id` / `meeting_requests.assigned_sales_id` while the live DB had different names, so every screen failed.

Migration order: `supabase-setup.sql` (base) → `000b` → `001_packages` → `004_meetings` → `005_meeting_requests` → `006_deals` → `007_contract_reviews` → `008_money_commissions_payroll` → `009_management_tools` → `010_performance_security` → `011_repair` → `012_users_rls` → `013_leads_counts` → `014_repair_fixes` → `015_lead_status_counts` → `016_audit_everything` → `017_worked_clients_count` → `018_team_performance` → `020_reports_summary` → `021_edit_user` → `022_client_lookup` → `023_target_progress` → `024_lock_anon` → `025_target_progress` → `026_fix_website_unique` → `027_fix_profiles_fk` → `028_distribute_bulk` → `029_distribute_region_fix` → `030_manager_distribute_own` → `031_distribute_exact_log` → `032_auto_distribution` → `033_website_check` → `034_lead_card` → `035_whatsapp_installments_profile` → `036_push_email` → `037_permissions` → `038_lead_card_fixes` → `039_admin_full_access` → `040_seed_packages` → `041_client_comments_columns` → `042_lead_discovery` → `043_discovery_simple` → `044_discovery_fix` → `045_discovery_no_operators` → `046_discovery_any_site` → `047_packages_view` → (048, 049 not in the repo yet) → `050_notification_type_system` → `051_comment_notification_type` → `052_leads_rls_initplan` (already applied) → `053_discovery_nolock_strict` (pasted as "056"; needs pg_cron ≥ 1.5) → `054_approve_discovery_type` → `055_manager_closer_commission` (pasted as "059") → `056_custom_deal_meeting_snapshot` → `057_meeting_requests_snapshot` (pasted as "060") → `058_admin_manager_own_work` (pasted as "061") → `059_fix_admin_closer_and_booked_by_id` → `060_deal_closes_meetings` (pasted as "supabase-062") → (061 reserved for `061_package_manager_access`) → `062_delete_user_releases_leads` (pasted as "066") → `063_delete_leads_without_website` (one-time data cleanup, run step by step; not in RUN_PENDING) → `064_discovery_notes_and_tags` → `065_sales_telesales_role` → `066_fill_missing_phones_skip_duplicates` → `067_one_client_per_website` (run on its own: preview → backup → merge; after it `website_key` is always `site_key(website)`, set by a trigger) → `068_websites_open_home_page` (already applied; every saved website becomes the home page `site_home(website)`, same trigger; new website check category `store_closed`) → `069_repair_dash_urls` (run on its own after 068: PART 1 preview → PART 2; `repair_dash_url()` fixes links whose "-" became "/" (`enjoy/driving.com.sa` → `enjoy-driving.com.sa`), merges a repaired link into an existing client, and the `leads_site_key` trigger now repairs before `site_home`) → `070_contacted_mark` (already applied) → `071_lead_email_and_b2b` (already applied; saved as the repo's record, safe to re-run) → `072_withdraw_leads` (already applied; saved as the repo's record, safe to re-run) → `073_contact_tracking_and_lead_reports` (already applied; saved as the repo's record, safe to re-run) → `074_user_presence` (already applied; saved as the repo's record, safe to re-run) → `075_wire_follow_up_reminders` (already applied; saved as the repo's record, safe to re-run) → `076_distributed_leads_contact_summary` (already applied; safe to re-run) → `077_leads_contact_summary` (already applied; safe to re-run) → `078_search_my_leads_for_reports` (already applied; safe to re-run) → `079_expire_stale_lead_reports` (already applied; safe to re-run) → `102_lead_social` (already applied) → `103_import_leads_social` (already applied) → `104_social_only_leads` (already applied) → `105_import_merges_social_accounts` (already applied) → `113_lead_ads_pixels` (already applied) → `114_quotes` (already applied) → `115_quote_services_seed` (already applied; **بيرجّع نص الخدمات للأصل، فماتشغّلهوش تاني بعد ما أحمد يعدّل من الشاشة**) → `116_repricing_packages` (already applied; تسعيرة ديسمبر ٢٠٢٦ — الكتالوج بقى ست باقات والباقي **اتعطّل مش اتحذف**، ونسخة احتياطية في `packages_backup_20261218`) → `117_user_delete_orphan_refs` (already applied) → `118_workspaces_core` (already applied) → `119_workspaces_reference_data` (already applied) → `120_workspaces_scoped_functions` (already applied) → `121_money_per_workspace_and_currency` (already applied) → `122_money_functions_scoped` (already applied) → `123_lead_access_and_stats_scoped` (already applied) → `124_fx_rates_auto_sync` (already applied) → `125_workspace_isolation_sweep` (already applied) → `126_impersonation_workspace_guard` (already applied) → `127_social_find_from_website` (already applied) (019 is reserved for `019_dedupe_leads`). **The live `get_target_progress_v2` is 025's version (no `kind` column; 023's version is not live).**

**Every database change = a numbered migration file in the repo.** Never run SQL only from a chat / the SQL editor without saving it as the next numbered file in `supabase/migrations/`. If it isn't in the repo, it doesn't exist.

Not in the repo yet: `000b`. Add it to `supabase/migrations/` as soon as you have it. Migrations not run yet on Supabase are collected in `supabase/RUN_PENDING.sql` (currently `032`; 004–028 and 030 are applied; 031 is not in the repo; `029_distribute_region_fix` is kept for reference only — 030 replaces it, never run 029). Add each new migration there and remove it once it has been run.

**SQL in a PR:** any PR that adds SQL must end its description with this exact text, followed by the list: "الملفات الجديدة اللي لازم تتشغّل في Supabase بالترتيب" (the new files to run in Supabase, in order).

## Flow

```
Lead (owned by TELESALES only; never reassigned to sales)
 → telesales: request_meeting(target_lead_id, target_sales_id, request_notes, preferred_meeting_date)
 → telesales / manager "Needs meeting" (RequestMeetingModal): request_meeting(…, target_sales_id = null, …) → status `new`, routed to the requester's manager (manager's request → admin)
 → manager / admin inbox (MeetingRequestsManagement): get_meeting_requests_manage(p_statuses, p_limit, p_offset) → assign_meeting_request(target_request_id, target_sales_id) (sales of his team) → `pending`
 → sales: accept_meeting_request(target_request_id, target_proposed_date) / decline_meeting_request
 → sales: create_deal(target_lead_id, target_package_id, target_price_sar, target_start_date, deal_notes)
          attach_recording(deal, path) · upload contract → attach_contract(deal, path)  (creates a queued review, returns review id)
 → Edge Function review-contract (Claude) → passed | needs_attention | failed
 → admin/manager: approve_deal(target_deal_id, override_reason_text)  (needs review = passed; admin override needs ≥5 words)
 → payments: record_payment → admin confirm_payment
 → revenue: get_month_revenue · payroll: get_payroll
```

Telesales may also close a deal himself (`create_deal` as telesales): `closed_by_user_id` = telesales, `sales_user_id` = null.

Role `sales_telesales` (065, "Sales + Telesales"): one person doing both jobs. Gets leads distributed like telesales, receives meeting requests like sales, closes deals and uploads contracts. A deal on their own lead = telesales deal (`sales_user_id` null, `closer_telesales`); a lead reached through a meeting = sales deal (`closer_sales`); `lead_telesales` when someone else closes their lead. Default permissions = sales + telesales. Whenever code checks `role === 'sales'` or `'telesales'`, decide whether `sales_telesales` belongs too.

Admin and manager work too (058, pasted as "061"; 059 fixes `closer_admin` + `meetings.booked_by_id`): `request_meeting` host can be sales, manager or admin (even himself); `accept_/decline_meeting_request` by whoever the request is assigned to (admin: any); `create_deal` / `create_custom_deal` for a manager on his + his team's clients, admin on any. Pages: "My Queue" (`myqueue` → `TelesalesDashboard role=…`) and "My Meetings" (`mymeetings` → `SalesDashboard role=…`). Never assume a deal/meeting participant is sales or telesales: show the user's name (`closed_by_user_id` = closer, `telesales_user_id` = client owner). Lists for admin/manager use `useScopeFilter()` (`src/components/shared/ScopeFilter.tsx`).

Distribution / attendance / meeting link (SQL **not in the repo yet** — save it as the next numbered file): recipients of `assign_leads(p_lead_ids, p_assignee)`, `distribute_leads_evenly`, `distribute_unassigned_leads`, `reassign_user_leads`, `set_auto_distribution` can be telesales, manager or admin (manager: himself + his team). `meetings.attended_at, attended_by` via `mark_meeting_attended(target_meeting_id, p_attended)`; `meetings.meeting_link, link_sent_at` via `set_meeting_link(target_meeting_id, p_link, p_mark_sent)`. Meeting lifecycle: **Upcoming** = `attended_at is null` and outcome `Scheduled|Rescheduled` (`UPCOMING_OUTCOMES`); **All meetings** = everything (archive). "Meeting done" = `mark_meeting_attended(…, true)` → leaves Upcoming; then "+ New Deal" in All meetings; creating a deal marks the lead's open meetings `Deal Closed – Won` + attended (060 trigger). My Meetings scope: sales = host, telesales = host or booker, manager = self + team, admin = all. UI in `src/components/shared/MeetingActions.tsx` (attendance, link field, WhatsApp link button, outcome buttons, `formatMeetingDate`).

## Key tables (see migrations for full columns)

- `deals`: `lead_id, package_id, sales_user_id, telesales_user_id, closed_by_user_id, price_sar (closing price), list_price_sar, min_price_sar, below_min_price, start_date, end_date, recording_path, contract_path, status (draft|contract_uploaded|pending_approval|approved|active|cancelled), approved_by, approved_at, fx_at_approval`
  - `deals.commission_percent`, `deals.commission_sar` (011): a cache kept up to date automatically by the DB. **Read-only** — never write them from the client.
- `users.commission_percent` (011): kept in sync with `user_commission_rates.closer_percent`.
- `meeting_requests`: `lead_id, requested_by, assigned_sales_id, notes, preferred_date, status (new|pending|accepted|declined|cancelled)` — `assigned_sales_id` is null while `new`. **The SQL for `new` / `get_meeting_requests_manage` / `assign_meeting_request` is live but not in the repo yet: save it as the next numbered migration.**
- `meetings`: `lead_id, booked_by, assigned_sales_id, proposed_date, telesales_notes, outcome` + snapshot (056) `lead_name, lead_phone, client_code, lead_website` (also on `meeting_requests`; filled/synced by triggers). Sales can't read the telesales lead (RLS), so meeting/request screens read the snapshot, never a `leads` join.
- Custom service deal (056): `create_custom_deal(target_lead_id, custom_service_name, custom_duration_months, target_price_sar, target_start_date, deal_notes)`; `deals.package_id` is null, `package_name` = service name, `list_price_sar` = price, `min_price_sar` = 0. Always show `deals.package_name`; never assume `package_id` or join `packages`.
- `packages`: `name, description, features text[], duration_months, price_sar, min_price_sar, is_active`
- `contract_reviews`: `deal_id, contract_paths[], status, extracted, mismatches, summary`
- Money (008): `payments`, `exchange_rates`, `user_commission_rates`, `deal_commissions`, `app_settings`; views `deal_balances`, `monthly_revenue`, `monthly_revenue_by_sales`, `upcoming_renewals`.

## Money rules

- Base currency SAR; display SAR (ريال) and EGP (جنيه). Never hardcode a rate or `AED`.
- Each payment keeps its own `sar_to_egp`; `amount_sar/amount_egp` are generated. Revenue = **confirmed** payments only.
- Current rate: `current_sar_to_egp()` (admin adds rows to `exchange_rates`, never edits old ones).

## Commission & salary rules

`user_commission_rates` per user: `closer_percent` (when he closes — sales, telesales or a manager; `deal_commissions.role_in_deal` = `closer_sales|closer_telesales|closer_manager`, 055), `lead_percent` (telesales whose lead a sales closed), `manager_percent` (what this user's manager earns from this user's deals), `base_salary` + `base_currency`.

- Percentages are **snapshotted into `deal_commissions` automatically when a deal becomes `approved`** (DB trigger). Changing rates later doesn't touch old deals.
- Admin override for one deal: `set_deal_commission(p_deal_id, p_user_id, p_role_in_deal, p_percent, p_source_user_id)`.
- Salary = base + commissions → **`get_payroll(p_month)`** and `get_commission_lines(p_user_id, p_month)`. Never compute in the client. Cancelled deals drop out automatically (`cancel_deal`, admin).
- Team performance / my earnings (018): `get_team_performance(p_from date, p_to date)` (nulls = all time; admin all, manager self + team, others self). Admin edits salary and rates with `admin_set_user_pay(p_user_id, p_base_salary, p_base_currency, p_closer_percent, p_lead_percent, p_manager_percent)`; `admin-create-user` also accepts `base_salary, base_currency, commission_percent, lead_percent, manager_percent`.
- Edit user (021, admin): read with `admin_get_user_pay(p_user_id)` → `user_id, full_name, email, role, status, manager_id, base_salary, base_currency, closer_percent, lead_percent, manager_percent, team_members`; save with `admin_update_user(p_user_id, p_full_name, p_role, p_set_manager, p_manager_id, p_status, p_base_salary, p_base_currency, p_closer_percent, p_lead_percent, p_manager_percent)` (null = unchanged; send `p_set_manager: true` to change or clear the manager). Never update `users.role/manager_id/status/commission_percent` directly from the client.
- New Deal client lookup (022): `lookup_client_for_deal(p_code)` accepts `client_code`, `customer_number` or a phone (last 9 digits, `phone_last9()`), applies the same access rules as `create_deal`, and returns `lead_id, name, phone, client_code, customer_number, status, owner_name, open_deal_status, reason`. Display/early check only; `create_deal` still enforces access.
- Targets (025, live): `get_target_progress_v2(p_month)` → rows `user_id, full_name, role, manager_id, team_size, calls/meetings/deals_done, revenue_sar, collected_sar, calls/meetings/deals/revenue_target(_sar), calls/meetings/deals/revenue_pct`. No `kind` column: a row with `role = 'manager'` is that manager's whole-team total (distinct deals). Admin sees all, a manager sees their team total + their members, others themselves. Admin sets targets with `admin_set_target(p_user_id, p_month, p_calls, p_meetings, p_deals, p_revenue_sar)`; a manager's target is for the whole team.
- Bulk distribution (030, admin or manager): `count_unassigned_leads(p_country, p_quality)` → bigint; `distribute_unassigned_leads(p_user_ids, p_limit, p_country, p_quality, p_max_per_user)` → rows `user_id, assigned_count`. Admin: unassigned leads → any active telesales. Manager: leads assigned to the manager → active telesales of their team. Country = `leads.region`.
- Auto distribution (032, admin): `get_auto_distribution()` → one row `enabled, user_ids uuid[], max_open int|null, waiting bigint` (waiting = all unassigned leads); `set_auto_distribution(p_enabled, p_user_ids, p_max_open)` → `'saved'`; `run_auto_distribution(p_limit default 5000)` → int distributed (admin or cron; only unassigned leads with status `New`, to the least-loaded participant under `max_open`); `run_daily_jobs()` → rows `job, affected` (`auto_distribution`, `followup_reminders`, `renewal_reminders`). Settings live in `app_settings` keys `auto_distribute_enabled/_users/_max_open`.
- `app_settings.commission_basis`: `deal_value` (default; month of `approved_at`) or `collected`.

## Writes go through RPCs only

No direct insert/update on `deals, payments, meetings, meeting_requests, deal_commissions, contract_reviews`. RPCs: `request_meeting, accept_meeting_request, decline_meeting_request, cancel_meeting_request, reassign_meeting_request, update_meeting_outcome, create_deal, attach_recording, attach_contract, request_contract_review, approve_deal, cancel_deal, record_payment, confirm_payment, set_deal_commission`. (Admin may write directly to `user_commission_rates`, `exchange_rates`, `app_settings`, `packages`.)

Admin user tools: `list_email_confirmations()`, `set_user_email_confirmed(target_user_id, should_confirm)`, `fill_missing_phones(rows jsonb)`. New users are created only through the Edge Function `admin-create-user` (checks `my_role() = 'admin'`, uses `auth.admin.createUser` with the service role inside the function). Never call `supabase.auth.signUp` from the admin screen — it replaces the admin's session.

## Storage

Private buckets `contracts`, `recordings`, `receipts`. Path = `<deal_id>/<filename>`. Show with `createSignedUrl`.

## Security

- Anthropic key only in Supabase secrets (`ANTHROPIC_API_KEY`, `CLAUDE_MODEL`) for the Edge Function. Never in the frontend, never `VITE_`, never committed. Never `service_role` in client code.
- RLS is the security layer; client role checks are UX only. A user must never see another user's deals, payments, commissions or salary (managers: their team).

## UI conventions

Dark theme, accent `#dfff03`. Reuse `src/components/ui.tsx`. Page routing = `page` string in `AppShell.tsx` + `App.tsx`. Show RPC error messages to the user. Paginate lists. Format money with `Intl.NumberFormat(..., {style:'currency', currency:'SAR'|'EGP'})`.

## Definition of done

`pnpm build` and `pnpm exec tsc --noEmit` pass · tested as admin, manager, sales, telesales · no invented columns · no mock data / `AED` / hardcoded rates or percentages · new SQL saved as a numbered migration.

## Do not

Reassign leads to sales · mark money received before `confirm_payment` · compute commissions in the client · skip or auto-pass the AI review · put files in public buckets.

## ⚠ Outbound WhatsApp: the account was banned on 2026-12-09. Read this before sending anything

**What happened.** 30 opening messages went out from one WhatsApp Business account to 30 numbers
that had never been contacted, in **11 minutes** — roughly one every 22 seconds. At message 30 the
web session dropped to the QR screen, and the account was banned. 29 of the 30 had been sent.

**The wording was not the problem, and varying it did not help.** Every one of the 30 greetings was
written differently (السلام عليكم / هلا والله / مساك الله بالخير / طاب مساكم …). The ban came anyway.
So "change the wording so we don't get banned" is a false sense of safety: what WhatsApp reacts to is
**rate, and the share of recipients who have never written to you**, not how similar the text is.

Earlier the same day, ~23 messages spread across several hours from the same account caused nothing.
The difference was pace, not content.

**Rules for any future outbound run:**

1. **At most one new number every 3–4 minutes**, and **at most ~20–25 new numbers in a day** from one
   account. 30 in 11 minutes is roughly 15× too fast.
2. **Never send a second opener while the first is unanswered** on more than a handful of chats at
   once. A cold account's safest pattern is a slow trickle with real replies in between.
3. **A WhatsApp Web session that logs itself out mid-batch is a ban signal, not a glitch.** Stop.
   Do not re-scan the QR and keep going — that confirms the pattern to WhatsApp and risks the number.
4. **Warm the account with inbound first** where possible: replying to people who wrote to us carries
   no risk, and an account with two-way traffic tolerates far more outbound than a one-way one.
5. **Sending and recording are different facts.** We log `contact_attempts` as each message is sent,
   but a ban can stop delivery while the UI still shows the message as sent. After any interrupted
   run, re-open the chats and check the ticks before trusting `contacted_at` for those leads.
6. If the volume is actually needed, it belongs on the **WhatsApp Business API with approved
   templates**, not on a personal/web session. A web session is for conversations, not campaigns.

## Incoming lead data: screen out competitors before accepting it

Any new batch of leads (Excel import, Google-Search scrape, a sheet Ahmed sends) gets screened for
**marketing / advertising / web agencies** before it lands in `leads`. They sell what Intillaq sells,
so a rep calling one is wasted time. Report the count and archive them; never leave them in the pile.

⚠ **Do not judge by `leads.name`.** For Google-sourced rows that field is the *page title*, not the
company. It is wrong in both directions: a jewellery shop came through as «متجر رفيف تسويق اونلاين»
(a real prospect) and a bicycle shop sat on `rayatmarketing.com` (an agency). The domain is the stable
identity; the page itself is the evidence.

The screen that was validated on 24,944 leads (Dec 2026):

1. Shortlist by keyword on name + domain — Arabic (تسويق، دعاية، وكالة، سيو، تصميم مواقع، سوشيال،
   هوية بصرية) and English (seo, marketing, digital, agency, media, brand, creative, solutions).
2. **Fetch every shortlisted homepage and read it.** `pg_net` is installed, so this runs from SQL with
   nothing deployed: `net.http_get(url := 'https://'||host, timeout_milliseconds := 8000)`, wait ~45s,
   then harvest `net._http_response` (its rows expire after hours — copy the bodies to a table at once).
3. Count how many of these ten *service-offering* signals the page carries: تحسين محركات البحث · سيو ·
   تسويق إلكتروني/رقمي · إدارة سوشيال · حملات إعلانية · تصميم مواقع كخدمة · هوية بصرية · كتابة محتوى ·
   دعاية وإعلان · باقات/عرض سعر.
4. **Three signals or more = competitor.** Two is not enough and the reason is measured, not guessed:
   74 of the 101 two-signal sites carried the identical pair `سيو · حملات إعلانية`, which is an ads
   script plus an SEO plugin on an ordinary store — one of them was a sweet shop.

Removal means **archive, never delete**: copy the whole row into `leads_archive_competitor` (same
pattern as `leads_archive_unreachable` / `leads_archive_no_phone`) with `evidence` and `evidence_hits`,
then delete from `leads`. Check `meetings` / `contracts` / `lead_reports` first and say so if any exist.

### ⚠ The `competitor-screen` cron is OFF on purpose — do not re-enable it as-is

It is stopped with ~22,900 leads left in `competitor_queue` as `queued, strict = true`.
That is a deliberate halt, not a bug: screening the *whole* base auto-archived real
prospects. Of a verified sample of five, `pajill.com` was an events-and-exhibitions
company and `fatemahbusines.com` an online store — both legitimate leads.

The ten signals cannot tell a company that **sells** marketing from one that **markets
itself**. An events organiser writes about هوية بصرية and حملات إعلانية because it runs
them for its own events. Among keyword-shortlisted leads the name or domain corroborated,
so precision was ~96% (256 of 260). Across the whole base there is no such corroboration,
and raising the bar from 3 signals to 5 did not fix it — the problem is that the signals
are not discriminating for that population, not that the count was too low.

So: the trigger-driven screen on **newly imported** leads stays on and is trusted. A sweep
across the existing base must surface candidates for human review rather than archive them.

Migration 093 split the two, after stopping one silently stopped the other: both ran on the
same cron job, so disabling the sweep also disabled screening of new imports — new leads sat
in `competitor_queue` unread and nobody noticed. The cron now calls
`competitor_screen_tick(60, false)`, which touches only `strict = false` rows; the sweep's
rows are scored into state `review` and are never auto-archived. A single job serving two
purposes is the trap here: turning off one turns off the other in silence.

### ⚠ "Not screened" must never be recorded as "clean" (migration 095)

A competitor (`cliks.com.sa`, a Riyadh digital-marketing agency) reached a WhatsApp batch that
was ready to send. It had not slipped past the filter — the filter had never read it. Three
separate paths all ended in `state = 'clear'`:

1. **Fetch timed out** (site did not answer in 3 minutes) → the old code wrote
   `state='clear', hit_count=-1`. 2,043 leads were marked clean without ever being read.
2. **HTTP 200 with an empty body.** `cliks.com.sa` returns 619 bytes; the page is built by
   JavaScript. Zero signals matched because there was no text, not because the site was clean.
3. **Scored while the bar was temporarily 5.** 45 rows screened in a 16-minute window on
   2026-12-08 kept the verdict after the bar went back to 3, and were never re-scored.
   Among them `curioo.om`, `visiontechnology.om`, `hullaa.om` — all clear agencies.

095 fixes all three: a `competitor_queue.attempts` column with 3 retries before giving up,
`clen < 2000 and hit_count = 0` → `review`, timeout → `review` (never `clear`).

**The general rule: a state that no screen displays is a silent dropbox, not a state.**
`review` existed since 093 and nothing in the UI listed it, so routing rows there would have
repeated the same failure one level down. 095 therefore also adds `competitor_review_list()`,
`competitor_review_resolve(lead, is_competitor)` and the "محتاج مراجعة" tab in
`AdminCompetitors.tsx`. Before adding any new queue state, add the screen that shows it.

### ⚠ A page that answers is not a page that was read (migration 100, and the same bug in `analyze-lead`)

A client replied that her report was wrong: it said her store had **no social accounts except
WhatsApp**, and her site shows Instagram and TikTok. All three reports sent that morning carried
the same claim, and all three were wrong — one of them also said `internal_links = 0` for a page
that has **187**.

Salla and Zid serve a **shell**: enough markup and words to look like a page, with the footer,
social icons, reviews, internal links and most text assembled in the browser. The 073 guard
(`no title and under 60 words → page_unreadable`) only catches a page that is empty; it never
fires on a shell. The evidence was already sitting in the saved facts: `third_party_examples`
listed **`enable-javascript.com`**, the link Salla puts in its "please enable JavaScript" notice.
We were reading, and reporting on, that notice.

Measured on live responses: the median page in the screening queue has **20 visible words** after
`<script>` and `<style>` are stripped; one was 700 KB of markup carrying **15 words**. So "we
fetched 200 OK" says nothing about whether anything was read.

Two fixes, same idea in both places:
- `analyze-lead` sets `facts.render_limited` when the no-JS marker is present or
  `internal_links <= 3`, the prompt then forbids calling **anything** DOM-read missing, and
  `reportPdf.ts` drops those tables and prints why. The old prompt line — *a missing social link
  "is a real gap you can state with confidence"* — is gone; it was the instruction that produced
  the sentence the client objected to.
- `competitor_screen_tick` judged readability by **byte length** (`clen < 2000`). A JS-rendered
  agency site is far bigger than that and scores zero signals, so it was filed `clear` and sent to
  a rep. 100 counts **visible words** instead (under 40, or the no-JS marker → `review`) and
  re-queues the 284 keyword-shortlisted leads that had been cleared on zero signals.

**The rule: absence of evidence is not evidence of absence.** Never write "the client doesn't have
X" from a reading that may not have seen X — write "not visible in our reading", or say nothing.
The client is looking at their own site while they read the report; one wrong "missing" burns the
whole document and the person who sent it.

**And a prompt ban does not hold — take the numbers away instead.** The first fix told the model,
in bold, not to mention social accounts, reviews, internal links or images when `render_limited`
is set. Re-tested on Pro Loot: the report still said "5 images without alt text" and "7
render-blocking stylesheets". A number that is in the prompt gets used sooner or later, however
the instruction is worded. So `promptFacts` now *removes* those fields when the flag is set —
`seo` keeps only what came from the response headers and `<head>`, `speed` keeps ttfb, size,
compression and server, `trust`/`social` are dropped, and each inner page is reduced to its url
and status. The prompt went from ~8 KB to 4.7 KB, so the call is also cheaper and faster.

How it was verified, and how to verify the next change like it: generate the report from the
system for a store whose truth is known, then read the same page in a real browser (scroll to the
footer — Pro Loot's social links only attach after scrolling) and compare field by field. Three
rounds were needed; `tsc` and a clean build caught none of it.

### ⚠ حسابات السوشيال: الغلط في الاتجاهين بيتكلف عميل (analyze-lead v27)

فحص `socialLinks` على موقع حقيقي طلّع غلطتين متضادتين، والاتنين بيحرقوا التقرير:

1. **حساب موجود وماشفناه.** سناب شات بقى `snapchat.com/@user`، والنمط كان بيدوّر
   على `snapchat.com/add/user` بس. فعلى raf-advanced.sa السستم قرا ٣ حسابات والموقع
   فيه ٤ — نفس نوع الغلط اللي خلّى عميلة ترد «عندنا سوشل ميديا موجودة بالموقع».
2. **زرار مشاركة اتحسب حساب.** `facebook.com/sharer/sharer.php` و `twitter.com/intent/tweet`
   كانوا بيطابقوا الأنماط، وكمان `facebook.com/tr?id=` (بكسل ميتا). فأي موقع فيه
   أزرار شير كان التقرير ينسب له حسابات فيسبوك وتويتر مش عنده.

الحل: كل نمط بقى له مجموعة التقاط لاسم المستخدم، وقايمة `notAnAccount`
(sharer · share · intent · dialog · plugins · tr · embed · إلخ) تترفض، **واللف على كل
المطابقات مش أول واحدة** — لأن زرار الشير غالبًا فوق والحساب الحقيقي في الفوتر.
المنطق متختبر على ست حالات قبل النشر (منها «أزرار شير بس» المفروض ترجّع فاضي،
و«شير + حساب حقيقي بعده» المفروض ترجّع الحقيقي).

وكمان: `h.includes('woocommerce')` كان بيرجّع `WooCommerce` لوحدها، فموقع تطوير
عقاري بيطلع له تقرير يقول «منصتكم WooCommerce» وهو مابيبيعش أونلاين — صح
تقنيًا وغريب للعميل. بقى `WordPress + WooCommerce`.

⚠ **نسخة الـ Edge Function المنشورة تعليقاتها مختصرة عن اللي في الريبو** — نداء النشر
لازم يشيل الملف كله نصًا في نداء واحد، والملف بقى أكبر من حد النداء. المنطق
والنصوص والبرومبت متطابقين حرفًا بحرف؛ الفرق في التعليقات بس. **الريبو هو السجل** —
لو قريت الفنكشن من Supabase ولقيتها أقل شرحًا، ده السبب، وماتبنيش نسخة جديدة
من المنشورة — ابني من `supabase/functions/analyze-lead/index.ts`.

### ⚠ أي رابط مكتوب كامل كان يتحسب خارجي — والحارس الجديد بنى عليه (analyze-lead v26)

`seoSignals` كان بيعدّ الروابط كده:

```ts
if (/^https?:\/\//i.test(href)) external++   // أي رابط كامل = خارجي
else internal++
```

يعني `https://raf-advanced.sa/about` على موقع raf-advanced.sa كان **خارجي**. ووردبرس
وسلة وأغلب المنصات بتكتب روابطها كاملة، فالنتيجة كانت `internal_links = 0`
لمواقع عندها عشرات الروابط — وده نفس الرقم اللي اتبعت لعميل في تقرير برو لوت
(«الروابط الداخلية = 0» وهو عنده ١٨٧). اتقاس على raf-advanced.sa: السستم قرا صفر،
والمتصفح قرا ٣٨ رابط داخلي و٩ خارجية.

**والأخطر إن الإصلاح اللي فوق بنى على الرقم الغلط.** حارس `render_limited` بيشتغل لما
`internal_links <= 3`، فكل موقع بيكتب روابطه كاملة كان يتسجّل «قراءة ناقصة» غلط،
والتقرير يسكت عن نص محتواه على موقع كنا قادرين نقراه. موقع ووردبرس بيتبني
على السيرفر واتسجّل على إنه قشرة جافاسكربت. **القاعدة: قبل ما تبني حارس على رقم،
قيس الرقم نفسه في متصفح حقيقي أولاً** — حارس مبني على قياس مكسور بيوسّع المشكلة
مش بيقفلها.

العد بقى بمقارنة الـ host: `seoSignals(html, pageHost)`، والـ subdomain يتحسب داخلي.

**والتقرير بقى أخف في نفس النشرة** (ثلاث حجات كانت شغل زيادة ماحد بيقراه):
- `robots.txt` و `sitemap.xml` كانوا بيتجلبوا **مرتين** كل واحد: `headOk` في الدفعة الأولى
  عشان «موجود ولا لأ»، وكاملين في الدفعة التانية. الأولانين اتشالو والوجود بيتحسب
  من التانية (`headOk` اتشالت من الملف خالص).
- لو `render_limited` شغّال، التلات صفحات الداخلية **ماتتجلبش خالص**: هي هتيجي قشرة
  بردو، و`promptFacts` بترمي قراءتها والـ PDF بيسكت عنها.
- `socialLinks` كان بيتندهله مرتين على نفس الـ HTML.

يعني موقع قشرة نزل من ~١٠ طلبات لـ ٥، وموقع عادي من ١٠ لـ ٨.

### ⚠ A new sheet is screened only if it reaches the front of the queue (migration 099)

The import trigger and the cron were both running, and a newly imported sheet would still have
gone unscreened for **9½ hours**: the batch was picked with `order by queued_at` alone, and the
base sweep had 23,000 rows sitting in front of it at 40/minute. Reps could have started calling
those leads before the filter read a single one of their sites.

099 orders the batch by `strict, queued_at`, so non-strict rows — the new imports — always go
first and the sweep takes what is left of the 40.

**The general rule: "the trigger fires and the cron runs" does not mean new data is screened.**
Check that it reaches its turn, not only that it entered the queue.

**Before any outbound batch, re-read the screen's own coverage**, not just its verdicts:
`select state, count(*) from competitor_queue group by 1`. At the time of the incident only
18% of the base had been screened at all, which no per-lead check would have revealed.

## عميل من غير موقع: حسابات السوشيال (102، 103)

شيتات فيها أرقام وحسابات سوشيال وملهمش موقع إلكتروني خالص. قبل كده الموقع
كان الطريقة الوحيدة نوصل للعميل أونلاين.

- `leads.social` jsonb (مفاتيح: instagram · snapchat · tiktok · twitter — والقيد بيسمح
  بتمانية عشان الزيادة تبقى تعديل واجهة بس) + `leads.social_count` عمود محسوب.
  فهرس GIN على `social` وفهرس جزئي على `social_count > 0`.
- **كل التطبيع في الداتابيز**: `social_url(platform, raw)` بياخد رابط أو @معرف أو
  معرف لوحده وبيرجّع رابط واحد قياسي (أو null). الواجهة **مابتطبّعش** — عشان
  الاستيراد من الشيت والتعديل من الشاشة يطلّعوا **نفس** الرابط بالظبط.
  `social_clean(jsonb)` بيمرّر كائن كامل وبيرمي أي حاجة مرفوضة.
- الكتابة: `set_lead_social(p_lead_id, p_social)` بـ `can_edit_lead` (أدمن · مدير لفريقه ·
  تيليسيلز لعملائه). السيلز يشوف ومايعدلش.
- القراءة لشاشات السيلز: `leads_social(p_lead_ids)` (بتطبّق `can_view_lead` لكل صف) —
  نفس حل 077، لأن شاشات السيلز بتقرا سنابشوت الاجتماعات ومابتقدرش تعمل select
  على `leads`. الهوك: `useLeadSocial(leadIds)`.
  `get_lead_card` بيبني أعمدته بإيده ومابيرجّعش السوشيال، فالكارت بينده الـ RPC بنفسه.
- الواجهة: `src/components/shared/LeadSocial.tsx` (`SocialCell`، `SocialEditModal`،
  `SOCIAL_FILTER_OPTIONS`، `applySocialFilter`، `SOCIAL_COLUMNS`). موجودة عند: الأدمن،
  المدير، التيليسيلز (ومنه «طابوري» للأدمن و`sales_telesales`)، السيلز (عرض بس)،
  وكارت العميل.
- الفلتر **في الداتابيز**: «عنده سوشيال» · «مفيش» · «سوشيال من غير موقع» · فلتر
  لكل منصة (`social->>key is not null`).
- الاستيراد: `smartImport` بقى فيه أربعة حقول منصات بأسماء أعمدة عربية
  وإنجليزية، و`import_leads` بياخد `social` لكل صف.

### ⚠ تلات فخاخ اتمسكوا بالاختبار قبل أي استخدام — ودول سبب الاختبار أصلاً

1. **`twitter.com/intent/tweet` طلع `x.com/tent`.** قايمة مسارات المنصة اللي بتتشال
   (`add|u|c|channel|company|in|profile.php`) مكانتش مربوطة بحدود مقطع، فـ `in`
   (بتاعة لينكدإن) أكلت أول «**in**tent». السلاش بعد المقطع بقى واجب.
2. **واتساب `0500000000` طلع `wa.me/0500000000`** — رابط بيفتح محادثة حد تاني خالص.
   الرقم من غير كود دولة بيترفض: 05 سعودي و٠١ مصري والشيت مابيقولش، والتخمين هنا غلط.
3. **`SNIFF.website` كان بيطابق `instagram.com/x` كموقع العميل.** شيت فيه عمود
   انستقرام وملوش عمود موقع كان ممكن يخزن instagram.com/x كموقع، وبعدها
   `analyze-lead` يحلل موقع إنستقرام ويبعت التقرير للعميل. بقى فيه `SOCIAL_HOST`
   بيستبعدهم — **وبحدود نمط في الأول**، لأن `x.com` من غير حد بتطابق جوة
   **box.com** وترفض موقع حقيقي.

وحفرة رابعة من نوع تاني: `import_leads` بيتخطى أي صف رقمه موجود، فشيت فيه
عملاء موجودين كانت حساباتهم هتترمي في صمت. 103 زوّد خطوة تالتة: العميل
الموجود اللي **مفيش عنده سوشيال خالص** بياخد اللي في الشيت (بيملا الفاضي بس،
عمره ما بيستبدل)، والرد بقى فيه `social_filled` وشاشة الاستيراد بتعرضه.

### ⚠ عميل هويته الوحيدة حساب سوشيال (104) — والشيت اللي كشف ده

شيت «بائعين سوشيال من غير متجر» (ديسمبر ٢٠٢٦) ماكانش فيه أعمدة سوشيال خالص.
رابط التيك توك/الإنستقرام كان جوة عمود اسمه **«الموقع»** (٢٢٢ تيك توك · ٢٨ إنستقرام)،
و**١١٦ من ٢٥٠ صف ملهمش رقم تليفون خالص**. تلات حاجات طلعوا منه:

1. **عمود «الموقع» فيه سوشيال كان هيتشال بالكامل.** بعد ما `SNIFF.website` بقت
   ترفض روابط السوشيال، قاعدة «عمود اتمسك بالاسم ومحتواه مش مطابق → اشيله»
   كانت هترمي العمود والـ ٢٥٠ حساب معاه. الـ keep بتاع `website` بقى يقبل
   روابط السوشيال كمان، و`buildImportRows` بيوجّهها للمنصة الصح وبيسيب `website` فاضي.
   **القاعدة: أي فلتر بتضيفه على القراءة، شوف هو بيرمي إيه مش بس بيمنع إيه.**
2. **العميل من غير رقم.** `import_leads` كان يرفضه لأن الرقم هو مفتاح منع التكرار،
   فنص الشيت كان هيروح. 104 خلّى **الحساب نفسه مفتاح التكرار**:
   `leads.social_key` عمود محسوب (`social_primary` — أول منصة موجودة بترتيب ثابت)
   عليه فهرس فريد جزئي، والإدخال بقى `where phone is not null or social <> '{}'`.
   ⚠ ترتيب المنصات مكرر في الواجهة (`SOCIAL_PRIORITY`) عشان منع التكرار جوة الشيت
   نفسه — **لو اتغيّر في مكان لازم يتغيّر في التاني**.
   و`set_lead_social` بيرد برسالة عربية واضحة فيها كود العميل التاني بدل خطأ unique index.
3. **الاسم كان نص البايو** (متوسط ٤٣ حرف). العميل اللي ملوش موقع بقى اسمه
   `@المعرف` والبايو بينزل الملاحظات (ومابيتكررش لو هو أصلاً جواها).

التحقق: `buildImportRows` اتشغّل على الشيت الحقيقي من غير ما يلمس الداتابيز →
٢٥٠ صف جاهز، صفر مرفوض، ٢٥٠ فيهم حساب، صفر فيهم موقع. **أي تعديل على الاستيراد
يتجرّب كده الأول** — أرخص من إن شيت يدخل غلط ويتشال بعد كده.

### جلب الحسابات من موقع العميل (127)

أحمد: «تجيب لكل واحد السوشيال ميديا بتاعته تضيفها في السستم».
27,567 عميل عنده موقع ومفيش ليه سوشيال → `social_find_queue` +
`social_find_tick(30)` كل دقيقة، و`socials_from_html(html)` بتستخرج.
الكرون `social-find` بيطفّي نفسه أول ما الطابور يفضى.

- **مفيش HTML بيتخزّن** — بنقرا من `net._http_response` ونرمي. الطابور نفسه
  ~4 ميجا وينفع يتشال بعد ما يخلص.
- الدمج `f.s || l.social` — الموجود عند العميل عمره ما بيتستبدل (قاعدة 105)،
  ومعاه `not exists` على `social_primary` عشان ما يقعش على الفهرس الفريد.
- نسبة النجاح المقاسة: **٦٤٪** من المواقع اللي بترد بيطلع منها حساب واحد
  على الأقل.
- الـ 1,792 عميل اللي ملوش لا موقع ولا سوشيال محتاجين بحث مدفوع — مش هنا.

#### ⚠⚠ رقم واتساب بطول غلط = محادثة مع حد تاني

في عيّنة ٣٠ موقع، **٢ من ٧ روابط واتساب طلعوا ١٤ رقم بدل ١٢**:
`wa.me/96655335790500` و `wa.me/96655687774300`. على 27 ألف موقع ده كان
هيحط آلاف الأرقام الغلط في السستم والمندوب يبعتلهم — **نفس الفخ المسجّل
في 102/103 بالظبط، وتاني مرة يحصل**.

عدد أرقام الواتساب لازم يكون **بين ٩ و١٣**، والفحص بيتعمل **مرتين**: على
الرابط الخام وبعد التطبيع بـ `social_url` (لأنها بتغيّر الشكل).
القاعدة: `social_url` بتطبّع، **مابتتحققش** — التحقق مسؤوليتك.

#### ⚠ حارس الـ٥٠ حرف بيخلّي اختبارك يكذب عليك

`socials_from_html` بترفض أي نص أقل من ٥٠ حرف (حارس الصفحة الفاضية).
نص اختبار قصير زي `'<a href="https://wa.me/966532413897">wa</a>'` (٤٣ حرف)
بيرجّع `{}` — فتفتكر الدالة بايظة وهي سليمة تماماً. ده ضيّع وقت فعلاً.
**حط حشو في نصوص الاختبار.**

### ⚠ عميل بأكتر من حساب: ثلاث طرق كان الحساب بيضيع فيها في صمت (105)

العمود شايل لحد تمان منصات من أول يوم، والخانة بتعرضهم جنب بعض — بس **طريق الاستيراد**
كان بيخسر حسابات في تلات أماكن:

1. **خلية فيها أكتر من لينك.** `socialFromUrl` بترجّع واحد بس، فـ «instagram.com/x ،
   tiktok.com/@y» كان يدخل منه حساب واحد. بقى فيه `socialsFromText(raw)` بترجّع
   `{ social, rest }`: كل الحسابات، واللي مش سوشيال يفضل موقع العميل (فـ «موقع +
   إنستقرام» في خلية واحدة يتقسموا صح). واللي مش رابط أصلاً («انستقرام:») مابينزلش
   خانة الموقع.
2. **عميل موجود عنده منصة والشيت جايب له منصة تانية.** شرط 103 كان
   `social = '{}'` (يعني الفاضي بس)، فالمنصة الجديدة كانت تترمي. 105 خلّاها **دمج**:
   `s.social || l.social` — اليمين بيكسب، يعني الموجود عند العميل عمره ما بيتستبدل.
3. **صف اتطابق بالحساب مش بالرقم.** الخطوة كانت بتطابق بـ `phone_key` بس،
   فعميل ملوش رقم وجاي له منصة زيادة ماكانش يتمسك. بقت بتطابق بالرقم **أو**
   بـ `social_key`، ولو أكتر من صف طابق نفس العميل حساباتهم بتتجمع كلها
   (`jsonb_object_agg`) قبل الدمج.
   ⚠ الدمج ممكن يغيّر `social_key` (إضافة إنستقرام لعميل عنده تيك توك بتنقل
   المفتاح)، ففيه `not exists` بيسيب الصف زي ما هو لو المفتاح الجديد بتاع عميل تاني.

وباقي من نفس الجولة: `socialFromUrl` اتكتبت تاني عشان تقشّر المسار **على خطوات
متفرقة** زي ما `social_url` بتعمل في الداتابيز. النمط القديم كان فيه مجموعة
اختيارية `(?:@|add\/|u\/|…)?` **بترجع لورا**: فـ `snapchat.com/add/` كان يرجّع الحساب
«add». الدرس: **نسختين من نفس المنطق (TS و SQL) لازم تتكتبوا بنفس الخطوات،
مش بنفس الفكرة** — وإلا واحدة فيهم بتنحرف ومحدش ياخد باله.

## عرض السعر (114، 115)

شاشة «عرض السعر» لكل الموظفين: المندوب بيختار العميل من السستم (أو يكتبه بإيده)،
يعلّم الخدمات اللي محتاجها، يكتب بنود السعر والمدة، ويطلع PDF بالهوية.

- `quote_services`: كتالوج الخدمات. **النصوص في الداتابيز مش في الكود** —
  شاشة «خدمات عرض السعر» (أدمن بس) بتعدّلها عن طريق `upsert_quote_service`،
  والنقاط بتتكتب كنص: سطر بيبدأ بـ `#` عنوان فرعي، وأي سطر تاني نقطة
  (`blocksToText` / `textToBlocks` في `AdminQuoteServices.tsx`).
  البذرة الأصلية (ثمان خدمات) منقولة حرفياً من عروض أحمد الأصلية.
- `quotes`: العرض نفسه. **الإجمالي بيتحسب جوه `save_quote` في الداتابيز**، مش في
  المتصفح — رقم رايح لعميل ما ينفعش يعتمد على حساب في الواجهة. الواجهة بتعرض
  إجمالي مبدئي وبتقول صراحةً إنه بيتحسب تاني عند الحفظ.
- القرار: **كل الموظفين يشوفوا كل العروض** (RLS select للكل)؛ التعديل لصاحب
  العرض أو مدير/أدمن. الحذف مفيش — `set_quote_status(..., 'archived')` بيخفيه
  من القوايم والصف بيفضل مكانه.
- الـ PDF في `src/lib/quotePdf.ts`، ونفس ميكانيكا `reportPdf.ts`: `@page`
  هامشه صفر، والمسافات الآمنة بجدول (`thead` هيدر مكرر و`tfoot` فوتر مكرر)،
  والغلاف وآخر صفحة **برّا** الجدول عشان يوصلوا لحرف الورقة.
  نفس الفخ بردو: **أي باك-تيك جوه التمبليت بيكسر البناء**.
- صورة الغلاف في `src/assets/quoteCover.ts` كـ base64 — نفس سبب اللوجو
  (الـ PNG بيروح Git LFS والهوست محجوب، ونافذة الطباعة `about:blank`).
  ⚠ ارتفاع `.cover-art` مظبوط على نسبة الصورة (139mm لعرض 210mm)؛ أي رقم
  تاني بيقصّ كلمة INTILLAQ اللي تحت الصورة.

### ⚠ تلات حاجات اتمسكوا بالرندر، ولا واحدة فيهم ظهرت في `tsc` ولا البناء

1. **التاريخ «17/12/2026» طلع «172026/12/»** جوه سطر عربي: الشرطة المايلة محايدة
   في الـ bidi فبتتنقل، و`dir="ltr"` على السبان مامنعتهاش. الحل اسم الشهر
   («17 ديسمبر 2026») — بيشيل المشكلة من أصلها وبيقرا أوضح للعميل.
2. **الفوتر كان مقلوب**: في RTL أول عنصر في الـ flex بيروح يمين، فـ
   `https://intillaq.com/` كان بيقع يمين والمرجع بيحطه شمال.
3. **شروط الدفع فضلت في صفحة والملاحظات راحت للّي بعدها**، فطلعت ورقة فيها
   أربع نقاط وباقيها فاضي. الاتنين بقوا في `.tail` واحد بـ `break-inside: avoid`.

**القاعدة اللي اتأكدت تاني: ارسم الورقة واقراها صفحة صفحة قبل التسليم.**

### ⚠ حذف المستخدم بيقع على أي جدول اتعمل بعد الدالة (117)

الأدمن ضغط حذف مستخدم وجاله:
`violates foreign key constraint "lead_reports_requested_by_fkey" on table "lead_reports"`.

`delete_user_account` (062) مكتوبة كقايمة يدوية: بتمشي على كل جدول بيشاور على
`users` وتفضّيه سطر بسطر. `lead_reports` اتعمل في **073**، يعني بعد الدالة، ومحدش
زوّده فيها — فالـ FK بتاعه (NO ACTION) وقف الحذف. ونفس الحفرة كانت مستنية في
`leads.last_contact_by` (073 بردو) و`contract_reviews.requested_by/submitted_by`
(الدالة بتمسح مراجعات صفقات المستخدم بس، فمراجعة طلبها على صفقة حد تاني كانت هتوقفه).

**الإصلاح اتعمل في الداتابيز مش في الدالة**: أي عمود معناه «مين عمل ده» على سجل
المفروض يفضل موجود بعد ما صاحبه يمشي، ياخد `on delete set null`. لو كنا زوّدنا
سطر في الدالة بس، الجدول اللي بعده كان هيقع بنفس الطريقة — **ده الفرق بين إصلاح
الحالة وإصلاح السبب**. الأعمدة المالية (`deals` · `deal_commissions` · `payments` ·
`exchange_rates`) سايبينها NO ACTION عن قصد: الدالة بتتعامل معاها بإيدها وفيه حارس
بيرفض حذف حد عنده صفقات معتمدة عشان العمولات تفضل محفوظة.

**الفحص اللي بيمسكها، شغّله بعد أي ميجريشن بتضيف جدول فيه عمود بيشاور على `users`**
(المفروض يرجّع صفر صفوف) — نسخته كاملة في تعليق آخر `117_user_delete_orphan_refs.sql`.

وطريقة اختبار الحذف من غير ما يتحذف حد: `do $$ … perform delete_user_account(x);
raise exception 'ROLLBACK_TEST_OK'; end $$;` — الاستثناء بيرجّع العبارة كلها،
فلو الرسالة اللي رجعت هي `ROLLBACK_TEST_OK` يبقى الحذف عدّى من غير مشاكل FK.

## مساحات العمل — حساب منفصل جوه نفس السستم (118، 119، 120)

أحمد طلب يشغّل «علي» معاه: نفس السستم ونفس اللوجين، بس داتاه بتاعته، عملاءه
بتوعه، وأسعاره بتاعته. أحمد أدمن أساسي على كل حاجة، وعلي أدمن على الحتة بتاعته بس.

**الشكل:** جدول `workspaces`، و«انطلاق» هي `is_primary`. كل مستخدم وكل عميل
وكل باقة/قالب/خدمة/عرض ليهم `workspace_id`. `is_super_admin` على المستخدم =
بيشوف كل المساحات (أحمد لوحده). `is_workspace_admin` = أدمن جوه مساحته بس.

### ⚠⚠ أكبر فخ في الموضوع كله: الـ RLS مابيشتغلش جوه دوال SECURITY DEFINER

مالك كل الدوال هو `postgres`، و`postgres` عنده `BYPASSRLS`. يعني **كل سياسة RLS
في السستم مابتتطبقش جوه أي دالة SECURITY DEFINER** — و229 دالة من دوال السستم
كده. البوابات في 118 و119 بتحمي القراءة المباشرة من PostgREST وبس.

النتيجة العملية: `get_leads_counts()` بتعمل `select count(*) from public.leads`
من غير أي فلترة، ومحميّة بـ `my_role() = 'admin'` بس. فأول ما تدّي لحد دور
`admin` هو بيشوف كل الـ 38 ألف عميل، حتى والبوابة شغّالة.

**قايمة اللي لسه مفتوح** (دوال SECURITY DEFINER بتلمس `leads`، بتشيّك
`my_role()`، ومفيهاش `acting_uid()` — يعني بترجّع داتا عامة):

```sql
select p.proname
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef
  and p.prosrc ~* '\m(from|join|update|delete from|into)[[:space:]]+(public\.)?leads\M'
  and p.prosrc ~* 'my_role\(\)'
  and not (p.prosrc ~* 'acting_uid\(\)')
  and not (p.prosrc ~* 'workspace')
order by 1;
```

آخر مرة اتشغّلت رجّعت 21 دالة (`get_leads_counts`, `get_lead_status_counts`,
`count_unassigned_leads`, `get_duplicate_stats`, `get_reports_summary`,
`get_website_check_stats`, `get_auto_distribution`, `bulk_set_lead_types`,
`approve_discovery_results`, `competitor_review_list`, `competitor_review_resolve`,
`discovery_tags`, `domain_age_enqueue`, `fill_missing_phones`, `recheck_website`,
`restore_competitor`, `set_discovery_results_tag`, `social_fill_phones_from_bio`,
`social_read_tick`, `get_installments_overview`, `import_leads` — الأخيرة
اتظبطت في 120). **شغّل الكويري دي قبل ما تدّي أي حد دور `admin`.**

### ليه `is_workspace_admin` بدل دور `admin`

`my_role() = 'admin'` متشيّك في 121 دالة. لو إدّينا علي الدور ده، لازم نفتكر
نظبّط كل الـ 21 دالة اللي فوق — ولو حد كتب دالة جديدة بعدين، التسريب بيرجع في
صمت. دي بالظبط مشكلة 117 (قايمة مكتوبة بالإيد بتبوظ مع الوقت).

`is_workspace_admin` بيعكس الافتراضي: علي دوره فاضل `manager`، فأي دالة بتشيّك
`my_role()='admin'` **بترفضه من نفسها**. والدوال اللي المفروض يوصلها بنكتب فيها
`my_role() <> 'admin' and not public.is_ws_admin()` واحدة واحدة وبعد اختبار.

### ⚠ المفاتيح الفريدة كانت عامة على السستم كله (119)

`quote_services` مفتاحها الأساسي كان `code` لوحده، و`packages` عندها
`unique (name)`. يعني أدمن مساحة تانية يعمل خدمة بكود `seo` → الـ
`on conflict (code) do update` كان **هيعدّل صف «انطلاق»** بدل ما يعمل صف جديد.
دي كانت هتعدي من غير ما حد ياخد باله خالص. بقت `(workspace_id, code)` و
`(workspace_id, name)`.

### قاعدة التسليم عند الاستيراد (120)

أحمد: «لو في داتا هو رافعها ومطابقة عندنا — الي عندنا يتحط عليها اسم موزع
و يتحط عليها اسمو علي»، و«اللي فيها شغل حقيقي تفضل عندنا وتجيلي قايمة بيها».

`import_leads` بقت:
1. بتستورد في مساحة اللي بينادي بس (`my_workspace()`)، والمطابقة الداخلية كلها
   متفلترة بالمساحة — من غير كده كان استيراد علي **هيكتب في صفوف أحمد** (ودي
   كانت بتعدي لأن الدالة SECURITY DEFINER).
2. بتدوّر على مطابق في مساحة تانية (رقم / موقع / حساب سوشيال):
   - **مفيهوش شغل** (مفيش اجتماع/طلب اجتماع/صفقة/عقد/تواصل، و`status = 'New'`)
     → العميل **بينتقل** لمساحة اللي بيرفع، `assigned_to` = هو، `was_distributed = true`.
     مفيش حذف ولا أرشفة ولا نسخة تانية.
   - **فيه شغل** → بيفضل مكانه، وبيتسجل في `lead_handovers` بـ `decision = 'kept'`.
3. كل الحالتين بتتسجل في `lead_handovers` (الأدمن الأساسي بس هو اللي بيقراها).

**⚠ قفل أمان:** لو أكتر من 200 صف **و** أكتر من 40% من الشيت طابقوا عملاء في
مساحة تانية، الاستيراد بيقف بـ exception. السبب: شيت عُمان التاني كان فيه 1,715
صف كلهم `google.com/goto?url=…` وكلهم بينضّفوا لـ `google.com` — من غير القفل ده
كان هينقل كل عملاء `google.com` بتوع أحمد في ضربة واحدة.

## الفلوس والعملات (121، 122)

أحمد: «فلوس الصفقات تكون منفصلة ويكون ليه إنه يرفع الصفقات وبالعملة اللي دخل
بيها الصفقة»، وبعدها: «لو حد دخل عميل تعب عمان هيحط الفلوس بالعملة العماني
وهكذا بالنسبة لأي دولة احنا شغالين فيها».

- **عملة الصفقة من بلد العميل.** `lead_currency(lead)` بتقرا `leads.region`
  الأول (Saudi Arabia → SAR، Oman → OMR، Kuwait → KWD …)، ولو فاضية بترجع لكود
  الدولة في `leads.phone`، ولو برضه مفيش بترجّع العملة الأساسية للمساحة.
  `create_deal` بتستخدمها لو اللي بيقفل مادخلش عملة.
- **المبلغ الأصلي بعملته** في `deals.price_amount` + `deals.currency` +
  `deals.fx_to_base`، و`deals.price_sar` بقى معناه «بالعملة الأساسية للمساحة»
  (الاسم ماتغيرش عشان كل التقارير بتقرا منه).
- `fx_rates(workspace_id, currency, to_base, effective_date)` + `set_fx_rate` +
  `fx_to_base(ws, currency, date)`. الجدول القديم `exchange_rates` (سعر واحد
  sar_to_egp) سايب مكانه — `get_payroll` لسه بيستخدمه.
- `missing_fx_rates()` → العملات اللي عندنا عملاء بيها ومفيش ليها سعر.

### أسعار الصرف بتتحدّث لوحدها (124)

المصدر: **ExchangeRate-API** (`open.er-api.com`) — مجاني، من غير مفتاح، مرة في
اليوم. **شرط استخدامه نسبة المصدر** ومكتوبة في `AdminFxRates.tsx` — ماتشيلهاش.

`fx_sync_send()` بتبعت بـ pg_net و`fx_sync_collect()` بتلم الرد — نفس ميكانيكا
محرك الاكتشاف، مفيش `await` مفتوح. الكرون: `fx-sync-send` الساعة `40 4 * * *`
(7:40 صباحاً بتوقيت القاهرة) و`fx-sync-collect` كل ١٠ دقايق. الحالة في
`fx_sync_state` (الأدمن الأساسي بس بيقراها).

- الطلب بيتبعت بـ `base = USD` **مرة واحدة**، والباقي cross rate:
  `rates[العملة الأساسية] / rates[العملة]`. فطلب واحد بيخدم كل المساحات.
- مابيكتبش صف لو السعر زي آخر سعر مسجّل (عشان السجل يفضل مقروء)، والعملات
  اللي في `country_currencies` بس مش الـ 160 اللي الـ API بيرجّعها.
- أي سعر مكتوب بالإيد بيفضل مكانه — التحديث بيضيف سعر جديد بتاريخه.

**⚠ أرخص فحص للحساب كله: العملات المربوطة بالدولار لازم تطابق سعر ربطها بالظبط.**
`AED 1.0211` (3.75÷3.6725) · `QAR 1.0302` (3.75÷3.64) · `BHD 9.9734` (3.75÷0.376) ·
`OMR 9.7530` (3.75÷0.3845). لو واحد منهم بعيد، المشكلة في الـ cross rate مش في
المصدر. أول تشغيل كتب ٤٢ سعر (٢١ عملة × مساحتين) وكلهم طابقوا.

**⚠ السستم مابيخترعش سعر صرف.** صفقة بعملة ملهاش سعر مسجّل بتترفض برسالة
عربية فيها اسم البلد والعملة. ده تغيير سلوك: قبل كده كانت بتتسجّل كأنها ريال
سعودي غلط. أول ما 121 اتطبّقت كان فيه **صفر** سعر مسجّل، والعملات المطلوبة
OMR (9,873 عميل) و KWD (393).

### ⚠ اللي اتمسك في الفلوس

1. **`can_access_deal` / `can_view_deal` كانوا `my_role()='admin'` من غير مساحة.**
   دول البوابة الوحيدة اللي `record_payment` و`confirm_payment` و
   `create_installment_plan` و`set_deal_commission` بيعتمدوا عليها — خمس دوال
   كانت هتتفتح مرة واحدة لأدمن أي مساحة.
2. **`cancel_deal` كانت أدمن-وبس من غير مساحة**، و`approve_deal` كانت بتقبل
   admin/manager من غير فلترة مساحة.
3. **`packages` في `create_deal` مكانتش متفلترة**: أي باقة في السستم كانت تنفع
   لأي عميل. بقت لازم تكون من نفس مساحة العميل.

### ⚠ phone_key مابيعرّفش البلد

`phone_key` بيشيل كود الدولة ويسيب آخر ٩ أرقام (`+96560937154` → `560937154`)،
فأول نسخة من `lead_currency` قرَت منه ورجّعت SAR لعميل كويتي. بتقرا من
`l.phone` الكامل، بأطول تطابق لكود الدولة (212 المغرب قبل 21، 20 مصر …).
**والبلد المكتوبة بتكسب الرقم** — عميل كويتي برقم سعودي يفضل KWD.

وملحوظة جنبها: كون `phone_key` آخر ٩ أرقام معناه إن رقم إماراتي ورقم سعودي
بنفس آخر ٩ أرقام بيتحسبوا **نفس العميل** (اتمسكت وأنا بعمل داتا اختبار).
مش مشكلة ظهرت لحد دلوقتي بس خدها في الاعتبار.

### الواجهة: أدمن المساحة بيشوف شاشات الأدمن من غير ما ياخد الدور

كل الواجهة بتشتغل على `session.role === "admin"` (حوالي ٣٠ مكان). فـ
`get_effective_profile` بقت ترجّع `is_workspace_admin` و`is_super_admin` و
`workspace_id/name` و`base_currency`، و`App.tsx` بيعمل
`role: workspaceAdmin ? "admin" : effective.role` ويسيب الدور الحقيقي في
`session.dbRole`. **الدور في الداتابيز بيفضل `manager`**، فكل دالة عامة بترفضه
من نفسها. ده مقصود: الواجهة طبقة عرض، والحماية في الداتابيز.
الدوال اللي اتفتحت له بالظبط (بعد فلترة مساحة): `import_leads`،
`get_leads_counts`، `get_lead_status_counts`، `count_unassigned_leads`،
`get_duplicate_stats`، `set_fx_rate`، `create_deal`، `approve_deal`،
`cancel_deal`، `can_access_deal`، `can_view_deal`.

### ⚠⚠ بوابة العميل نفسها كانت مفتوحة (123)

`can_view_lead` و`can_edit_lead` كانوا `if r = 'admin' then return true` من غير
فلترة مساحة. مش دالتين عاديين: دول البوابة اللي بيعدّي منها كارت العميل،
`update_lead_details`، `add_lead_comment`، `set_lead_social`، `leads_social`،
`log_contact`، `set_contact_replied`، `set_contact_interested`، `set_follow_up`،
`claim_lead_report` و`bulk_set_lead_types`. أدمن أي مساحة كان هيوصلهم كلهم.

وفي نفس الوقت كانوا بيظلموا أدمن المساحة: دوره `manager` فماكانش بيعدّل غير
المسنودين ليه شخصياً، وهو أدمن على مساحته. دلوقتي: الأدمن الأساسي كل حاجة ·
الأدمن/أدمن المساحة جوه مساحته · الباقي زي ما كان.

### ⚠ الدرس اللي اتكرر: «محميّة بالدور» ≠ «الداتا متفلترة»

`get_website_check_stats` مسموحة لـ admin و**manager**، وده صح جوه الشركة.
بس أدمن مساحة تانية دوره manager، فكان بيقرا أرقام قاعدة «انطلاق» كلها:
`working=7,950 · unchecked=20,999 · no_website=10,819`. مش أسماء، بس بيقوله
إنت عندك كام. نفس الحكاية في عدّاد «المستنيين» في `get_auto_distribution`.

الاتنين **اتمسكوا بالاختبار مش بالقراءة** — الكود شكله سليم تماماً.
**فبعد أي بوابة جديدة: شغّل كل دالة بحساب من المساحة التانية واقرا الرقم
اللي رجع.** مراجعة الكود مابتمسكش دي.

### ⚠ أدوات الاختبار عمرها ما تتساب في قاعدة شغّالة (123)

وقت فحص العزل اتعملت `_probe(text)` و`_probe2(uuid, text)` بيزوّروا
`request.jwt.claim.sub` عشان يقلّدوا أي مستخدم. اتسابوا بالصلاحية الافتراضية،
واللي **بتروح لـ PUBLIC** (نفس درس 083/084) — يعني أي حساب على السستم كان
يقدر يناديهم ويقرا داتا بهوية حد تاني. اتشالوا في 123.
**أي دالة اختبار تتشال في نفس الجلسة اللي اتعملت فيها.**

### ⚠⚠ الجرد الكامل بدل الإصلاح واحدة واحدة (125)

أحمد بعت صورة «نشاط النهاردة» وفيها فريق «انطلاق» كله بالأسماء، وقال:
«علي مينفعش يشوف أي حاجة في السستم التاني غير لما أنا أقول».

**الطريقة اللي اشتغلت**: جرد كل دالة SECURITY DEFINER بتلمس
`users/leads/deals/payments/meetings/contracts/contact_attempts/lead_contacts/
activity_logs/audit_log/notifications`، بتشيّك `my_role()`، ومفيش كلمة
`workspace` في جسمها → **51 دالة**. وبعدين **نداؤهم كلهم بحساب علي فعلياً**
في بلوك بيرجع نفسه، ومقارنة النتيجة بحساب أحمد.

النتيجة: 43 منهم سليمين أصلاً (بيرفضوه أو بيرجّعوا بتاعه هو)، و**8 بس** كانوا
بيسرّبوا: `daily_activity` · `contact_stats` · `contact_funnel` ·
`get_team_lead_stats` · `discovery_tags` · `sql_check_progress` ·
`domain_age_enqueue` · `social_read_tick`.

**لو كنت فضلت أصلّح واحدة ورا واحدة ما كنتش هلاقيهم.** الجرد + النداء الفعلي
هو اللي كشفهم.

#### ⚠ «اشتغل كـ» هي أدق طريقة للفحص — واستخدمها قبل ما تخمّن

الصورة اللي بعتها أحمد كانت متاخدة وهو داخل بـ **«اشتغل كـ علي»**
(`admin_impersonation`)، يعني كانت شاشة علي الحقيقية.

⚠ **وده بيخرّب أي قياس بعد كده لو ماخدتش بالك**: `acting_uid()` بترجّع
`target_user_id` طول ما فيه صف `ended_at is null` أقل من ٨ ساعات. فلو جرّبت
بـ `set_config('request.jwt.claim.sub', <أحمد>)` وهو داخل بـ «اشتغل كـ»،
هتقيس **علي** وإنت فاكر إنك بتقيس أحمد — وهو ده اللي حصل، وخلّى الإصلاح
يبان كأنه كسر شاشات أحمد وهو مش كاسرها.

لقياس شاشة الأدمن الحقيقية وهو داخل بـ «اشتغل كـ»، أوقفها **جوه بلوك بيرجع
نفسه**: `update admin_impersonation set ended_at = now() where … ; … ;
raise exception 'ROLLBACK_TEST_OK'`. ماتوقّفهاش بره البلوك — ده بيغيّر شاشته
وهو قاعد يبص فيها.

### أدمن المساحة مابيشوفش شاشة المستخدمين خالص (126)

أحمد: «المفروض إني أنا اللي بضيف بس، ولو في حد تبعه أنا اللي أحطه تحته» —
وبعدها: «شيل المستخدمين فقط، مش عاوز تشيل أي حاجة تانية غيرهم».
فمفتاح `users` اتضاف لـ `NOT_FOR_WORKSPACE_ADMIN` في `AppShell.tsx`،
و`AdminUsers.tsx` **ماتغيّرتش** — الشاشة نفسها اتشالت من قايمته.

⚠ أول محاولة كانت إخفاء زرار «+ إضافة مستخدم» و«ادخل على سيستمه» من جوه
الشاشة، وده كان قراءة غلط للطلب واترجع. **لما يقول «شيل دي» وهو مبعت
صورة شاشة، اسأل: الشاشة كلها ولا الزرار؟**

المنع الحقيقي مش في الواجهة أصلاً: `admin-create-user` بتشيّك
`my_role()='admin'` ودوره `manager`، و`start_impersonation` بقت بتشيّك
المساحة كمان — الأدمن الأساسي بس هو اللي بيعدّي بين المساحات.

### الشاشات اللي أدمن المساحة ما يشوفهاش

`NOT_FOR_WORKSPACE_ADMIN` في `AppShell.tsx`: `insights` · `activity` · `audit` ·
`reports` · `discovery` · `competitors` · `permissions`. دوالها لسه مش متفلترة
بالمساحة فبترفضه أصلاً، فكان هيلاقي شاشات بترمي خطأ. **ده إخفاء من القايمة
مش حماية** — الحماية في الداتابيز. لما دالة تتفلتر، شيل مفتاحها من الـ Set.

الـ16 شاشة اللي فاضلة له اتجربت واحدة واحدة بحسابه وكلها بترد صح.

### اللي لسه ناقص

- باقي دوال التقارير (`get_payroll`, `get_reports_summary`,
  `get_team_performance`, `get_installments_overview`, `get_target_progress_v2`)
  لسه مش متفلترة بالمساحة.
- إعدادات السستم (`app_settings`, `exchange_rates`) لسه عامة للأدمن.
- دوال إدارة المستخدمين (`delete_user_account`, `admin_update_user`,
  `set_user_permissions`, `admin_get_user_pay` …) لسه بتشيّك `my_role()='admin'`
  من غير فلترة مساحة.
- شاشة «مساحات العمل» للأدمن الأساسي (يعمل مساحة، يعيّن أدمنها، يبدّل العرض).
- سحب الداتا من لينك جوجل شيت.

## Management & monitoring tools (migration 009)

Use these exact names (read `supabase/migrations/009_management_tools.sql` for details). Never invent columns.

- `leads.assigned_at` (set by trigger when `assigned_to` changes), `loss_reasons(code, label_ar, is_active, sort_order)`, `leads.loss_reason/loss_note`, `meetings.loss_reason/loss_note`.
- `app_settings` SLA keys: `sla_first_call_hours`, `sla_request_response_hours`, `meeting_no_outcome_hours`, `deal_draft_days`, `deal_approval_days`, `payment_confirm_days` (admin edits; read with `setting_num`).
- RPCs (all return tables; RLS/role filtering is done inside):

- `get_attention_items()` → kind, severity, entity_id, lead_id, lead_name, owner_id, owner_name, since, age_hours, detail
- `get_funnel_stats(p_from date, p_to date)` → per telesales/sales: leads_received, leads_contacted, leads_interested, meeting_requests, requests_received, meetings_held, deals_count, revenue_sar, avg_hours_to_first_call, avg_hours_to_respond, avg_days_meeting_to_deal, avg_days_deal_to_payment
- `get_target_progress(p_month date)` + table `user_targets(user_id, month /*first day of month*/, calls_target, meetings_target, deals_target, revenue_target_sar)` (admin upserts)
- `get_leaderboard(p_month date)` (revenue is null for non admin/manager)
- `mark_meeting_lost(target_meeting_id, p_reason_code, p_note)` and `get_loss_report(p_from, p_to)`
- `distribute_leads_evenly(p_lead_ids uuid[], p_user_ids uuid[], p_max_open_per_user int)` → rows (user_id, assigned_count); a row with `user_id = null` = leads that could not be assigned
- `reassign_user_leads(p_from_user, p_to_user /*null = unassign*/, p_only_open)` → number moved
- `get_source_performance(p_from, p_to)`, `get_daily_summary(p_date)`
- `audit_log` is admin read-only. `notify_due_followups()` / `notify_upcoming_renewals()` are for scheduled jobs only (service_role), never call from the browser.
- Performance rule: lists of leads must use `.range()` and order by `created_at desc, id desc`.
- **Filtering rule: a paged list filters in the database, never in the browser.** `.range()` means the component only holds one page, so a `rows.filter(...)` after it sifts 100 rows out of hundreds and silently hides every match on the next page — the user sees "the filter is broken". The same goes for the search box, the tabs and any counter next to them (`Active (n)`): count with a separate `{ count: 'exact', head: true }` query carrying the same filters, not `rows.length`. One builder function per screen (`applyLeadFilters` in `ManagerDashboard`, `applyQueueFilters` + `applyTab` in `TelesalesDashboard`) is shared by the table, the counts, the export and "Select first N", so they can't drift. Put every filter in one `filtersKey` string, reset the page to 0 when it changes, and debounce the search 300ms.
- Counting rule: **never use `count: 'estimated'` on `leads` / `meetings` / `deals`.** The RLS policies use `OR` over functions, so Postgres estimates about a third of the real rows (it showed 10,856 instead of 32,567). Use `count: 'exact'` for small, filtered counts; for large counts call a dedicated count RPC and show its error instead of a guess:
  - `get_leads_counts()` (013, admin only) → `total, unassigned, without_phone`
  - `get_lead_status_counts()` (015, admin only) → one row per `status, total`
  - `get_worked_clients_count(p_user_ids uuid[], p_activity_types text[] default {call,forward})` (017) → distinct leads worked; admin for anyone, otherwise yourself or your team
  - `get_reports_summary()` (020, admin only) → one jsonb with `leads`, `meetings`, `sources`, `telesales`, `sales` for the Reports page. Never page through a whole table in the browser to compute a report.
  - `get_team_lead_stats(p_user_ids uuid[])` (020) → per user `user_id, total, contacted, converted`; admin for anyone, otherwise yourself or your team. Use it for per-agent numbers instead of counting the leads on the current page.

## Audit log & stability (016)

- Activity log page (admin): `get_audit_feed(p_limit, p_offset, p_table, p_user, p_from, p_to)` and `get_audit_tables()`. Never read `audit_log` directly.
- Pages are wrapped in `ErrorBoundary` (`src/components/shared/ErrorBoundary.tsx`); `supabaseClient.ts` cuts requests after 25s (Storage uploads and Edge Functions are exempt).
- Every `await supabase…` handles `error` and shows its message (no empty `catch {}`); every screen has loading, error and empty states.
- Save/submit buttons are disabled while their request runs.
- Reload the shown data after every successful write.
- Never load a whole table: always `.range()`, a count (`head: true`), or an RPC.

## Client card, website checks, WhatsApp, installments, profile, push (033–038)

- **Client card** (`src/components/shared/LeadCard.tsx`, opened anywhere with `useLeadCard()` / `<ClientLink>` from `AppOverlays.tsx`):
  - `get_lead_card(p_lead_id)` → jsonb `{ lead, can_edit, comments, deals, meetings, history }`. Visibility: `can_view_lead(uuid)`; editing: `can_edit_lead(uuid)` (admin · manager for his team · telesales for own leads; sales = view + comment).
  - `update_lead_details(p_lead_id, p_changes jsonb)`: only `name, phone, company, region, website (+ website_key), source, callback_date, quantity, data_quality, website_status`. Send only changed fields. When `website` changes, send `website_key` computed with `normalizeWebsite()` from `src/lib/websiteKey.ts` (same as import / Add Lead). Errors starting with `DUPLICATE_PHONE:` / `DUPLICATE_WEBSITE:` end with `client <code>`. Never change `status` / `assigned_to` here. The live version is 038 (034's used a non-existent `phone_key`).
  - `add_lead_comment(p_lead_id, p_text)` (max 2000 chars, notifies the owner).
- **Website checks** (033): `leads.website_checked_at, website_claimed_at, website_check_category, website_check_note, website_http_status`. Categories: `ok, ok_protected, dns, timeout, ssl, refused, http_404, http_4xx, http_5xx, parked, suspended, invalid_url, network`. UI: `get_website_check_stats()` → `(bucket, total)` with `working, not_working, unchecked, no_website, cat:<category>`; `recheck_website(p_lead_id)` (admin/manager). The checking itself is the Edge Function `check-websites` (`{batch}` admin or cron, `{lead_id}` admin/manager) → returns `{checked, saved, by_category, remaining}`. `claim_websites_to_check` / `save_website_checks` are service_role only.
- **WhatsApp** (035): table `whatsapp_templates(id, stage, title, body, is_active, sort_order)` (select directly; admin writes via `upsert_whatsapp_template(p_id, p_stage, p_title, p_body, p_active, p_sort)`). Stages: `new, assigned, contacted, interested, callback, no_answer, meeting, renewal, payment_due, general`. Variables: `{name} {company} {agent} {website} {client_code}`. Link: `get_whatsapp_link(p_lead_id, p_template_id?, p_custom_text?)` → `(url, message, phone)`.
- **Installments** (035, live overview = 038): table `deal_installments`. `preview_installments(p_total, p_count 1–36, p_first_due, p_interval_days)`, `create_installment_plan(p_deal_id, p_schedule jsonb [{due_date, amount_sar, note?}])` (admin/manager; total must equal `deals.price_sar`), `cancel_installment_plan(p_deal_id)`, `get_deal_installments(p_deal_id)` (status `paid|partial|pending|overdue` is computed from **confirmed** payments — never compute it in the client), `get_installments_overview(p_days_ahead)`. Daily reminders run inside `run_daily_jobs()`.
- **Profile** (035): `get_my_profile(p_month date, p_user_id uuid default null)` → `{ user, month, rates, stats, pay, target, deals, open_leads, overdue_followups }`. Admin can open anyone, a manager his team.
- **Push / email** (036): `notifications.delivered_at`, tables `push_subscriptions`, `notification_prefs` (written only via RPCs). Client: `save_push_subscription`, `remove_push_subscription`, `get_notification_prefs()` → `(push, email, devices)`, `set_notification_prefs(p_push, p_email)`; helpers in `src/lib/push.ts` (`VITE_VAPID_PUBLIC_KEY`, public key only). Sending = Edge Function `send-notifications` (cron, uses `claim_notifications_to_send` / `drop_push_subscription`, service_role only). Secrets: `CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT`, optional `RESEND_API_KEY, MAIL_FROM`.
- **Permissions** (037): `permission_catalog(key, label_ar, grp, sort)`, `role_default_permissions(role, permission_key)`, `user_permissions(user_id, permission_key, granted)`. `has_permission(p_key, p_user)` (admin always true). Admin screen (`AdminPermissions.tsx`): `get_all_users_permissions()`, `get_permission_catalog()`, `set_user_permissions(p_user, p_perms jsonb)` (send only changed keys; `null` = back to default), `reset_user_permissions(p_user)`. In the UI use `usePermissions().can(key)` from `src/hooks/usePermissions.tsx` (loads `get_my_permissions()` once). This is a UI layer; RLS was not changed. `supabase/PERMISSIONS_CHECK.sql` is a read-only diagnostic to run in the SQL editor.
- **Lead discovery** (042, admin only, `AdminDiscovery.tsx`): the engine runs in the database (`discovery_send` / `discovery_collect` via pg_cron + pg_net); the UI only calls RPCs: `has_discovery_serper_key`, `set_discovery_serper_key` (never show or keep the key), `get_discovery_config` / `save_discovery_config(p_config, p_name, p_instructions)` / `discovery_default_config`, `start_discovery_run`, `set_discovery_run_state(p_run, running|paused|stopped)`, `discovery_progress`, `approve_discovery_results(p_ids, p_data_quality normal|medium|high, p_is_salla null=auto|true|false)` → `(received, added, duplicates)` (054; uses `import_leads`, skips duplicates, sets `leads.is_salla_store` on new leads only), `reject_discovery_results`, `discovery_estimate(p_config)`, `discovery_diagnose(p_run)` → rows (item, value) (044; `start_discovery_run` fills missing config keys from the defaults) (043: config is by country — `countries`, `country_defs`, `features`, `custom_features`, `sectors`, `include_cities`). Results: select `discovery_results` where `status = new`. No requests to outside websites from the browser. Search note + tags (064): the page turns the "Search note" into config `extra_searches` (one search per line), `add_terms` ("+ word", added to every search), `exclude_words` ("- word", skipped by insert triggers) and keeps the raw text in `search_note`; `run_tag` (sent with `start_discovery_run`, never saved) tags every result of that run. `discovery_results.tag` + `leads.tag` (copied on approve); `set_discovery_results_tag(p_ids, p_tag)` (admin; null = remove) and `discovery_tags()` → `(tag, results, leads)` (admin/manager). Tag filter + badge on `AdminDiscovery.tsx` and `AdminLeads.tsx`.
- `check-websites` and `send-notifications` are deployed with `--no-verify-jwt` (they check the JWT role or `x-cron-secret` themselves) — see `scripts/deploy-functions.ps1`.

## Visibility convention (who sees what) — apply by default to any new feature
- **admin**: everything, including create/edit/delete and settings.
- **manager**: team-wide read (leads, deals, reports), distribution, approvals; no system settings or user management.
- **sales / telesales**: only their own leads/meetings/deals; read-only for shared reference data (e.g. packages, WhatsApp templates); never see min prices, salaries, other users' commissions or audit log unless a per-user permission grants it.
- Reference data shown to all roles must be exposed through a read-only SECURITY DEFINER RPC that hides sensitive columns (e.g. `list_packages()` hides `min_price_sar`), gated by a permission key in `permission_catalog` with role defaults in `role_default_permissions`.
- Writes stay admin-only (or via the existing RPCs) unless the user says otherwise.
- `notifications.type` has a check constraint in the live DB that does **not** allow `comment`: use `system` (or `assignment` / `meeting` / `reminder`) and wrap notification inserts in `begin … exception when others then null; end;` so they never block the main action (050, 051).
- Packages (047): `list_packages()` for every role with `packages.view`; `min_price_sar` is null without `packages.view_min_price` (manager by default). The admin page (`AdminPackages.tsx`) keeps managing the table directly.
- Package visibility per manager (SQL pasted as "065", **not in the repo yet** — save it as `061_package_manager_access.sql`): a package with no rows is for everyone; with rows only those managers + their team (+ admin) see it. Filtering is in the DB (RLS, `list_packages`, `create_deal`) — the UI never filters. Admin reads `get_package_access()` → rows `package_id, manager_id`; saves `set_package_access(p_package_id, p_manager_ids uuid[])` (empty = everyone). UI: Visibility column, modal and bulk "Assign to manager" in `AdminPackages.tsx`.

=== END ===
- Deleted user's leads (`062_delete_user_releases_leads`, pasted as "066"): `delete_user_account` releases the user's leads back to the regular list and wipes their activity (meetings / calls / draft deals); errors are ready Arabic text — show `error.message` as is. `leads.was_distributed` (boolean, historical — never reset it, even when the lead is distributed again) + `leads.released_at`. UI: a grey "كانت متوزعة" badge next to the status (only when `was_distributed` and nobody is assigned; tooltip = `released_at`) and a "كانت متوزعة / جديد تماماً" filter in `AdminLeads.tsx`.
- Who is online (`074_user_presence`, already applied): `users.last_seen_at`. The browser calls `heartbeat()` once a minute while the tab is visible (`useHeartbeat` in `src/hooks/usePresence.ts`, mounted once in `App.tsx` before the early returns), and logging out calls `go_offline()` so the dot goes out at once. **`heartbeat()` stamps `auth.uid()`, not `acting_uid()`** — an admin impersonating someone must never make that person look online; keep it that way. Online = a heartbeat newer than `ONLINE_WINDOW_MS` (2 min, wider than the 1-min beat so a late one does not blink the dot off). UI helpers in the same file: `isOnline`, `lastSeenLabel`, `useOnlineTick` (re-renders every 30s so dots grey out without a reload). `get_users_presence(p_window_minutes)` → jsonb rows `id, full_name, role, status, manager_id, last_seen_at, last_login, online, minutes_ago` (admin all, manager self + team, anyone else is refused); the dot in `AdminUsers.tsx` reads `last_seen_at` from its own `users` select instead.
- Contact tracking, follow-ups and the lead report (`073_contact_tracking_and_lead_reports`, already applied; the UI is on every role's screens — see 076/077 below): table `contact_attempts(lead_id, user_id, channel whatsapp|call|email|visit|other, sent_at, replied, replied_at, interested, interested_at, note)` — one row per attempt. A trigger keeps the summary on `leads` (`last_contact_at, last_contact_by, last_channel, replied_at, is_interested, contact_attempts_count`, and it also writes `contacted_at` / `contacted_by`), so filters stay fast; **never write those summary columns from the client**. Follow-ups: `leads.next_follow_up_at, follow_up_note, follow_up_notified_at`. RPCs: `log_contact(p_lead, p_channel, p_note)`, `set_contact_replied(p_lead, p_on)` (returns `hours_to_reply`), `set_contact_interested(p_lead, p_value)` (null = not decided yet), `set_follow_up(p_lead, p_at, p_note)`, `my_follow_ups(p_until, p_limit)` (admin all, manager self + team, others own), `suggest_follow_up(p_lead, p_days)` → `suggested_at, hour_cairo, reason` (the hour the client usually replies, Cairo time), `contact_funnel(p_from, p_to)` → per user `sent, replied, interested, not_interested, reply_rate, interest_rate_of_replies, avg_hours_to_reply` (defaults: this month). All three write RPCs attach to the lead's latest attempt and create one if there is none; every one of them checks `can_view_lead`. `notify_due_follow_ups()` is service_role only. ⚠ It is **not** the old `notify_due_followups()` of 009 (one extra underscore); `075_wire_follow_up_reminders` added it to `run_daily_jobs()` as the job `follow_up_dates`, alongside 009's `followup_reminders`. Both run — keep them both. UI: `src/components/shared/ContactTracking.tsx` (`ContactControls`, `FollowUpControl`), the filters in `shared/contactFilters.ts` (shared by the list and the export, like the other lead filters), and the **Follow-ups** page (`shared/FollowUps.tsx`, page key `followups`, in every role's nav).
- Lead report (073): `lead_reports(lead_id, requested_by, status queued|running|done|failed, facts jsonb, report_md, error, finished_at)`. Flow: `request_lead_report(p_lead)` → `{report_id, status, reused}` (a request within 5 minutes of a queued/running one is reused) → `supabase.functions.invoke('analyze-lead', { report_id })` → `get_lead_report(p_lead)` → the newest report. The Edge Function `analyze-lead` (deployed, `verify_jwt: false` — see the CORS note and 080 below) reads the client's site (platform, social links, tracking pixels, domain age from RDAP) and sends the facts to Claude; it needs `ANTHROPIC_API_KEY` in Supabase secrets (`CLAUDE_MODEL` optional). UI: `LeadReportPanel` in `shared/LeadReport.tsx`, shown inside the client card; it reuses a report already queued or running instead of starting a second one, and always shows the raw facts under the analysis so nobody trusts it blind. Sources of all the Edge Functions are in `supabase/functions/`: `analyze-lead`, `enrich-emails` and `enrich-phones` were added from the live deployments. ⚠ `enrich-phones` calls `claim_leads_for_phone` / `save_enriched_phones`, which are live but **still in no migration file** — save them as the next numbered migration.
- Withdraw clients (`072_withdraw_leads`, already applied): `withdraw_leads(p_lead_ids uuid[])` (admin only) → jsonb `{withdrawn, blocked, owners:[{user_id, name, count}]}`. The lead goes back to the pool as if never distributed: `assigned_to/assigned_by/assigned_at/worked_at/worked_by` cleared, `status` back to `New`, `was_distributed` back to **false** and `released_at` cleared, so no "كانت متوزعة" badge — this is the one deliberate exception to 062's rule that `was_distributed` is historical, because an admin withdrawing a client means exactly "treat it as new". A lead with a live deal (status not `draft`/`cancelled`) is skipped and counted in `blocked`. `contacted_at` / `contacted_by` and the `lead_contacts` rows are kept — that contact really happened. Every withdrawal writes an `activity_logs` row (`assignment` / `Withdrawn`) and notifies the old owner. UI: a "سحب {n}" button in the bulk bar of `AdminLeads.tsx`.
- Client email + B2B (`071_lead_email_and_b2b`, already applied): `leads.email, email_source ('auto_scraped'|'manual'), email_enriched_at, email_enrich_note ('found'|'found_personal'|'no_email_on_site'|'site_unreachable'|'email_in_use'), is_b2b`. `found_personal` = a gmail-style address (weaker for campaigns), plus the loop's own columns `email_enrich_claimed_at` and `email_enrich_attempts` (3 failures → `failed_repeatedly`, then the site is left alone). The loop: pg_cron → `enrich_emails_tick(p_batch, p_only_b2b)` (admin or cron; small batches only) → the Edge Function `enrich-emails` → `claim_leads_for_email` / `save_enriched_emails`, both **service_role only** — never call them from the browser. `is_b2b` was first set by a keyword pass over name + company in the migration (Salla and Zid shops excluded as retail). UI: an Email column (`LeadEmail` in `shared/LeadRowControls.tsx`, with a "شخصي" tag), the `EMAIL_FILTER_OPTIONS` / `SEGMENT_FILTER_OPTIONS` filters (`shared/leadFilterOptions.ts`) on the admin and manager client lists, and an `EMAIL` column in the Excel export.
- Distribution filter (`shared/distributionFilter.ts`): not distributed · a manager · sales · telesales · any user · one named user (`user:<id>`). `sales_telesales` counts both as sales and as telesales; a role with nobody active in it returns zero rows. The same helper feeds the list, the export and "Select first N". The manager page uses it inside his own team, with "عندي" as the default.
- "Contacted" mark (`070_contacted_mark`, **already applied** — `lead_contacts` is live with real marks): table `lead_contacts(lead_id, user_id, contacted_at)` (one mark per person per client; read = own, admin all, manager his team; write only via RPC) + `leads.contacted_at, contacted_by` (latest mark). `set_lead_contact(p_lead, p_on)` → latest contact time (any active user who can view the lead; admin any). `contact_stats(p_from, p_to)` → `user_id, full_name, role, today, in_period, total` (defaults: this month, Cairo time; admin all, manager self + team, others self). UI: `src/components/shared/Contacted.tsx` (`ContactedToggle`, `ContactStats`, `CONTACT_FILTER_OPTIONS`) + `src/hooks/useMyContacts.ts`.
- Client types (SQL **not in the repo yet** — the DB part is live; save it as the next numbered migration file): `leads.lead_types text[]` (several types per client) + table `lead_type_catalog`. `leads.is_salla_store` is kept in sync by the DB (true when `salla` is in the list) — old pages may keep using it, never write it alone. RPCs: `list_lead_types()` → `code, label_ar, label_en, sort, lead_count` (active only); `set_lead_types(p_lead_id, p_types)` (empty → `other`; unknown code is rejected); `bulk_set_lead_types(p_lead_ids, p_add, p_remove)` (admin/manager; keeps the other types); `upsert_lead_type(p_code, p_label_ar, p_label_en, p_sort)` (admin); `import_leads(p_rows, p_is_salla, p_data_quality, p_types)` (the 3-argument version was dropped). Filter: `overlaps('lead_types', …)` = any, `contains` = all — the list and the Excel export share `applyLeadTypeFilter`. UI: `src/components/shared/LeadTypes.tsx` (`useLeadTypes`, fixed color per type `leadTypeColor`, `LeadTypeBadges`, `LeadTypeFilter`, `BulkLeadTypesModal`, `LeadTypesManagerModal`). `get_lead_card` may not return `lead_types`; the card then reads it from `leads`.
- Contact tracking for every role (076, 077): the 073 controls are no longer admin-only. `ContactControls` + `FollowUpControl` ship together as `ContactCell` (`shared/ContactTracking.tsx`, with `contactStateFromRow` to map a leads row), and the five filters as `ContactFilterBar` + `useContactFilters` (`shared/ContactFilterBar.tsx`) over `applyContactFilters`. Any leads select that shows them must add `CONTACT_COLUMNS` (`shared/contactFilters.ts`) — the filters run in the database. Screens: `TelesalesDashboard` (so also admin "My Queue" and `sales_telesales`), `ManagerDashboard`, `SalesDashboard`, plus a read-only "Contact" column in `ManagerMyList`. The row state is kept in a `Record<string, ContactState>` map beside the list, **not** on the Lead type, so the three different Lead types stay untouched. ⚠ Wrap a leads query in `applyContactFilters` only with an `as any` cast on the builder — otherwise TypeScript reports "type instantiation is excessively deep".
  - `076_distributed_leads_contact_summary`: `get_my_distributed_leads` also returns `last_contact_at, last_channel, replied_at, is_interested, contact_attempts_count, next_follow_up_at`, so a manager can see whether his team actually worked the clients he distributed. Display only.
  - `077_leads_contact_summary`: `leads_contact_summary(p_lead_ids uuid[])` → the summary columns for the leads the caller may see (`can_view_lead` per row, so a sales user gets only the clients they have a meeting or a deal on). Sales screens read the 056 meeting snapshot and cannot select from `leads`, so this is the only way they can show the controls with real state. Use the `useContactSummary(leadIds)` hook (`src/hooks/useContactSummary.ts`) → `stateFor`, `patch`, `reload`.
- Client reports page (078): the report is no longer only inside the client card. **Client reports** (`shared/ClientReports.tsx`, page key `clientreports`) is in every role's nav: search a client, make the report, read it, save it as PDF. Scope comes from `search_my_leads(p_q, p_limit)` → jsonb rows `id, client_code, name, phone, company, website, region, status, updated_at, owner_name, report_status, report_at`; it repeats `can_view_lead`'s rules as one WHERE (admin all · own leads · manager's team incl. their sales' meetings · sales/sales_telesales via their meetings and deals) because calling the function per row over 23k leads is too slow. No permission key — anyone who may see a client may read that client's report.
- Report PDF (`src/lib/reportPdf.ts`, `printReportPdf(input)`): builds a branded A4 document and opens the browser's print dialog, where the user picks "Save as PDF". **Its shape copies the Glow Beauty marketing plan Ahmed sent as the reference (Dec 2026):** a full-page cover (logo · year · eyebrow between two lime rules · big title with the client name in lime · lede · a four-stat strip), then numbered sections — each one a lime-on-black badge with a latin label on the left and the Arabic heading with its last words in lime on the right, under a short lime rule. The sections are 01 SUMMARY · 02 PRESENCE · 03 TECHNICAL · 04 SPEED · 05 DIAGNOSIS · 06 ISSUES · 07 ACTIONS · 08 CALL (team only), with the summary and the «الخلاصة» as dark quote blocks with a lime edge, «يعمل / لا يعمل» as two cards with a green/red edge, speed as measured bars, and the recommendations as a numbered list. 5 pages for the team, 4 for the client — against the reference's 15, because Ahmed asked for it shorter. **The two tables are built here from `facts`, never from the model** — so every number in the document was read from the client's site. `reportPdfHtml(input)` returns the same HTML without opening a window: use it to render and *look at* the document (Playwright → `page.pdf()` → rasterise) after any layout change, which is how the orphan 4th page and the mirrored header were caught. **Deliberately not a PDF library**: jsPDF and friends need an embedded Arabic font and their own bidi handling, and get it wrong (broken or reversed letters); the browser already shapes Arabic correctly and adds nothing to the bundle. Layout: the whole page is dark (`#0a0a0a`) with lime `#ddfd02`. A light body was tried (the reference's own scheme) and rejected: on white the lime is unreadable as text (contrast under 1.5:1), so the brand could only appear as rules and chips while the headings had to fall back to an olive `#5f7000`. On black the lime **is** the heading colour, so the identity reads harder with less work. ⚠ **The cover sits outside the page table, not inside it.** Inside, the `thead` spacer keeps a white strip above the cover however negative its top margin, so the cover is a plain `div` before `<table class="page">` with `height: 297mm` and `break-after: page` — edge to edge, and no footer on the cover, which is right anyway. It carries a faint olive radial glow so it reads as a cover now that every page is dark. ⚠ **The `@page` margin itself can never be coloured in print** — neither an `html` background nor a fixed element with negative insets reaches it (both were measured: every page kept a white frame). So `@page` margin is `0` and the safe area is built inside the sheet with a table: `thead` repeats a 14mm spacer on every page, `tbody > td` carries the 12mm side padding, and `tfoot` carries the footer. That table also replaced the old `position: fixed` footer. The cover's four-stat strip (platform · load time · tracking tools · social accounts or domain age) answers the obvious questions at a glance; every figure comes from `facts`, none is computed or estimated. ⚠ A unit must never sit beside a latin number on an RTL line — «1.8 ثانية» renders glued together and reads as one token; the unit goes in the small label under the number. ⚠ After any style rewrite, render and *look at every page*: three bugs survived a clean `tsc` and build — the speed bars lost their `.sb-fill` and drew empty, the cover overflowed onto a blank second page, and the recommendations numbered themselves twice (`01 1`) because the counter was in both the HTML and the CSS. The brand colour here is **`#ddfd02`**, sampled from the logo's own pixels — close to the UI's `#dfff03` but not the same; keep them separate. The logo lives at **`src/assets/intillaqLogo.ts`** as a base64 data URI (`INTILLAQ_LOGO_DATA_URI`, with `INTILLAQ_BRAND` beside it) — lime on transparent, 420px wide, lifted from the brand's own avatar and keyed out by luminance. Two reasons it is a `.ts` file and not a `.png`: this repo's `.gitattributes` puts every PNG in **Git LFS**, whose upload host is blocked from the agent environment, so a binary could not be pushed at all; and the print window is `about:blank`, where a relative path cannot load and a network fetch can lose the race against `print()`. Any future image asset here hits the same LFS wall — inline it the same way, or add it through a normal checkout. Dates use `ar-EG-u-nu-latn` so the digits match the Latin ones elsewhere in the document. The model's Markdown is escaped first and only `##`, `-`, `**` and backticks are turned into HTML, so nothing the model returns can inject markup. Returns false when the pop-up was blocked — show the user that message.
- Report button on a client row (`shared/LeadReportButton.tsx`): `LeadReportButton` is the icon in the row (admin, manager and telesales client lists) and opens `LeadReportBody` in a modal over the list, so nobody loses their place in a filtered page. `LeadReportBody` is the one implementation of make / read / save-as-PDF — the **Client reports** page renders the same component, so the two can't drift.
- Row icon colours: the client rows are deliberately grey, so an icon's colour is what makes it findable. WhatsApp is its own green `#25d366` (not grey-until-hover), the call channel is `#64a0ff`, and the report is `#c08bff`. The contact-channel buttons in `ContactControls` carry their channel's colour at 33% on the border and fill in when that channel was the last one used — which also tells WhatsApp from a call without reading anything.
- ⚠ The Edge Function has a hard wall-clock limit. When it is exceeded the worker is **killed mid-run**: the gateway logs `POST | 546`, the browser shows "Edge Function returned a non-2xx status code", and the `lead_reports` row is never patched — it sits `running` until 079 expires it. So `analyze-lead` keeps its own, shorter budget: `MODEL_BUDGET_MS` (110s) aborts the whole model stage through an `AbortSignal`, and `ATTEMPT_MS` (32s) caps **each single attempt** — Google sometimes answers a congested model by holding the connection open with no reply at all, and one such attempt used to eat the entire budget. When an attempt times out or is refused, `writeWithGemini` rotates to a less busy model (`fallbackModels`, `lite` first) instead of retrying the same one, and the facts are saved either way with a note saying the wording timed out. Everything else is bounded too (page fetch 7s, RDAP 5s, robots/sitemap 4s, at most three attempts). A `400` while thinking is off is treated as "this model does not know `thinkingConfig`" and retried once without it, **whatever the message says** — `gemini-3.5-flash-lite` answers "Request contains an invalid argument" without naming the field, and matching on the word "thinking" let that report fail outright. **Never add an unbounded `await` to this function** — a slow client site plus a slow model is enough to blow the limit, and the user gets a dead button instead of a report. The prompt also sends a trimmed copy of the facts (`promptFacts`: no page bytes, no schema list, no prices, and no phone or email), because a shorter prompt is a faster one.
- Report sections (081): `lead_reports.report_json` holds the report as fixed fields — `summary, works[], fails[], verdict, issues[{title,detail}], recommendations[{title,detail}], questions[]`. The Edge Function asks Gemini in **JSON mode** (`responseMimeType: 'application/json'`) and cleans every field through `parseReport` before saving, so a model that adds, drops or renames something can't break the layout. `report_md` is still written (a readable rendering of the same sections) for the panel's fallback and for every report made before 081, and the PDF falls back to it when `report_json` is null. `get_lead_report` returns `to_jsonb(r)` over the whole row, so it carried the new column with no change.
- Attendance (`082_work_sessions_attendance`, already applied): `work_sessions(user_id, started_at, last_beat_at, ended_at, beats)` built from the 074 heartbeat — `heartbeat()` now extends the open session while beats keep arriving and starts a new one after a gap of `session_gap()` (5 min, wider than the 1-min beat); `go_offline()` closes it at `now()`, and a session left open is closed at its own last beat, never at the current time. **It stamps `auth.uid()`, not `acting_uid()`** — same rule as 074's presence: an admin impersonating someone must never add hours to that person. Read: `get_attendance(p_from, p_to, p_user_ids)` → per user per day `first_seen, last_seen, minutes, sessions` (a session crossing midnight is split across both days in Africa/Cairo, so a day's minutes are right whenever it started), and `get_attendance_summary(...)` → `days_present, total_minutes, avg_minutes, avg_first_in, avg_last_out`. Scope is inside the functions: admin all · manager self + team · anyone else themselves. UI: `shared/Attendance.tsx`, page key `attendance`, in the admin and manager navs. ⚠ The number means **time with the system open and visible**, not work done — a closed tab stops the beat and an idle open tab still counts. The page says so at the top; keep that line, because the figure invites a judgement it cannot carry on its own.
- Who may run a report (080): `claim_lead_report(p_report)` → jsonb `{ok, reason?, status?, lead}`. It checks `can_view_lead`, flips `queued` → `running` and returns the lead in one call; the Edge Function calls it **with the caller's own token** (`rpc()` helper, not the service key) so `auth.uid()` / `acting_uid()` behave exactly as in the browser. ⚠ The bug it fixes: the function used to compare `lead_reports.requested_by` with the id behind the caller's token and answer **403 "not your report"**. But `request_lead_report` stamps the row with `acting_uid()`, which resolves impersonation, while `/auth/v1/user` always returns the real signed-in user — so an admin impersonating a telesales (how the roles get tested) created a row owned by the telesales and was then refused his own request; the row stayed `queued` and the button looked dead for every user he tried. **Never re-implement an access rule inside an Edge Function**: the rule lives in the database (`can_view_lead`), so call it from there. Side effect, deliberate: ownership is no longer "whoever pressed first", so a report left queued by one user can be finished by anyone who may see the client instead of blocking it for five minutes.
- Stale reports (079): a `lead_reports` row left `queued`/`running` for more than 5 minutes is dead — the invoke failed after the row was created. `expire_stale_lead_reports(p_lead)` closes those as `failed`; `request_lead_report` clears them before deciding, and `get_lead_report` reports one as failed without writing (it is `stable`). Without this the panel reads the stale row, says "working…" forever, and the button can never start a new report — one sat stuck for five hours that way after the CORS failure.
- The report analyses the client's **own page, with its path** — not the root of the domain. `lead.website` is parsed once and kept whole (`target = new URL(...).toString()`, saved as `facts.domain.page` beside `facts.domain.host`); only `robots.txt`, `sitemap.xml` and RDAP use the bare host, because those live at the root by definition. ⚠ The bug this fixes: the handler used to keep `new URL(...).host` only, so a Salla shop at `https://salla.sa/zstylefurniture/` was analysed as `https://salla.sa/` — the report described Salla's own marketing site and handed the sales rep a page of findings about a site that was not the client's. Any platform that hosts shops on a path (Salla, Zid, a Linktree-style page) hits this, so never reduce a client's website to its host again.
- A page that answers but comes back empty is **our** blind spot, not the client's gap: when the fetch succeeds yet there is no `<title>` and under 60 words of text, the function sets `facts.page_unreadable = true` with a `site_note` (the page is built by JavaScript, or it blocks automated visits). The prompt's first rule then forbids saying anything is technically missing, and `reportPdf.ts` replaces the two technical tables plus the speed table with one amber `unreadableNotice(facts)` carrying the exact URL that was read. ⚠ Before this, a shop whose HTML is a JS shell produced a full "كل حاجة ناقصة" table — no title, no description, no H1 — and a sales rep reading it to a client who does have all three loses the call in one sentence. Honest and empty beats complete and wrong: when the reading is not evidence, the document must not print it as evidence.
- التقرير بقى عن **الموقع كله**، مش الصفحة الرئيسية بس (v15). بعد قراءة الرئيسية، `pickInternalPages` بياخد أول تلات روابط داخلية **مختلفة الجذر** (قسم، منتج، من نحن…) عشان العيّنة تمثّل الموقع مش نفس القالب، و`pageSummary` بيقرا لكل واحدة العنوان والوصف وH1 وعدد الكلمات والصور بدون alt → `facts.pages`. وجنبها `facts.site_checks`: هل `http://` بيتحوّل لـ `https` (طلب بـ `redirect: 'manual'` وقراءة الـ Location)، هل رابط مش موجود بيرجّع 404 ولا 200 (probe بمسار عشوائي — 200 معناها جوجل بيفهرس صفحات وهمية)، عدد `<loc>` في `sitemap.xml` (وجوده وحده مابيقولش حاجة؛ سالب = ملف فهرس وبنرجّع عدد ملفاته)، و`robots.txt`: بيمنع كل حاجة؟ بيدلّ على الخريطة؟ كل ده متوازي وبمهل قصيرة، و`MODEL_BUDGET_MS` نزل لـ 100s عشان مرحلة الحقائق بقت أطول. التقرير فيه قسم جديد `site` (مع جدول الصفحات وجدول الفحوصات في الـ PDF)، و`maxOutputTokens` بقى 2600 عشان القسم الزيادة ما يقطعش التقرير.
- ⚠ ملف `reportPdf.ts` كله تمبليت نصي واحد: **أي باك-تيك جوه نص الـ HTML أو جوه تعليق داخله بيقفل التمبليت ويكسر البناء**. حصلت مرتين (مرة في برومبت الـ Edge Function ومرة في تعليق CSS هنا)، والرسالة بتبقى `Expected ';', got 'ident'` في سطر مالوش علاقة. اكتب «position fixed» مش `` `position: fixed` ``.
- فوتر الـ PDF بقى `tfoot` في جدول الورقة الخارجي، فالمتصفح بيكرّره تحت كل صفحة **ويحجز مكانه فعلاً** (الطريقة القديمة كانت `position: fixed; bottom: 0` + هامش سفلي 20mm في `@page`، واتشالت مع إلغاء هوامش الصفحة). ⚠ قواعد قطع الجداول لازم تتحدد بـ `.sheet` (`.sheet tr { break-inside: avoid }`): لو اتكتبت على `tr` عامة بتقع على صف جدول الورقة الخارجي اللي شايل المحتوى كله، والتقرير بيحاول يتحشر في صفحة واحدة. وكمان الجدول الداخلي **مسموح** يتقسم والممنوع هو قطع الصف — منع قطع الجدول كان بينقل جدول القراءات التقنية (١٦ صف) بالكامل للصفحة اللي بعدها ويسيب نص ورقة فاضية. وآخر قسم (أسئلة المكالمة) والملاحظة بيتلفّوا في `.tail` بـ `break-inside: avoid` فبيمشوا مع بعض. والملاحظة بتقول عدد الصفحات اللي اتقريت فعلاً (`site_checks.pages_read`) مش «الصفحة الرئيسية» دايمًا. ⚠ `section(title, '')` بترجّع نص فاضي، فالعنوان بيختفي — كانت «الملخص التنفيذي» و«تحليل السيو» بيطلعوا من غير عنوان أصلاً؛ حطّ المحتوى في البارامتر التاني، ماتناديش العنوان لوحده.
- صلاحيات الدوال في Postgres: المنحة الافتراضية بتروح لـ **PUBLIC** مش للأدوار، فـ `revoke execute ... from anon` **مابيعملش حاجة** — الأمر بينجح، والعدّاد بيفضل زي ما هو، لأن anon بياخد الصلاحية من منحة PUBLIC اللي لسه مكانها (`proacl` بيبان فيها `=X/postgres`). الصح: `grant execute to authenticated, service_role` الأول، وبعدين `revoke execute from public` (083 وقعت في ده و084 صلّحتها). ⚠ وبعد أي revoke اقرا العدّاد تاني: «الأمر عدّى من غير خطأ» مش دليل إن حاجة اتغيّرت.
- أي جدول جديد في `public` يتعمل عليه RLS **في نفس الميجريشن** اللي بتعمله، مش في واحدة بعديها. `leads_archive_unreachable` اتعمل بـ create table as وفضل من غير RLS، فأي حساب تيليسيلز كان بيقرا ١٠٠٧ عميل بأسماء وتليفونات ويعدّي `can_view_lead` كلها. الفحص اللي بيمسك ده: `get_advisors(type='security')` — شغّله بعد أي ميجريشن بتعمل جداول.
- الحركة في السستم: **GSAP + Lenis** (ستاك انطلاق) في `src/lib/motion.ts`، وطبقة الـ CSS في `src/styles/animations.css` سايبة مكانها كشبكة أمان لو الجافاسكربت اتأخر. القواعد اللي الملف ماشي عليها: `prefers-reduced-motion` بيقفل كل حاجة والعناصر بتظهر في مكانها النهائي (مش مخفية)؛ السموث سكرول بيتقفل على الشاشات اللي بتتلمس (`pointer: coarse`) عشان البطارية والسكرول الطبيعي أحسن هناك؛ **ممنوع أنميشن لكل صف جدول** — الجداول بتوصل ٢٥ ألف صف وScrollTrigger لكل صف بيقتل الصفحة، فالصفوف ليها ستاجر CSS وخلاص؛ وأي عنصر جواه سكرول بتاعه (قايمة جانبية، مودال، جدول) لازم ياخد `data-lenis-prevent` وإلا بيتخانق مع Lenis.
- ⚠ SplitText في العربي: **كلمات أو سطور، مش حروف**. التقسيم بالحروف بيفصل الحروف المتصلة فـ «تسجيل» بتتعرض «ت س ج ي ل» — شكل مكسور مش أنميشن. وعند التنظيف رجّع `split.revert()` **قبل** `ctx.revert()`، والعكس بيسيب الكلمات متقطّعة في الـ DOM.
- ⚠ **نداء Supabase لازم يتعمله `await` أو `.then`** — `supabase.rpc(...)` و`supabase.from(...)` بيرجّعوا باني **كسول**، والـ fetch بيتنفّذ جوه `then()` بس (شوف `PostgrestBuilder.then` في postgrest-js). يعني `void supabase.rpc('heartbeat')` **مابيبعتش ولا طلب واحد**، من غير إيرور ولا تحذير — الكود شكله سليم وهو مش بيعمل حاجة. ده خلّى نبضة 074 مامشتغلتش ولا مرة: النقطة الخضرا مكانتش بتشتغل، و`users.last_seen_at` فضل null للكل، وجدول `work_sessions` (082) فضل فاضي والناس شغالة. الإثبات: بـ fetch مزيّف، `void rpc()` = صفر طلبات و`rpc().then()` = طلب واحد. القاعدة: مفيش «ابعت وانسى» هنا؛ لو مش عايز تستنى اكتب `.then(undefined, () => {})`.
- المهام المجدوَلة في `cron.job`: `daily-jobs` (الساعة ٥ UTC — توزيع تلقائي + تذكيرات متابعة + تذكيرات تجديد) و`expire-stale-reports` (كل ٥ دقايق). ⚠ قبل 087 الاتنين مكانوش موجودين خالص: الدوال متكتوبة من شهور ومحدش بينده عليها، فمفتاح «التوزيع التلقائي» في الشاشة كان بيشتغل كزرار من غير محرّك وراه، وتذكيرات المتابعة مكانتش هتوصل أول ما حد يحط موعد. أي دالة مكتوبة عشان الكرون لازم يتأكد إنها **في cron.job فعلاً**، مش إنها موجودة في الداتابيز.
- كرون الاكتشاف (`discovery-send` كل ٥ ثواني و`discovery-collect` كل ١٠) بيتولّع ويتطفّي لوحده من تريجر على `discovery_runs` (088). ماتوقّفهوش بإيدك: مفيش حاجة في الكود بتولّعه تاني، فالإيقاف اليدوي بيكسر أول عملية اكتشاف جاية من غير أي رسالة. ولتغيير حالة وظيفة كرون استخدم `cron.alter_job` — الكتابة المباشرة على `cron.job` مرفوضة حتى من security definer.
