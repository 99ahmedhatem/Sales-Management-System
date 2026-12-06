import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { Button, Card, Select, Table, Td } from '../ui';
import { ClientLink } from './AppOverlays';

interface FollowUpRow {
  id: string;
  client_code: string | null;
  name: string | null;
  phone: string | null;
  company: string | null;
  next_follow_up_at: string;
  follow_up_note: string | null;
  last_contact_at: string | null;
  last_channel: string | null;
  replied_at: string | null;
  is_interested: boolean | null;
  owner_name: string | null;
  is_due: boolean;
}

const WINDOW_OPTIONS = [
  { value: 'due', label: 'Due now' },
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'Next 7 days' },
  { value: 'all', label: 'All upcoming' },
];

function cutoffFor(win: string): string | null {
  const d = new Date();
  if (win === 'due') return d.toISOString();
  if (win === 'today') { d.setHours(23, 59, 59, 999); return d.toISOString(); }
  if (win === 'week') { d.setDate(d.getDate() + 7); return d.toISOString(); }
  return null; // all upcoming — the RPC's own default window is a day, so send a far date
}

/**
 * The follow-ups screen (073): clients with a follow-up date, soonest first.
 * Scope comes from the database — your own, your team's for a manager, everything for an admin.
 */
export default function FollowUps() {
  const { t } = useI18n();
  const [rows, setRows] = useState<FollowUpRow[] | null>(null);
  const [win, setWin] = useState('week');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    const cutoff = win === 'all'
      ? new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString()
      : cutoffFor(win);
    const { data, error } = await supabase.rpc('my_follow_ups', { p_until: cutoff, p_limit: 200 });
    setLoading(false);
    if (error) { setErr(error.message); setRows(null); return; }
    setRows((data ?? []) as FollowUpRow[]);
  }, [win]);

  useEffect(() => { void load(); }, [load]);

  const clearFollowUp = async (id: string) => {
    const { error } = await supabase.rpc('set_follow_up', { p_lead: id, p_at: null, p_note: null });
    if (error) { setErr(error.message); return; }
    await load();
  };

  const dueCount = rows?.filter(r => r.is_due).length ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">{t('Follow-ups')}</h2>
          <p className="text-xs text-[#6b6b6b]">
            {dueCount > 0
              ? t('{n} due now', { n: dueCount })
              : t('Nothing due right now')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={win} onChange={setWin} options={WINDOW_OPTIONS} className="w-40" />
          <Button size="sm" variant="secondary" onClick={() => void load()}>{t('Refresh')}</Button>
        </div>
      </div>

      {err && <Card><p className="text-sm text-[#ff6b6b]" dir="auto">{err}</p></Card>}
      {loading && <Card><p className="text-sm text-[#6b6b6b]">{t('Loading…')}</p></Card>}

      {!loading && rows && rows.length === 0 && (
        <Card><p className="text-sm text-[#6b6b6b]">{t('No follow-ups in this period.')}</p></Card>
      )}

      {!loading && rows && rows.length > 0 && (
        <Card>
          <Table headers={['Client', 'Follow-up', 'Note', 'Last contact', 'Replied', 'Interest', 'Owner', '']}>
            {rows.map(r => (
              <tr key={r.id} className="border-b border-[#1c1c1c] last:border-0">
                <Td>
                  <ClientLink leadId={r.id}>
                    <span className="text-sm text-white">{r.name ?? '—'}</span>
                  </ClientLink>
                  <div className="text-[10px] text-[#6b6b6b]" dir="ltr">{r.client_code ?? ''} {r.phone ?? ''}</div>
                </Td>
                <Td>
                  <span className={r.is_due ? 'text-[#ff9f43]' : 'text-[#a0a0a0]'}>
                    {new Date(r.next_follow_up_at).toLocaleString()}
                  </span>
                </Td>
                <Td><span className="text-xs text-[#a0a0a0]" dir="auto">{r.follow_up_note ?? '—'}</span></Td>
                <Td>
                  <span className="text-xs text-[#a0a0a0]">
                    {r.last_contact_at ? new Date(r.last_contact_at).toLocaleDateString() : '—'}
                    {r.last_channel ? ` · ${t(r.last_channel === 'call' ? 'Call' : 'WhatsApp')}` : ''}
                  </span>
                </Td>
                <Td>{r.replied_at
                  ? <span className="text-xs text-[#64dc78]">{t('Replied')}</span>
                  : <span className="text-xs text-[#6b6b6b]">—</span>}</Td>
                <Td>{r.is_interested === true
                  ? <span className="text-xs text-[#dfff03]">{t('Interested')}</span>
                  : r.is_interested === false
                    ? <span className="text-xs text-[#ff6b6b]">{t('Not interested')}</span>
                    : <span className="text-xs text-[#6b6b6b]">—</span>}</Td>
                <Td><span className="text-xs text-[#a0a0a0]">{r.owner_name ?? '—'}</span></Td>
                <Td>
                  <button type="button" onClick={() => void clearFollowUp(r.id)}
                    className="rounded border border-[#2a2a2a] px-2 py-0.5 text-[11px] text-[#6b6b6b] hover:text-white">
                    {t('Done')}
                  </button>
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </div>
  );
}
