import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { Button } from '../ui';

interface Report {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  report_md: string | null;
  facts: Record<string, unknown> | null;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}

/**
 * "Make a report" (073): collects the client's site facts — platform, social accounts,
 * tracking pixels, domain age — and has Claude turn them into a sales brief.
 *
 * request_lead_report queues it, the edge function does the work, and we poll
 * get_lead_report until it lands. A report already running is reused, not duplicated.
 */
export function LeadReportPanel({ leadId }: { leadId: string }) {
  const { t } = useI18n();
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(false);
  const pollRef = useRef<number | null>(null);

  const fetchReport = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_lead_report', { p_lead: leadId });
    if (error) { setErr(error.message); return null; }
    setReport((data ?? null) as Report | null);
    return (data ?? null) as Report | null;
  }, [leadId]);

  useEffect(() => {
    let active = true;
    void fetchReport().then(() => { if (active) setLoading(false); });
    return () => {
      active = false;
      if (pollRef.current) window.clearInterval(pollRef.current);
    };
  }, [fetchReport]);

  // While one is running, check every 3s and stop as soon as it finishes.
  const startPolling = useCallback(() => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    let tries = 0;
    pollRef.current = window.setInterval(() => {
      tries += 1;
      void fetchReport().then(r => {
        const settled = r && (r.status === 'done' || r.status === 'failed');
        if ((settled || tries > 40) && pollRef.current) {
          window.clearInterval(pollRef.current);
          pollRef.current = null;
          setBusy(false);
        }
      });
    }, 3000);
  }, [fetchReport]);

  const generate = async () => {
    setBusy(true); setErr(''); setOpen(true);
    const { data, error } = await supabase.rpc('request_lead_report', { p_lead: leadId });
    if (error) { setErr(error.message); setBusy(false); return; }
    const reportId = data?.report_id;
    if (!reportId) { setErr(t('Could not start the report')); setBusy(false); return; }

    // The edge function runs the analysis; it is invoked with the signed-in user's token.
    const { error: fnError } = await supabase.functions.invoke('analyze-lead', { body: { report_id: reportId } });
    if (fnError) setErr(fnError.message);
    await fetchReport();
    startPolling();
  };

  const running = busy || report?.status === 'queued' || report?.status === 'running';

  return (
    <div className="rounded-lg border border-[#2a2a2a] bg-[#111] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-medium text-white">{t('Client report')}</h4>
          <p className="text-[11px] text-[#6b6b6b]">
            {t('Site, platform, social accounts, ad pixels and domain age — analysed for the call.')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {report && report.status === 'done' && (
            <Button size="sm" variant="secondary" onClick={() => setOpen(o => !o)}>
              {open ? t('Hide') : t('Show report')}
            </Button>
          )}
          <Button size="sm" disabled={running} onClick={() => void generate()}>
            {running ? t('Working…') : report ? t('New report') : t('Make a report')}
          </Button>
        </div>
      </div>

      {loading && <p className="mt-2 text-xs text-[#6b6b6b]">{t('Loading…')}</p>}
      {err && <p className="mt-2 text-xs text-[#ff6b6b]" dir="auto">{err}</p>}

      {running && (
        <p className="mt-2 text-xs text-[#a0a0a0]">
          {t('Reading the site and analysing it — this takes up to a minute.')}
        </p>
      )}

      {report?.status === 'failed' && (
        <p className="mt-2 text-xs text-[#ff6b6b]" dir="auto">
          {t('The report failed')}{report.error ? `: ${report.error}` : ''}
        </p>
      )}

      {open && report?.status === 'done' && (
        <div className="mt-3 space-y-3">
          {report.report_md && (
            <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded border border-[#2a2a2a] bg-[#0c0c0c] p-3 text-xs leading-relaxed text-[#d4d4d4]" dir="auto">
              {report.report_md}
            </pre>
          )}
          {report.facts && <ReportFacts facts={report.facts} />}
          {report.finished_at && (
            <p className="text-[10px] text-[#6b6b6b]">
              {t('Generated at {when}', { when: new Date(report.finished_at).toLocaleString() })}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** The raw facts behind the analysis, so nobody has to trust it blind. */
function ReportFacts({ facts }: { facts: Record<string, unknown> }) {
  const { t } = useI18n();
  const domain = facts.domain as { age_years?: number; registrar?: string; registered?: string } | undefined;
  const social = (facts.social ?? {}) as Record<string, string>;
  const tags = (facts.marketing_tags ?? []) as string[];

  return (
    <div className="grid gap-2 text-xs sm:grid-cols-2">
      <Fact label={t('Platform')} value={(facts.platform as string) ?? '—'} />
      <Fact
        label={t('Domain age')}
        value={domain?.age_years != null ? t('{n} years', { n: domain.age_years }) : '—'}
        hint={domain?.registrar ?? undefined}
      />
      <div className="sm:col-span-2">
        <span className="text-[#6b6b6b]">{t('Social accounts')}: </span>
        {Object.keys(social).length === 0 ? (
          <span className="text-[#6b6b6b]">—</span>
        ) : (
          Object.entries(social).map(([k, url]) => (
            <a key={k} href={url} target="_blank" rel="noreferrer"
              className="me-1.5 inline-block text-[#dfff03] hover:underline">{k}</a>
          ))
        )}
      </div>
      <div className="sm:col-span-2">
        <span className="text-[#6b6b6b]">{t('Tracking pixels')}: </span>
        <span className="text-[#d4d4d4]">{tags.length ? tags.join(' · ') : t('none found')}</span>
      </div>
    </div>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div>
      <span className="text-[#6b6b6b]">{label}: </span>
      <span className="text-[#d4d4d4]">{value}</span>
      {hint && <span className="text-[#6b6b6b]"> ({hint})</span>}
    </div>
  );
}
