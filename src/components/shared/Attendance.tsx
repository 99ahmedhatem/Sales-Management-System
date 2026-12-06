import { Fragment, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { Button, Card, Table, Td, Tr } from '../ui';
import { TableSkeleton } from './motion';

interface SummaryRow {
  user_id: string;
  full_name: string;
  role: string;
  days_present: number;
  total_minutes: number;
  avg_minutes: number;
  avg_first_in: string | null;
  avg_last_out: string | null;
  last_day: string | null;
}

interface DayRow {
  user_id: string;
  full_name: string;
  role: string;
  day: string;
  first_seen: string;
  last_seen: string;
  minutes: number;
  sessions: number;
}

/** ساعات ودقايق بدل 495 دقيقة. */
function hours(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} د`;
  return m ? `${h} س ${m} د` : `${h} س`;
}

/** 09:05 بدل 09:05:00 — والأرقام لاتينية زي باقي السستم. */
function clock(value: string | null): string {
  if (!value) return '—';
  return value.slice(0, 5);
}

function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString('ar-EG-u-nu-latn', {
    hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo',
  });
}

function dayLabel(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('ar-EG-u-nu-latn', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Cairo',
  });
}

/** أول وآخر يوم في الشهر ده (YYYY-MM) بتوقيت القاهرة. */
function monthRange(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${month}-01`, `${month}-${String(last).padStart(2, '0')}`];
}

function thisMonth(): string {
  const now = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  return now.slice(0, 7);
}

/**
 * الحضور (082): مين دخل الساعة كام وقعد قد إيه، بالشهر.
 *
 * الأرقام مبنية على نبضة الحضور اللي المتصفح بيبعتها كل دقيقة طول ما السستم مفتوح
 * وظاهر. يعني دي «مدة فتح السستم»، مش قياس إنتاجية — والصفحة بتقول كده بصراحة فوق،
 * عشان الرقم ما يتقرأش غلط ولا يتبني عليه حكم مش بيستحمله.
 */
export default function Attendance() {
  const { t } = useI18n();
  const [month, setMonth] = useState(thisMonth());
  const [rows, setRows] = useState<SummaryRow[] | null>(null);
  const [days, setDays] = useState<DayRow[] | null>(null);
  const [open, setOpen] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const [from, to] = useMemo(() => monthRange(month), [month]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErr('');
    void Promise.all([
      supabase.rpc('get_attendance_summary', { p_from: from, p_to: to }),
      supabase.rpc('get_attendance', { p_from: from, p_to: to }),
    ]).then(([s, d]) => {
      if (!active) return;
      setLoading(false);
      if (s.error || d.error) {
        setErr(s.error?.message || d.error?.message || '');
        setRows(null);
        setDays(null);
        return;
      }
      setRows((s.data ?? []) as SummaryRow[]);
      setDays((d.data ?? []) as DayRow[]);
    });
    return () => { active = false; };
  }, [from, to]);

  const totalMinutes = (rows ?? []).reduce((n, r) => n + r.total_minutes, 0);

  return (
    <div className="space-y-4 p-6">
      <div>
        <h2 className="text-lg font-semibold text-white">{t('Attendance')}</h2>
        <p className="text-xs text-[#6b6b6b]">
          {t('Built from the heartbeat the app sends every minute while it is open: this is time with the system open, not a measure of work done.')}
        </p>
      </div>

      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={month}
            onChange={e => setMonth(e.target.value || thisMonth())}
            className="rounded border border-[#2a2a2a] bg-[#0c0c0c] px-3 py-1.5 text-sm text-white"
          />
          <Button size="sm" variant="ghost" onClick={() => setMonth(thisMonth())}>{t('This month')}</Button>
          {rows && rows.length > 0 && (
            <span className="ms-auto text-xs text-[#6b6b6b]">
              {t('{n} people · {h} in total', { n: rows.length, h: hours(totalMinutes) })}
            </span>
          )}
        </div>

        {err && <p className="text-sm text-[#ff6b6b]" dir="auto">{err}</p>}
        {loading && <TableSkeleton rows={5} />}

        {!loading && rows && rows.length === 0 && (
          <p className="py-4 text-sm text-[#6b6b6b]">{t('Nobody was recorded in this month.')}</p>
        )}

        {!loading && rows && rows.length > 0 && (
          <Table headers={['Name', 'Days', 'Total', 'Average day', 'Usual in', 'Usual out', '']}>
            {rows.map(r => {
              const mine = (days ?? []).filter(d => d.user_id === r.user_id);
              const isOpen = open === r.user_id;
              return (
                <Fragment key={r.user_id}>
                  <Tr onClick={() => setOpen(isOpen ? '' : r.user_id)}>
                    <Td>
                      <div className="text-sm font-medium text-white">{r.full_name}</div>
                      <div className="text-[10px] text-[#6b6b6b]">{t(r.role)}</div>
                    </Td>
                    <Td><span className="text-sm text-[#dfff03]">{r.days_present}</span></Td>
                    <Td><span className="text-sm text-white">{hours(r.total_minutes)}</span></Td>
                    <Td><span className="text-xs text-[#a0a0a0]">{hours(r.avg_minutes)}</span></Td>
                    <Td><span className="font-mono text-xs text-[#a0a0a0]" dir="ltr">{clock(r.avg_first_in)}</span></Td>
                    <Td><span className="font-mono text-xs text-[#a0a0a0]" dir="ltr">{clock(r.avg_last_out)}</span></Td>
                    <Td>
                      <span className="text-xs text-[#6b6b6b]">
                        {isOpen ? t('Hide days') : t('{n} days', { n: mine.length })}
                      </span>
                    </Td>
                  </Tr>

                  {isOpen && mine.map(d => (
                    <tr key={`${r.user_id}-${d.day}`} className="bg-[#0c0c0c]">
                      <Td><span className="ps-4 text-xs text-[#a0a0a0]">{dayLabel(d.day)}</span></Td>
                      <Td><span className="text-[10px] text-[#6b6b6b]">{t('{n} sittings', { n: d.sessions })}</span></Td>
                      <Td><span className="text-xs text-white">{hours(d.minutes)}</span></Td>
                      <Td>{''}</Td>
                      <Td><span className="font-mono text-xs text-[#a0a0a0]" dir="ltr">{timeOf(d.first_seen)}</span></Td>
                      <Td><span className="font-mono text-xs text-[#a0a0a0]" dir="ltr">{timeOf(d.last_seen)}</span></Td>
                      <Td>{''}</Td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </Table>
        )}
      </Card>
    </div>
  );
}
