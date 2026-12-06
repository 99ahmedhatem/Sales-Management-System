import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { Button, Card, SearchInput, Table, Td, Tr } from '../ui';
import { TableSkeleton } from './motion';
import { ClientLink } from './AppOverlays';
import { printReportPdf } from '../../lib/reportPdf';

interface LeadHit {
  id: string;
  client_code: string | null;
  name: string | null;
  phone: string | null;
  company: string | null;
  website: string | null;
  region: string | null;
  status: string | null;
  owner_name: string | null;
  report_status: 'queued' | 'running' | 'done' | 'failed' | null;
  report_at: string | null;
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
 * The client reports page (073, standalone): search a client, make the report and read it
 * without opening the client card first. Every role gets it — the scope comes from the
 * database (078 search_my_leads), which applies the same rules as can_view_lead, so a
 * telesales finds their own clients and a sales only the ones they have a meeting on.
 */
export default function ClientReports() {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [hits, setHits] = useState<LeadHit[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const [selected, setSelected] = useState<LeadHit | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    supabase.rpc('search_my_leads', { p_q: debounced || null, p_limit: 30 }).then(({ data, error }) => {
      if (!active) return;
      setLoading(false);
      if (error) { setErr(error.message); setHits(null); return; }
      setErr('');
      setHits((data ?? []) as LeadHit[]);
    });
    return () => { active = false; };
  }, [debounced]);

  return (
    <div className="space-y-4 p-6">
      <div>
        <h2 className="text-lg font-semibold text-white">{t('Client reports')}</h2>
        <p className="text-xs text-[#6b6b6b]">
          {t('Search a client, make the report, read it and save it as PDF — no need to open the client first.')}
        </p>
      </div>

      <Card>
        <SearchInput value={search} onChange={setSearch} placeholder="Search name, phone, company, code or website..." />

        {err && <p className="mt-3 text-sm text-[#ff6b6b]" dir="auto">{err}</p>}
        {loading && <div className="mt-3"><TableSkeleton rows={4} /></div>}

        {!loading && hits && hits.length === 0 && (
          <p className="py-4 text-sm text-[#6b6b6b]">
            {debounced ? t('No clients match this search.') : t('No clients to show.')}
          </p>
        )}

        {!loading && hits && hits.length > 0 && (
          <div className="mt-3">
            <Table headers={['Code', 'Client', 'Phone', 'Owner', 'Report', '']}>
              {hits.map(h => (
                <Tr key={h.id} onClick={() => setSelected(h)}>
                  <Td><span className="font-mono text-xs text-[#dfff03]">{h.client_code ?? '—'}</span></Td>
                  <Td>
                    <ClientLink leadId={h.id} className="text-sm font-medium text-white">{h.name ?? '—'}</ClientLink>
                    {h.website && <div className="text-[10px] text-[#6b6b6b]" dir="ltr">{h.website}</div>}
                  </Td>
                  <Td><span className="font-mono text-xs text-[#a0a0a0]" dir="ltr">{h.phone ?? '—'}</span></Td>
                  <Td><span className="text-xs text-[#a0a0a0]">{h.owner_name ?? '—'}</span></Td>
                  <Td><ReportBadge status={h.report_status} at={h.report_at} /></Td>
                  <Td>
                    {/* The row itself opens the report; this is just the obvious way in. */}
                    <span onClick={ev => ev.stopPropagation()}>
                      <Button size="sm" variant="secondary" onClick={() => setSelected(h)}>
                        {t('Open')}
                      </Button>
                    </span>
                  </Td>
                </Tr>
              ))}
            </Table>
          </div>
        )}
      </Card>

      {selected && <ReportPane lead={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function ReportBadge({ status, at }: { status: LeadHit['report_status']; at: string | null }) {
  const { t } = useI18n();
  if (!status) return <span className="text-xs text-[#4a4a4a]">—</span>;
  const map: Record<string, [string, string]> = {
    done: ['#64dc78', t('Ready')],
    failed: ['#ff6b6b', t('Failed')],
    queued: ['#ffc832', t('Waiting')],
    running: ['#ffc832', t('Working…')],
  };
  const [color, label] = map[status] ?? ['#6b6b6b', status];
  return (
    <span className="whitespace-nowrap text-xs" style={{ color }}>
      {label}
      {at && <span className="ms-1 text-[10px] text-[#6b6b6b]">{new Date(at).toLocaleDateString()}</span>}
    </span>
  );
}

/** The report itself: make it, read it, save it as PDF. */
function ReportPane({ lead, onClose }: { lead: LeadHit; onClose: () => void }) {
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
    if (!report?.report_md && !report?.facts) return;
    const ok = printReportPdf({
      clientName: lead.name ?? '—',
      clientCode: lead.client_code,
      phone: lead.phone,
      website: lead.website,
      company: lead.company,
      region: lead.region,
      owner: lead.owner_name,
      reportMd: report.report_md ?? '',
      facts: report.facts,
      generatedAt: report.finished_at,
    });
    if (!ok) setErr(t('The browser blocked the print window. Allow pop-ups for this site and try again.'));
  };

  const running = busy || report?.status === 'queued' || report?.status === 'running';

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-white" dir="auto">{lead.name ?? '—'}</h3>
          <p className="text-[11px] text-[#6b6b6b]" dir="ltr">
            {[lead.client_code, lead.phone, lead.website].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {report?.status === 'done' && (
            <Button size="sm" variant="secondary" onClick={savePdf}>{t('Save as PDF')}</Button>
          )}
          <Button size="sm" disabled={running} onClick={() => void generate()}>
            {running ? t('Working…') : report ? t('New report') : t('Make a report')}
          </Button>
          <Button size="sm" variant="ghost" onClick={onClose}>{t('Close')}</Button>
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
        <div className="space-y-3">
          {report.report_md && (
            <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded border border-[#2a2a2a] bg-[#0c0c0c] p-3 text-xs leading-relaxed text-[#d4d4d4]" dir="auto">
              {report.report_md}
            </pre>
          )}
          {report.finished_at && (
            <p className="text-[10px] text-[#6b6b6b]">
              {t('Generated at {when}', { when: new Date(report.finished_at).toLocaleString() })}
            </p>
          )}
        </div>
      )}
    </Card>
  );
}
