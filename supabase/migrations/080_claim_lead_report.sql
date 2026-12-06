-- 080: claim_lead_report — the database decides who may run a report, not the Edge Function.
--
-- The bug: analyze-lead compared `lead_reports.requested_by` with the id behind the caller's
-- token and answered 403 when they differed. But `request_lead_report` stamps the row with
-- `acting_uid()`, which resolves admin impersonation, while /auth/v1/user always returns the
-- real signed-in user. So an admin impersonating a telesales created a row owned by the
-- telesales and then got "not your report" from his own request — the report sat `queued`
-- forever and the button looked dead for every user the admin tested as.
--
-- Comparing ids in the function was the mistake: the rule already exists in the database as
-- `can_view_lead`. This RPC moves the decision back there and hands the function the lead it
-- needs in the same call. The Edge Function calls it with the CALLER's token (not the service
-- key), so `auth.uid()` / `acting_uid()` resolve exactly as they do in the browser.
--
-- Side effect, deliberate: ownership is no longer "whoever pressed the button first". Anyone
-- who may see the client may run that client's queued report, so a report left queued by one
-- user can be finished by another instead of blocking the client for five minutes.

create or replace function public.claim_lead_report(p_report uuid)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare r record; l record;
begin
  select id, lead_id, status into r from public.lead_reports where id = p_report;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if not public.can_view_lead(r.lead_id) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  -- Already running or settled: the caller is allowed, there is just nothing to start.
  if r.status <> 'queued' then
    return jsonb_build_object('ok', false, 'reason', 'not_queued', 'status', r.status);
  end if;

  update public.lead_reports set status = 'running' where id = r.id;

  select id, name, company, website, phone, email, region, lead_types, is_b2b, source, notes, client_code
    into l from public.leads where id = r.lead_id;

  return jsonb_build_object('ok', true, 'lead', to_jsonb(l));
end $function$;

revoke all on function public.claim_lead_report(uuid) from public;
grant execute on function public.claim_lead_report(uuid) to authenticated;

comment on function public.claim_lead_report(uuid) is
  'Starts a queued lead report for any caller who may see the client (can_view_lead, so impersonation works) and returns the lead. Called by the analyze-lead Edge Function with the caller''s own token.';
