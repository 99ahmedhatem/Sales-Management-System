import { useEffect, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { Button, Card, SearchInput, Table, Td, Tr } from '../ui';
import { TableSkeleton } from './motion';
import { ClientLink } from './AppOverlays';
import { LeadReportBody } from './LeadReportButton';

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

      {selected && (
        <Card>
          <div className="mb-3 flex justify-end">
            <Button size="sm" variant="ghost" onClick={() => setSelected(null)}>{t('Close')}</Button>
          </div>
          <LeadReportBody
            lead={{ id: selected.id, name: selected.name, clientCode: selected.client_code,
                    phone: selected.phone, website: selected.website, company: selected.company,
                    region: selected.region, owner: selected.owner_name }}
          />
        </Card>
      )}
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
