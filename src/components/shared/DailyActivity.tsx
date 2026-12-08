import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';

type Row = {
  user_id: string; full_name: string; role: string;
  attempts: number; calls: number; whatsapp: number;
  leads_touched: number; replies: number; interested: number; assigned_total: number;
};

/** الهدف اليومي. رقم صغير عن قصد: هدف بعيد بيتجاهَل، وهدف قريب بيتعمل. */
const TARGET = 15;

/**
 * نشاط اليوم: مين عمل كام محاولة تواصل النهاردة.
 *
 * السبب إن الشاشة دي اتعملت: البيانات كانت موجودة في contact_attempts من تعديل 073
 * ومحدش بيشوفها. القياس وقتها: تلات موظفين من خمسة مالمسوش ولا عميل، واللي شغالين
 * بيعملوا ٤-٥ محاولات في اليوم — والرقم ده محدش كان يعرفه، لا المدير ولا الموظف نفسه.
 *
 * ⚠ الموظف اللي عمل صفر بيظهر بصفر مش بيختفي. ده مقصود: اللي مشتغلش هو بالظبط
 * اللي محتاجين نشوفه، وقايمة بتعرض الشغّالين بس بتخفي المشكلة بدل ما تبيّنها.
 *
 * الموظف بيشوف سطره هو بس (الفلترة في الداتابيز مش هنا)، والأدمن والمدير بيشوفوا الكل.
 */
export default function DailyActivity({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('daily_activity');
    setRows((data ?? []) as Row[]);
    setLoading(false);
  }, []);

  useEffect(() => {
    load();
    // الرقم بيتحرك طول اليوم، فبيتحدّث لوحده من غير ما حد يعمل refresh
    const timer = window.setInterval(load, 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  if (loading || rows.length === 0) return null;

  const mine = rows.length === 1 ? rows[0] : null;

  // عرض الموظف لنفسه: شريط تقدّم بسيط، مش جدول
  if (mine || compact) {
    const r = mine ?? rows[0];
    const pct = Math.min(100, Math.round((r.attempts / TARGET) * 100));
    const done = r.attempts >= TARGET;
    return (
      <div className="bg-[#161616] border border-[#262626] rounded-lg p-4 anim-banner">
        <div className="flex items-end justify-between mb-2">
          <span className="text-sm text-[#a3a3a3]">{t('Your activity today')}</span>
          <span className="text-white tabular-nums">
            <b className="text-xl">{r.attempts}</b>
            <span className="text-[#6b6b6b] text-sm"> / {TARGET}</span>
          </span>
        </div>
        <div className="h-2 rounded bg-[#232323] overflow-hidden">
          <div
            className="h-full rounded transition-[width] duration-500"
            style={{ width: `${Math.max(pct, 2)}%`, background: done ? '#7be0b4' : '#dfff03' }}
          />
        </div>
        <p className="text-[11px] text-[#6b6b6b] mt-2">
          {t('{calls} calls · {wa} WhatsApp · {n} clients · {r} replies',
            { calls: r.calls, wa: r.whatsapp, n: r.leads_touched, r: r.replies })}
        </p>
      </div>
    );
  }

  // عرض المدير: الكل، والأصفار في الآخر وواضحة
  const totalAttempts = rows.reduce((n, r) => n + r.attempts, 0);
  const idle = rows.filter(r => r.attempts === 0 && r.assigned_total > 0).length;

  return (
    <div className="bg-[#161616] border border-[#262626] rounded-lg overflow-hidden anim-banner">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[#262626]">
        <span className="text-white font-medium">{t('Activity today')}</span>
        <span className="text-xs text-[#a3a3a3] tabular-nums">
          {t('{n} attempts', { n: totalAttempts })}
          {idle > 0 && (
            <span className="text-[#c0392b]"> · {t('{n} did nothing', { n: idle })}</span>
          )}
        </span>
      </div>
      <table className="w-full text-xs text-white">
        <thead>
          <tr className="text-[#6b6b6b] border-b border-[#262626]">
            {[t('Name'), t('Attempts'), t('Calls'), 'WhatsApp', t('Clients'), t('Replies'), t('Assigned')].map((h, i) => (
              <th key={i} className="text-start font-medium px-3 py-2 whitespace-nowrap">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(r => {
            const zero = r.attempts === 0 && r.assigned_total > 0;
            return (
              <tr key={r.user_id} className="border-b border-[#1d1d1d]">
                <td className="px-3 py-2 whitespace-nowrap" dir="auto">{r.full_name}</td>
                <td className="px-3 py-2 tabular-nums">
                  <span className={zero ? 'text-[#c0392b] font-bold' : r.attempts >= TARGET ? 'text-[#7be0b4]' : 'text-white'}>
                    {r.attempts}
                  </span>
                </td>
                <td className="px-3 py-2 tabular-nums text-[#a3a3a3]">{r.calls}</td>
                <td className="px-3 py-2 tabular-nums text-[#a3a3a3]">{r.whatsapp}</td>
                <td className="px-3 py-2 tabular-nums text-[#a3a3a3]">{r.leads_touched}</td>
                <td className="px-3 py-2 tabular-nums text-[#a3a3a3]">{r.replies}</td>
                <td className="px-3 py-2 tabular-nums text-[#6b6b6b]">{r.assigned_total}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
