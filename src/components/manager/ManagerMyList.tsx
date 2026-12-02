import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { dateLocale } from '../../i18n/locale';
import { Card, Pagination, RoleBadge, SearchInput, StatusBadge, Table, Td, Tr, WebsiteLink } from '../ui';
import { TableSkeleton } from '../shared/motion';
import { ClientLink } from '../shared/AppOverlays';
import { useRealtimeRefresh } from '../../hooks/useRealtimeRefresh';

const TelesalesDashboard = lazy(() => import('../telesales/TelesalesDashboard'));

interface DistributedLead {
  id: string;
  client_code: string;
  name: string;
  phone: string | null;
  company: string | null;
  website: string | null;
  region: string | null;
  status: string;
  assigned_to: string;
  assignee_name: string | null;
  assignee_role: string | null;
  assigned_at: string | null;
}

const PAGE_SIZE = 100;

/** get_my_distributed_leads can arrive as { total, rows } or wrapped in a one-element array. */
function parseResult(data: unknown): { total: number; rows: DistributedLead[] } {
  const value = (Array.isArray(data) ? data[0] : data) as { total?: number | string; rows?: DistributedLead[] } | null;
  return { total: Number(value?.total ?? 0), rows: value?.rows ?? [] };
}

/**
 * Manager "My Queue": the clients he distributed to his team, each with the member's name (get_my_distributed_leads).
 * Second tab = his own working queue (the telesales screen, as before).
 */
export default function ManagerMyList({ userId }: { userId: string }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<'distributed' | 'mine'>('distributed');

  return (
    <div className="p-6 space-y-4">
      <div className="flex gap-1 bg-[#1a1a1a] rounded-lg p-1 w-fit">
        {([
          { key: 'distributed', label: t('Distributed to my team') },
          { key: 'mine', label: t('My own work') },
        ] as const).map(item => (
          <button
            key={item.key}
            onClick={() => setTab(item.key)}
            className={`px-4 py-1.5 text-sm rounded-md transition-all ${tab === item.key ? 'bg-[#dfff03] text-black font-medium' : 'text-[#6b6b6b] hover:text-white'}`}
          >
            {item.label}
          </button>
        ))}
      </div>
      {tab === 'distributed' ? (
        <DistributedList />
      ) : (
        <div className="-m-6">
          <Suspense fallback={<div className="p-6"><TableSkeleton /></div>}>
            <TelesalesDashboard userId={userId} role="manager" />
          </Suspense>
        </div>
      )}
    </div>
  );
}

function DistributedList() {
  const { t, lang } = useI18n();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<DistributedLead[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const request = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => setPage(0), [debouncedSearch]);

  useEffect(() => {
    const reqId = ++request.current;
    setLoading(true);
    supabase.rpc('get_my_distributed_leads', {
      p_search: debouncedSearch || null,
      p_limit: PAGE_SIZE,
      p_offset: page * PAGE_SIZE,
    }).then(({ data, error: rpcError }) => {
      if (reqId !== request.current) return; // a newer request replaced this one
      if (rpcError) setError(rpcError.message);
      else {
        setError('');
        const result = parseResult(data);
        setRows(result.rows);
        setTotal(result.total);
      }
      setLoading(false);
    });
  }, [debouncedSearch, page, version]);

  useRealtimeRefresh(['leads'], () => setVersion(v => v + 1));

  const formatDate = (value: string | null) =>
    value ? new Date(value).toLocaleString(dateLocale(lang), { dateStyle: 'medium', timeStyle: 'short' }) : '—';

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold text-white">{t('Clients distributed to my team ({n})', { n: total.toLocaleString('en-US') })}</h3>
        <SearchInput value={search} onChange={setSearch} placeholder="Search name, phone, company..." />
      </div>
      {error && <div role="alert" className="mb-3 rounded border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400 break-words">{t(error)}</div>}
      {loading && rows.length === 0 ? (
        <TableSkeleton />
      ) : rows.length === 0 ? (
        <p className="py-4 text-sm text-[#4a4a4a]">
          {debouncedSearch ? t('No clients match these filters.') : t("You haven't distributed any clients to your team yet.")}
        </p>
      ) : (
        <div>
          <Table headers={['Code', 'Name', 'Phone', 'Company', 'Website', 'Distributed to', 'Distributed on', 'Status']}>
            {rows.map(row => (
              <Tr key={row.id}>
                <Td><span className="font-mono text-xs text-[#dfff03]">{row.client_code}</span></Td>
                <Td><ClientLink leadId={row.id} className="text-white font-medium">{row.name}</ClientLink></Td>
                <Td><span dir="ltr" className="font-mono text-xs text-[#a0a0a0]">{row.phone || '—'}</span></Td>
                <Td><span className="text-xs text-[#a0a0a0]">{row.company || '—'}</span></Td>
                <Td><WebsiteLink url={row.website ?? undefined} className="text-[#a0a0a0] text-xs truncate max-w-40 inline-block" /></Td>
                <Td>
                  <div className="flex items-center gap-2 whitespace-nowrap">
                    <span className="rounded border border-[#3b82f6]/30 bg-[#3b82f6]/15 px-2 py-0.5 text-xs font-medium text-[#60a5fa]">
                      {row.assignee_name || '—'}
                    </span>
                    {row.assignee_role && <RoleBadge role={row.assignee_role} />}
                  </div>
                </Td>
                <Td><span className="whitespace-nowrap text-xs text-[#a0a0a0]">{formatDate(row.assigned_at)}</span></Td>
                <Td><StatusBadge status={row.status} /></Td>
              </Tr>
            ))}
          </Table>
          <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
        </div>
      )}
    </Card>
  );
}
