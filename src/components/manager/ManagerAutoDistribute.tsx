import { useEffect, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { Button, Card, Input, RoleBadge, Select, useConfirm } from '../ui';
import { QUALITY_FILTER_OPTIONS, REGION_OPTIONS } from '../shared/DistributeLeadsModal';
import { toast } from '../shared/toast';

export interface TeamAgent { id: string; fullName: string; role: string }
interface ResultRow { user_id: string | null; assigned_count: number }

const positiveInt = (value: string) => {
  const n = Math.floor(Number(value));
  return value.trim() && n > 0 ? n : null;
};

/** A scalar RPC result can arrive as a number, a numeric string, or a one-row table. */
function toCount(data: unknown): number {
  const value = Array.isArray(data) ? Object.values((data[0] ?? {}) as Record<string, unknown>)[0] : data;
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** "Name N, name M" from distribution result rows (user_id null = could not be distributed). */
export function resultSummary(rows: ResultRow[], nameOf: (id: string) => string) {
  return rows.filter(r => r.user_id && r.assigned_count > 0).map(r => `${nameOf(r.user_id!)} ${r.assigned_count}`).join('، ');
}

/**
 * Manager auto distribution: the source is the fully unassigned leads (assigned_to is null), not the manager's own,
 * spread evenly over the chosen team members. count_unassigned_leads previews, distribute_unassigned_leads moves.
 */
export default function ManagerAutoDistribute({ team, onDone }: { team: TeamAgent[]; onDone: () => void }) {
  const { t } = useI18n();
  const { confirm, confirmUi } = useConfirm();
  const [count, setCount] = useState('100');
  const [country, setCountry] = useState('');
  const [quality, setQuality] = useState('');
  const [maxPer, setMaxPer] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [available, setAvailable] = useState<number | null>(null);
  const [counting, setCounting] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [summary, setSummary] = useState('');
  const [countVersion, setCountVersion] = useState(0);

  // Everyone in the team is picked by default; members who left the team drop out
  const teamKey = team.map(a => a.id).join(',');
  useEffect(() => {
    setPicked(prev => {
      const ids = team.map(a => a.id);
      const kept = prev.filter(id => ids.includes(id));
      return kept.length ? kept : ids;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamKey]);

  useEffect(() => {
    let active = true;
    setCounting(true);
    supabase.rpc('count_unassigned_leads', { p_country: country || null, p_quality: quality || null }).then(({ data, error: rpcError }) => {
      if (!active) return;
      if (rpcError) { setError(rpcError.message); setAvailable(null); }
      else setAvailable(toCount(data));
      setCounting(false);
    });
    return () => { active = false; };
  }, [country, quality, countVersion]);

  const toggle = (id: string) => setPicked(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  const countN = positiveInt(count);
  const maxPerN = positiveInt(maxPer);
  const planned = Math.min(countN ?? Infinity, available ?? Infinity, maxPerN ? maxPerN * picked.length : Infinity);
  const plannedCount = Number.isFinite(planned) ? planned : 0;
  const nameOf = (id: string) => team.find(a => a.id === id)?.fullName ?? '—';

  const distribute = async () => {
    if (!picked.length || !countN || running) return;
    if (!(await confirm({ message: t('Distribute {n} leads to {k} agents?', { n: plannedCount.toLocaleString('en-US'), k: picked.length }), confirmLabel: 'Distribute' }))) return;
    setRunning(true);
    setError('');
    setSummary('');
    const { data, error: rpcError } = await supabase.rpc('distribute_unassigned_leads', {
      p_user_ids: picked,
      p_limit: countN,
      p_country: country || null,
      p_quality: quality || null,
      p_max_per_user: maxPerN,
    });
    setRunning(false);
    if (rpcError) { setError(rpcError.message); return; }
    const rows = ((data ?? []) as ResultRow[]).map(r => ({ user_id: r.user_id, assigned_count: Number(r.assigned_count) }));
    const total = rows.filter(r => r.user_id).reduce((s, r) => s + r.assigned_count, 0);
    const text = total
      ? t('{n} clients distributed: {list}', { n: total.toLocaleString('en-US'), list: resultSummary(rows, nameOf) })
      : t('No clients were distributed (none match, or everyone reached the limit).');
    setSummary(text);
    toast(text, total > 0);
    setCountVersion(v => v + 1);
    onDone();
  };

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-white">{t('Auto distribution')}</h3>
          <p className="mt-0.5 text-xs text-[#6b6b6b]">{t('Takes unassigned clients and spreads them evenly over the team members you choose.')}</p>
        </div>
        <span className="rounded bg-[#dfff03]/10 px-2 py-1 text-xs text-[#dfff03]" aria-live="polite">
          {counting ? t('Counting...') : available === null ? '—' : t('{n} available to distribute', { n: available.toLocaleString('en-US') })}
        </span>
      </div>

      {error && <div role="alert" className="mb-3 rounded border border-[#ff6464]/30 bg-[#ff6464]/10 p-3 text-sm text-[#ff8888] break-words">{t(error)}</div>}
      {summary && <div className="mb-3 rounded border border-[#64dc78]/30 bg-[#64dc78]/10 p-3 text-sm text-[#64dc78]">{summary}</div>}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs text-[#a0a0a0]">{t('Team members')}</span>
            {team.length > 0 && (
              <button type="button" onClick={() => setPicked(picked.length === team.length ? [] : team.map(a => a.id))} className="text-xs text-[#dfff03] hover:underline">
                {picked.length === team.length ? t('Clear all') : t('Select all')}
              </button>
            )}
          </div>
          {team.length === 0 ? (
            <p className="text-sm text-[#6b6b6b]">{t('No active team members to distribute to.')}</p>
          ) : (
            <div className="max-h-56 space-y-1 overflow-y-auto">
              {team.map(a => (
                <label key={a.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-[#2a2a2a] bg-[#1a1a1a] p-2.5 hover:border-[#3a3a3a]">
                  <input type="checkbox" checked={picked.includes(a.id)} onChange={() => toggle(a.id)} className="accent-[#dfff03]" />
                  <span className="text-sm text-white">{a.fullName}</span>
                  <RoleBadge role={a.role} />
                </label>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs text-[#a0a0a0]">{t('Number of clients')}</span>
              <Input type="number" value={count} onChange={setCount} placeholder="100" className="w-full" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[#a0a0a0]">{t('Max per agent')}</span>
              <Input type="number" value={maxPer} onChange={setMaxPer} placeholder={t('No limit')} className="w-full" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[#a0a0a0]">{t('Country')}</span>
              <Select value={country} onChange={setCountry} options={REGION_OPTIONS} className="w-full" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs text-[#a0a0a0]">{t('Data Quality')}</span>
              <Select value={quality} onChange={setQuality} options={QUALITY_FILTER_OPTIONS} className="w-full" />
            </label>
          </div>
          <Button
            variant="primary"
            disabled={running || counting || !picked.length || !countN || plannedCount === 0}
            onClick={() => void distribute()}
          >
            {running ? t('Distributing...') : t('Distribute automatically ({n})', { n: plannedCount.toLocaleString('en-US') })}
          </Button>
        </div>
      </div>
      {confirmUi}
    </Card>
  );
}
