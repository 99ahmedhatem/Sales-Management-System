// The contact summary (073) for a list of clients, through 077's RPC.
// For screens that can't read `leads` directly — the sales and the meeting screens read
// the meeting snapshot, so this is the only way they can show the controls with real state.

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { ContactState, contactStateFromRow } from '../components/shared/ContactTracking';

interface SummaryRow {
  id: string;
  last_contact_at: string | null;
  last_channel: string | null;
  replied_at: string | null;
  is_interested: boolean | null;
  contact_attempts_count: number | null;
  next_follow_up_at: string | null;
  follow_up_note: string | null;
}

export function useContactSummary(leadIds: string[]) {
  const key = [...new Set(leadIds)].sort().join(',');
  const [state, setState] = useState<Record<string, ContactState>>({});
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const ids = key ? key.split(',') : [];
    if (ids.length === 0) { setState({}); return; }
    const { data, error: rpcError } = await supabase.rpc('leads_contact_summary', { p_lead_ids: ids });
    if (rpcError) { setError(rpcError.message); return; }
    setError('');
    setState(Object.fromEntries(((data ?? []) as SummaryRow[]).map(row => [row.id, contactStateFromRow(row)])));
  }, [key]);

  useEffect(() => { void load(); }, [load]);

  /** Keep the clicked row in step without a round trip; the controls already wrote to the database. */
  const patch = (id: string, changes: Partial<ContactState>) =>
    setState(cur => ({ ...cur, [id]: { ...(cur[id] ?? { id }), ...changes } }));

  const stateFor = (id: string): ContactState => state[id] ?? { id };

  return { stateFor, patch, reload: load, error };
}
