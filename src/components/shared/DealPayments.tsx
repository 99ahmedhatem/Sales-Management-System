import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { useRealtimeRefresh } from '../../hooks/useRealtimeRefresh';
import { formatSar } from '../../lib/format';
import { Button, useConfirm } from '../ui';

/**
 * دفعات الصفقة — تسجيل وتأكيد.
 *
 * ⚠ الدالتين `record_payment` و`confirm_payment` كانوا موجودين في الداتابيز من غير ولا
 * حرف في الواجهة. عدد الصفقات كان صفر، فالفجوة مكانتش بتبان؛ وأول ما أول عميل يدفع
 * قسط مكانش فيه مكان يتسجّل فيه، وكل اللي فوقه (حالة القسط، العمولات، الـ payroll)
 * مبني على الدفعات دي. ده اللي الشاشة دي بتقفله.
 *
 * القواعد كلها في الداتابيز مش هنا: `can_access_deal` بتحدد مين يسجّل، والصفقة لازم
 * تكون معتمدة، والمبلغ مايعدّيش المتبقي، وسعر الصرف الأدمن بس اللي يعدّله، والتأكيد
 * للأدمن لوحده. الواجهة بتعرض رسالة الداتابيز زي ما هي بدل ما تخترع تحقق تاني يتعارض معاها.
 */

interface Payment {
  id: string;
  amount: number;
  currency: 'SAR' | 'EGP';
  amount_sar: number | null;
  method: string;
  reference: string | null;
  paid_at: string;
  confirmed: boolean;
  confirmed_at: string | null;
}

const METHODS: [string, string][] = [
  ['bank_transfer', 'Bank transfer'],
  ['cash', 'Cash'],
  ['card', 'Card'],
  ['cheque', 'Cheque'],
  ['other', 'Other'],
];

const todayLocalIso = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

export default function DealPayments({
  dealId, priceSar, dealStatus, isAdmin,
}: { dealId: string; priceSar: number; dealStatus: string; isAdmin: boolean }) {
  const { t } = useI18n();
  const { confirm, confirmUi } = useConfirm();
  const [rows, setRows] = useState<Payment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'' | 'save' | 'confirm'>('');

  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState<'SAR' | 'EGP'>('SAR');
  const [method, setMethod] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const [paidAt, setPaidAt] = useState(todayLocalIso());

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: readError } = await supabase
      .from('payments')
      .select('id, amount, currency, amount_sar, method, reference, paid_at, confirmed, confirmed_at')
      .eq('deal_id', dealId)
      .order('paid_at', { ascending: false });
    if (readError) setError(readError.message);
    else { setError(''); setRows((data ?? []) as Payment[]); }
    setLoading(false);
  }, [dealId]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeRefresh(['payments'], () => void load());

  // المؤكَّد هو اللي بيتحسب؛ اللي لسه مستني تأكيد بيتعرض لوحده عشان الرقم ما يضلّلش
  const confirmedSar = rows.filter(r => r.confirmed).reduce((s, r) => s + Number(r.amount_sar ?? 0), 0);
  const pendingSar = rows.filter(r => !r.confirmed).reduce((s, r) => s + Number(r.amount_sar ?? 0), 0);
  const remaining = Math.max(0, Math.round((priceSar - confirmedSar - pendingSar) * 100) / 100);
  const canRecord = dealStatus === 'approved' || dealStatus === 'active';

  async function save() {
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) { setError(t('Amount must be positive')); return; }
    setBusy('save');
    setError('');
    const { error: rpcError } = await supabase.rpc('record_payment', {
      p_deal_id: dealId,
      p_amount: value,
      p_currency: currency,
      p_method: method,
      p_reference: reference.trim() || null,
      p_paid_at: new Date(`${paidAt}T12:00:00`).toISOString(),
    });
    setBusy('');
    if (rpcError) { setError(rpcError.message); return; }
    setOpen(false);
    setAmount(''); setReference('');
    await load();
  }

  async function confirmOne(p: Payment) {
    const label = `${p.amount} ${p.currency}`;
    if (busy || !(await confirm({
      message: t('Confirm this payment of {a}? It will count towards the deal and cannot be undone here.', { a: label }),
      confirmLabel: 'Confirm payment',
    }))) return;
    setBusy('confirm');
    const { error: rpcError } = await supabase.rpc('confirm_payment', { p_payment_id: p.id });
    setBusy('');
    if (rpcError) { setError(rpcError.message); return; }
    await load();
  }

  const input = 'bg-[#1a1a1a] border border-[#2a2a2a] rounded px-2 py-1.5 text-sm text-white focus:outline-none focus:border-[#dfff03]/60';

  return (
    <div className="space-y-3 rounded border border-[#2a2a2a] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs uppercase tracking-wider text-[#6b6b6b]">{t('Payments')}</div>
        {canRecord && !open && (
          <Button size="sm" variant="secondary" onClick={() => { setOpen(true); setError(''); }}>{t('Record a payment')}</Button>
        )}
      </div>

      {error && <div role="alert" className="rounded bg-[#ff6464]/10 p-2 text-sm text-[#ff8888]">{t(error)}</div>}

      <div className="flex flex-wrap gap-4 text-sm">
        <div><span className="text-[#6b6b6b]">{t('Confirmed')} </span><span className="font-mono text-[#64dc78]">{formatSar(confirmedSar)}</span></div>
        {pendingSar > 0 && <div><span className="text-[#6b6b6b]">{t('Awaiting confirmation')} </span><span className="font-mono text-[#ffc832]">{formatSar(pendingSar)}</span></div>}
        <div><span className="text-[#6b6b6b]">{t('Remaining')} </span><span className="font-mono text-white">{formatSar(remaining)}</span></div>
      </div>

      {open && (
        <div className="space-y-3 rounded bg-[#0f0f0f] p-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="text-xs text-[#a0a0a0]">{t('Amount')}
              <input type="number" min={0} step="0.01" inputMode="decimal" value={amount}
                onChange={e => setAmount(e.target.value)} className={`mt-1 w-full ${input}`} />
            </label>
            <label className="text-xs text-[#a0a0a0]">{t('Currency')}
              <select value={currency} onChange={e => setCurrency(e.target.value as 'SAR' | 'EGP')} className={`mt-1 w-full ${input}`}>
                <option value="SAR">SAR</option>
                <option value="EGP">EGP</option>
              </select>
            </label>
            <label className="text-xs text-[#a0a0a0]">{t('Method')}
              <select value={method} onChange={e => setMethod(e.target.value)} className={`mt-1 w-full ${input}`}>
                {METHODS.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
              </select>
            </label>
            <label className="text-xs text-[#a0a0a0]">{t('Paid on')}
              <input type="date" value={paidAt} max={todayLocalIso()} onChange={e => setPaidAt(e.target.value)} className={`mt-1 w-full ${input}`} />
            </label>
          </div>
          <label className="block text-xs text-[#a0a0a0]">{t('Reference (optional)')}
            <input value={reference} onChange={e => setReference(e.target.value)} placeholder={t('Transfer number, cheque number…')} className={`mt-1 w-full ${input}`} />
          </label>
          {currency === 'EGP' && (
            <p className="text-xs text-[#6b6b6b]">{t('Converted to SAR at the rate the admin set. The admin can change the rate from Settings.')}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setError(''); }}>{t('Cancel')}</Button>
            <Button size="sm" disabled={busy === 'save' || !amount} onClick={() => void save()}>
              {busy === 'save' ? t('Saving…') : t('Save payment')}
            </Button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="h-10 animate-pulse rounded bg-[#1a1a1a]" />
      ) : rows.length === 0 ? (
        !open && <p className="text-sm text-[#4a4a4a]">{t('No payments recorded on this deal yet.')}</p>
      ) : (
        <ul className="space-y-1.5">
          {rows.map(p => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-[#1a1a1a] px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-xs text-[#d0d0d0]">{p.paid_at.slice(0, 10)}</span>
                <span className="text-xs text-[#a0a0a0]">{t(METHODS.find(m => m[0] === p.method)?.[1] ?? p.method)}</span>
                {p.reference && <span className="font-mono text-xs text-[#6b6b6b]">{p.reference}</span>}
                <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium ${
                  p.confirmed ? 'bg-[#64dc78]/10 text-[#64dc78]' : 'bg-[#ffc832]/10 text-[#ffc832]'}`}>
                  <span aria-hidden="true">{p.confirmed ? '✓' : '○'}</span>
                  {t(p.confirmed ? 'Confirmed' : 'Awaiting confirmation')}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <div className="text-end">
                  <div className="font-mono text-white">{p.amount} {p.currency}</div>
                  {p.currency !== 'SAR' && p.amount_sar != null && (
                    <div className="font-mono text-xs text-[#6b6b6b]">{formatSar(Number(p.amount_sar))}</div>
                  )}
                </div>
                {isAdmin && !p.confirmed && (
                  <Button size="sm" variant="secondary" disabled={busy === 'confirm'} onClick={() => void confirmOne(p)}>
                    {t('Confirm')}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {confirmUi}
    </div>
  );
}
