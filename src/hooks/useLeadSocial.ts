// حسابات السوشيال (102) لقايمة عملاء، من خلال RPC `leads_social`.
//
// للشاشات اللي مابتقدرش تقرا `leads` مباشرة: شاشات السيلز بتقرا سنابشوت
// الاجتماعات (056) وRLS مابتسمحهالها بـ select على العملاء، فدي الطريقة
// الوحيدة إنها تعرض الحسابات بحالتها الحقيقية. نفس حل 077 للتواصل.

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabaseClient';
import { SocialMap, socialMapOf } from '../components/shared/LeadSocial';

interface SocialRow {
  lead_id: string;
  social: unknown;
  social_count: number | null;
}

export function useLeadSocial(leadIds: string[]) {
  const key = [...new Set(leadIds)].sort().join(',');
  const [state, setState] = useState<Record<string, SocialMap>>({});
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const ids = key ? key.split(',') : [];
    if (ids.length === 0) { setState({}); return; }
    // ⚠ لازم await / then — supabase.rpc باني كسول ومن غيرها مابيتبعتش ولا طلب
    const { data, error: rpcError } = await supabase.rpc('leads_social', { p_lead_ids: ids });
    if (rpcError) { setError(rpcError.message); return; }
    setError('');
    setState(Object.fromEntries(
      ((data ?? []) as SocialRow[]).map(row => [row.lead_id, socialMapOf(row)]),
    ));
  }, [key]);

  useEffect(() => { void load(); }, [load]);

  /** بعد الحفظ: حدّث الصف في مكانه بدل ما نعيد تحميل القايمة كلها. */
  const patch = (id: string, social: SocialMap) =>
    setState(cur => ({ ...cur, [id]: social }));

  const socialFor = (id: string): SocialMap => state[id] ?? {};

  return { socialFor, patch, reload: load, error };
}
