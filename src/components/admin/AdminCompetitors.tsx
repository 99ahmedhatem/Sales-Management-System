import { TableSkeleton } from '../shared/motion';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { dateLocale } from '../../i18n/locale';
import { useConfirm } from '../ui';
import { toast } from '../shared/toast';

type Row = {
  id: string; name: string | null; website: string | null;
  evidence: string | null; evidence_hits: number | null; archived_at: string;
};
type ReviewRow = {
  lead_id: string; name: string | null; company: string | null; website: string | null;
  host: string | null; hits: string | null; hit_count: number | null;
  attempts: number | null; queued_at: string;
};
type Tab = 'removed' | 'review';
const PAGE = 50;

/**
 * العملاء اللي السستم شالهم لأنهم منافسين (وكالات تسويق/دعاية/تصميم مواقع)،
 * وجنبهم اللي الفلتر **معرفش يحكم عليهم** ومستني قرار الأدمن.
 *
 * الشاشة دي هي اللي بتخلّي الفرز الآلي قرار آمن: من غيرها الأدمن مش شايف اللي
 * اتشال ولا قادر يرجّعه إلا بـ SQL. فكل صف بيعرض **الدليل اللي الفرز اتبنى
 * عليه** — مش مجرد «اتشال» — وجنبه زرار رجوع.
 *
 * ⚠ الإزالة أرشفة مش مسح: الصف كامل محفوظ في leads_archive_competitor.
 *
 * ⚠ تبويب «محتاج مراجعة» مش رفاهية. قبله كانت حالة review موجودة في الداتابيز
 * ومفيش شاشة بتعرضها، يعني الصفوف كانت بتروح لحتة ساكتة — وده بالظبط اللي خلّى
 * منافس (cliks.com.sa) يوصل لدفعة واتساب جاهزة للإرسال. أي حالة بيتحط فيها صف
 * لازم يكون ليها مكان في الشاشة، وإلا هي سلة مهملات مش حالة.
 */
export default function AdminCompetitors() {
  const { t, lang } = useI18n();
  const { confirm, confirmUi } = useConfirm();
  const [tab, setTab] = useState<Tab>('removed');
  const [rows, setRows] = useState<Row[]>([]);
  const [review, setReview] = useState<ReviewRow[]>([]);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    if (tab === 'removed') {
      const { data, error: err } = await supabase.rpc('competitor_archive_list', {
        p_limit: PAGE, p_offset: page * PAGE,
      });
      if (err) setError(err.message); else setRows((data ?? []) as Row[]);
    } else {
      const { data, error: err } = await supabase.rpc('competitor_review_list', {
        p_limit: PAGE, p_offset: page * PAGE,
      });
      if (err) setError(err.message); else setReview((data ?? []) as ReviewRow[]);
    }
    setLoading(false);
  }, [page, tab]);

  useEffect(() => { load(); }, [load]);

  async function restore(r: Row) {
    const ok = await confirm({
      title: t('Return this client to the list?'),
      message: t('{name} will go back to the clients list, and the system will not screen it again.', {
        name: r.website || r.name || '',
      }),
      confirmLabel: 'Return',
    });
    if (!ok) return;
    setBusy(r.id);
    const { error: err } = await supabase.rpc('restore_competitor', { p_lead: r.id });
    setBusy(null);
    if (err) { toast(err.message, false); return; }
    toast(t('Client returned to the list'));
    setRows(list => list.filter(x => x.id !== r.id));
  }

  async function resolve(r: ReviewRow, isCompetitor: boolean) {
    if (isCompetitor) {
      const ok = await confirm({
        title: t('Remove this client as a competitor?'),
        message: t('{name} will move to the removed list. You can bring it back from there.', {
          name: r.website || r.host || '',
        }),
        confirmLabel: 'Remove',
      });
      if (!ok) return;
    }
    setBusy(r.lead_id);
    const { error: err } = await supabase.rpc('competitor_review_resolve', {
      p_lead: r.lead_id, p_is_competitor: isCompetitor,
    });
    setBusy(null);
    if (err) { toast(err.message, false); return; }
    toast(isCompetitor ? t('Moved to removed competitors') : t('Kept in the clients list'));
    setReview(list => list.filter(x => x.lead_id !== r.lead_id));
  }

  const tabBtn = (k: Tab, label: string) =>
    <button
      key={k}
      onClick={() => { setTab(k); setPage(0); }}
      className={`px-3 py-1.5 text-sm rounded border transition-colors ${
        tab === k ? 'border-[#dfff03] text-[#dfff03]' : 'border-[#262626] text-[#a3a3a3] hover:text-white'
      }`}
    >{label}</button>;

  return (
    <div className="p-4 md:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-white text-2xl font-bold">{t('Removed competitors')}</h1>
          <p className="text-[#6b6b6b] text-sm mt-0.5">
            {t('Agencies that sell the same services we do. Each row shows the evidence read from the site itself.')}
          </p>
        </div>
        <button onClick={load} className="border border-[#262626] rounded px-3 py-1.5 text-sm text-white hover:border-[#dfff03]">
          {t('Refresh')}
        </button>
      </div>

      <div className="flex items-center gap-2">
        {tabBtn('removed', t('Removed'))}
        {tabBtn('review', t('Needs review'))}
      </div>

      {error && <div className="text-sm text-white bg-[#2a1a1a] border border-[#4a2a2a] rounded p-3 break-words anim-banner">⚠ {error}</div>}

      {tab === 'review' && (
        <p className="text-xs text-[#6b6b6b]">
          {t('The filter could not judge these sites — the page was empty or did not open. It did not clear them, and it did not remove them.')}
        </p>
      )}

      <div className="bg-[#161616] border border-[#262626] rounded-lg overflow-x-auto">
        {tab === 'removed' ? (
          <table className="w-full text-xs text-white anim-rows">
            <thead>
              <tr className="text-[#6b6b6b] border-b border-[#262626] text-start">
                {[t('Website'), t('Name'), t('Signals'), t('Evidence'), t('Removed on'), ''].map((h, i) => (
                  <th key={i} className="text-start font-medium px-3 py-2.5 whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={6} className="px-3 py-8 text-center text-[#6b6b6b]"><TableSkeleton /></td></tr>}
              {!loading && rows.length === 0 && (
                <tr><td colSpan={6} className="px-3 py-8 text-center text-[#6b6b6b]">{t('Nothing removed yet')}</td></tr>
              )}
              {!loading && rows.map(r => (
                <tr key={r.id} className="border-b border-[#1d1d1d] align-top">
                  {/* dir=ltr لازم: من غيره الـ RTL بيرمي الشرطة الأخيرة لأول اللينك */}
                  <td dir="ltr" className="px-3 py-2 whitespace-nowrap text-start">
                    {r.website
                      ? <a href={r.website} target="_blank" rel="noreferrer noopener" className="text-[#dfff03] hover:underline">{r.website}</a>
                      : '—'}
                  </td>
                  <td className="px-3 py-2 text-[#a3a3a3] max-w-[260px] break-words">{r.name || '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                    {/* عدد العلامات هو قوة الدليل: كل ما زاد، كل ما القرار أوضح */}
                    <span className="px-1.5 py-0.5 rounded bg-[#13281f] text-[#7be0b4] font-mono">{r.evidence_hits ?? '—'}</span>
                  </td>
                  <td className="px-3 py-2 text-[#d4d4d4] break-words max-w-[420px]">{r.evidence || '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums text-[#a3a3a3]">
                    {new Date(r.archived_at).toLocaleDateString(dateLocale(lang))}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-end">
                    <button
                      disabled={busy === r.id}
                      onClick={() => restore(r)}
                      className="border border-[#262626] rounded px-2.5 py-1 text-white hover:border-[#dfff03] disabled:opacity-40"
                    >
                      {busy === r.id ? t('Returning…') : t('Return')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-xs text-white anim-rows">
            <thead>
              <tr className="text-[#6b6b6b] border-b border-[#262626] text-start">
                {[t('Website'), t('Name'), t('Signals'), t('Why'), ''].map((h, i) => (
                  <th key={i} className="text-start font-medium px-3 py-2.5 whitespace-nowrap">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={5} className="px-3 py-8 text-center text-[#6b6b6b]"><TableSkeleton /></td></tr>}
              {!loading && review.length === 0 && (
                <tr><td colSpan={5} className="px-3 py-8 text-center text-[#6b6b6b]">{t('Nothing waiting for review')}</td></tr>
              )}
              {!loading && review.map(r => (
                <tr key={r.lead_id} className="border-b border-[#1d1d1d] align-top">
                  <td dir="ltr" className="px-3 py-2 whitespace-nowrap text-start">
                    {r.website
                      ? <a href={r.website} target="_blank" rel="noreferrer noopener" className="text-[#dfff03] hover:underline">{r.website}</a>
                      : (r.host || '—')}
                  </td>
                  <td className="px-3 py-2 text-[#a3a3a3] max-w-[240px] break-words">{r.company || r.name || '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                    <span className="px-1.5 py-0.5 rounded bg-[#2a2410] text-[#dfff03] font-mono">{r.hit_count ?? '—'}</span>
                  </td>
                  <td className="px-3 py-2 text-[#d4d4d4] break-words max-w-[420px]">{r.hits || '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap text-end space-x-2 space-x-reverse">
                    <button
                      disabled={busy === r.lead_id}
                      onClick={() => resolve(r, true)}
                      className="border border-[#4a2a2a] text-[#ff8888] rounded px-2.5 py-1 hover:border-[#ff6464] disabled:opacity-40"
                    >
                      {t('Competitor')}
                    </button>
                    <button
                      disabled={busy === r.lead_id}
                      onClick={() => resolve(r, false)}
                      className="border border-[#262626] rounded px-2.5 py-1 text-white hover:border-[#dfff03] disabled:opacity-40"
                    >
                      {t('Not a competitor')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex items-center justify-between text-sm text-[#a3a3a3]">
        <button disabled={page === 0 || loading} onClick={() => setPage(p => p - 1)} className="px-3 py-1.5 border border-[#262626] rounded disabled:opacity-40">{t('Previous')}</button>
        <span>{t('Page {n}', { n: page + 1 })}</span>
        <button
          disabled={(tab === 'removed' ? rows.length : review.length) < PAGE || loading}
          onClick={() => setPage(p => p + 1)}
          className="px-3 py-1.5 border border-[#262626] rounded disabled:opacity-40"
        >{t('Next')}</button>
      </div>

      {confirmUi}
    </div>
  );
}
