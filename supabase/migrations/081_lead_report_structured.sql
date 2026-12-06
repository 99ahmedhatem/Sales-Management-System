-- 081: lead_reports.report_json — the report as sections, not as a wall of Markdown.
--
-- Why: the PDF has to come out looking like Intillaq's own reports (executive summary,
-- a numbers table, a ✓/✗ diagnosis in two columns, a conclusion callout, named technical
-- issues, numbered recommendations). Parsing that back out of free Markdown is guesswork,
-- and any drift in how the model formats a heading breaks the layout silently. The model
-- now returns fixed fields and the document lays itself out.
--
-- report_md stays: it is the readable fallback when the model returns something unparsable,
-- and every report written before this migration has only that.
--
-- get_lead_report returns to_jsonb(r) over the whole row, so it carries the new column
-- without any change.

alter table public.lead_reports add column if not exists report_json jsonb;

comment on column public.lead_reports.report_json is
  'The report as structured sections (summary, works, fails, verdict, issues, recommendations, questions) so the PDF lays itself out instead of parsing Markdown. report_md stays as the readable fallback and for older reports.';
