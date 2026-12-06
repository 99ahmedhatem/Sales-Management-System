import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { Button, Modal } from '../ui';
import { printReportPdf } from '../../lib/reportPdf';

export interface ReportLead {
  id: string;
  name?: string | null;
  clientCode?: string | null;
  phone?: string | null;
  website?: string | null;
  company?: string | null;
  region?: string | null;
  owner?: string | null;
}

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
 * The report, reachable from a client row without opening the client first (073).
 * One icon in the row; everything else happens in a modal over the list, so nobody
 * loses their place in a filtered page of 23k clients.
 */
export function LeadReportButton({ lead }: { lead: ReportLead }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        title={t('Client report')}
        aria-label={t('Client report')}
        onClick={e => { e.stopPropagation(); setOpen(true); }}
        className="text-[#c08bff] transition-colors hover:text-[#d9b6ff]"
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      </button>

      {open && (
        <Modal open onClose={() => setOpen(false)} title="Client report">
          <div onClick={e => e.stopPropagation()}>
            <LeadReportBody lead={lead} />
          </div>
        </Modal>
      )}
    </>
  );
}

/** Make it, read it, save it as PDF. Shared by the row button and the reports page. */
export function LeadReportBody({ lead }: { lead: ReportLead }) {
  const { t } = useI18n();
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pollRef = useRef<number | null>(null);

  const fetchReport = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_lead_report', { p_lead: lead.id });
    if (error) { setErr(error.message); return null; }
    const r = (data ?? null) as Report | null;
    setReport(r);
    return r;
  }, [lead.id]);

  useEffect(() => {
    let active = true;
    setLoading(true); setErr(''); setReport(null);
    void fetchReport().then(() => { if (active) setLoading(false); });
    return () => {
      active = false;
      if (pollRef.current) { window.clearInterval(pollRef.current); pollRef.current = null; }
    };
  }, [fetchReport]);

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
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('request_lead_report', { p_lead: lead.id });
    if (error) { setErr(error.message); setBusy(false); return; }
    const reportId = data?.report_id;
    if (!reportId) { setErr(t('Could not start the report')); setBusy(false); return; }
    const { error: fnError } = await supabase.functions.invoke('analyze-lead', { body: { report_id: reportId } });
    if (fnError) setErr(fnError.message);
    await fetchReport();
    startPolling();
  };

  const savePdf = () => {
    if (!report) return;
    const ok = printReportPdf({
      clientName: lead.name ?? '—',
      clientCode: lead.clientCode,
      phone: lead.phone,
      website: lead.website,
      company: lead.company,
      region: lead.region,
      owner: lead.owner,
      reportMd: report.report_md ?? '',
      facts: report.facts,
      generatedAt: report.finished_at,
    });
    if (!ok) setErr(t('The browser blocked the print window. Allow pop-ups for this site and try again.'));
  };

  const running = busy || report?.status === 'queued' || report?.status === 'running';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-white" dir="auto">{lead.name ?? '—'}</p>
          <p className="text-[11px] text-[#6b6b6b]" dir="ltr">
            {[lead.clientCode, lead.phone, lead.website].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {report?.status === 'done' && (
            <Button size="sm" variant="secondary" onClick={savePdf}>{t('Save as PDF')}</Button>
          )}
          <Button size="sm" disabled={running} onClick={() => void generate()}>
            {running ? t('Working…') : report ? t('New report') : t('Make a report')}
          </Button>
        </div>
      </div>

      {loading && <p className="text-xs text-[#6b6b6b]">{t('Loading…')}</p>}
      {err && <p className="text-xs text-[#ff6b6b]" dir="auto">{err}</p>}

      {running && (
        <p className="text-xs text-[#a0a0a0]">{t('Reading the site and analysing it — this takes up to a minute.')}</p>
      )}

      {!loading && !report && !running && (
        <p className="text-xs text-[#6b6b6b]">{t('No report for this client yet.')}</p>
      )}

      {report?.status === 'failed' && (
        <p className="text-xs text-[#ff6b6b]" dir="auto">
          {t('The report failed')}{report.error ? `: ${report.error}` : ''}
        </p>
      )}

      {report?.status === 'done' && (
        <>
          {report.report_md && (
            <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap rounded border border-[#2a2a2a] bg-[#0c0c0c] p-3 text-xs leading-relaxed text-[#d4d4d4]" dir="auto">
              {report.report_md}
            </pre>
          )}
          {report.finished_at && (
            <p className="text-[10px] text-[#6b6b6b]">
              {t('Generated at {when}', { when: new Date(report.finished_at).toLocaleString() })}
            </p>
          )}
        </>
      )}
    </div>
  );
}
