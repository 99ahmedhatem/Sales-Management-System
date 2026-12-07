import { useEffect, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { Button, Modal } from '../ui';

/**
 * نقل عملاء موظف لموظف تاني — أو فكّهم للمخزن العام.
 *
 * ⚠ `reassign_user_leads` كانت موجودة في الداتابيز من غير زرار. يعني لما موظف يسيب
 * الشغل، عملاءه بيفضلوا متعلّقين باسمه: مش بيظهروا لحد، ومحدش بيتابعهم، والسستم من بره
 * شكله سليم. ده النوع اللي بيتكشف بعد شهر لما حد يسأل «العملاء دول راحوا فين؟».
 *
 * الصلاحيات في الدالة نفسها: الأدمن أي حد، والمدير فريقه بس، والهدف لازم يكون موظف
 * نشط يقدر يشوفه. والواجهة بتعرض رسالتها زي ما هي.
 */

interface Target { id: string; full_name: string; role: string }

export default function ReassignLeadsModal({
  open, onClose, fromUserId, fromUserName, onDone,
}: {
  open: boolean;
  onClose: () => void;
  fromUserId: string;
  fromUserName: string;
  onDone?: (moved: number) => void;
}) {
  const { t } = useI18n();
  const [targets, setTargets] = useState<Target[]>([]);
  const [toUser, setToUser] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [count, setCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(''); setDone(null); setToUser(''); setOnlyOpen(true);

    void (async () => {
      const [people, open_, all] = await Promise.all([
        supabase.from('users').select('id, full_name, role')
          .in('role', ['telesales', 'sales_telesales', 'manager', 'admin'])
          .eq('status', 'active').order('full_name'),
        // الحالات دي هي نفسها اللي الدالة بتعتبرها «مقفولة» — لو اتغيّرت هناك، غيّرها هنا
        supabase.from('leads').select('id', { count: 'exact', head: true })
          .eq('assigned_to', fromUserId)
          .not('status', 'in', '("Subscribed","Converted","Did Not Subscribe","Not Interested")'),
        supabase.from('leads').select('id', { count: 'exact', head: true }).eq('assigned_to', fromUserId),
      ]);
      if (people.error) { setError(people.error.message); return; }
      setTargets(((people.data ?? []) as Target[]).filter(u => u.id !== fromUserId));
      setCount(onlyOpen ? (open_.count ?? 0) : (all.count ?? 0));
    })();
    // العدّ بيتغيّر مع onlyOpen تحت، فمش محتاجينه في الاعتماديات هنا
  }, [open, fromUserId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    void (async () => {
      const q = supabase.from('leads').select('id', { count: 'exact', head: true }).eq('assigned_to', fromUserId);
      const { count: n } = await (onlyOpen
        ? q.not('status', 'in', '("Subscribed","Converted","Did Not Subscribe","Not Interested")')
        : q);
      setCount(n ?? 0);
    })();
  }, [open, onlyOpen, fromUserId]);

  async function run() {
    setBusy(true); setError('');
    const { data, error: rpcError } = await supabase.rpc('reassign_user_leads', {
      p_from_user: fromUserId,
      p_to_user: toUser || null,
      p_only_open: onlyOpen,
    });
    setBusy(false);
    if (rpcError) { setError(rpcError.message); return; }
    const moved = Number(data ?? 0);
    setDone(moved);
    onDone?.(moved);
  }

  const targetName = targets.find(x => x.id === toUser)?.full_name ?? '';

  return (
    <Modal open={open} onClose={onClose} title="Move this person's clients">
      <div className="space-y-4">
        <p className="text-sm text-[#a0a0a0]">
          {t('Clients currently assigned to {name}.', { name: fromUserName })}{' '}
          <span className="text-white">{count == null ? '…' : t('{n} clients', { n: count })}</span>
        </p>

        <label className="flex items-center gap-2 text-sm text-[#d0d0d0]">
          <input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} />
          {t('Open clients only (leave closed ones with their history)')}
        </label>

        <label className="block text-xs text-[#a0a0a0]">{t('Move to')}
          <select
            value={toUser}
            onChange={e => setToUser(e.target.value)}
            className="mt-1 w-full rounded border border-[#2a2a2a] bg-[#1a1a1a] px-2 py-1.5 text-sm text-white"
          >
            <option value="">{t('— Back to the unassigned pool —')}</option>
            {targets.map(u => <option key={u.id} value={u.id}>{u.full_name}</option>)}
          </select>
        </label>

        {error && <div role="alert" className="rounded bg-[#ff6464]/10 p-2 text-sm text-[#ff8888]">{t(error)}</div>}

        {done != null ? (
          <div className="rounded bg-[#64dc78]/10 p-3 text-sm text-[#64dc78]">
            {done === 0
              ? t('Nothing to move — this person has no matching clients.')
              : t('{n} clients moved.', { n: done })}
          </div>
        ) : (
          <p className="text-xs text-[#6b6b6b]">
            {toUser
              ? t('Each client is logged as reassigned, and {name} gets a notification.', { name: targetName })
              : t('The clients go back to the unassigned pool and can be distributed again.')}
          </p>
        )}

        <div className="flex gap-2 pt-1">
          {done == null && (
            <Button variant="primary" disabled={busy || count === 0} onClick={() => void run()}>
              {busy ? t('Moving…') : t('Move clients')}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>{t(done == null ? 'Cancel' : 'Close')}</Button>
        </div>
      </div>
    </Modal>
  );
}
