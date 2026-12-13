import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { Button, Modal } from '../ui';
import { printReportPdf, warmScreenshots, PackagePrice, ReportSections } from '../../lib/reportPdf';

export interface ReportLead {
  id: string;
  name?: string | null;
  clientCode?: string | null;
  phone?: string | null;
  website?: string | null;
  company?: string | null;
  region?: string | null;
  owner?: string | null;
}

interface Report {
  id: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  report_md: string | null;
  report_json: ReportSections | null;
  facts: Record<string, unknown> | null;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}

/**
 * The report, reachable from a client row without opening the client first (073).
 * One icon in the row; everything else happens in a modal over the list, so nobody
 * loses their place in a filtered page of 23k clients.
 */
export function LeadReportButton({ lead }: { lead: ReportLead }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        title={t('Client report')}
        aria-label={t('Client report')}
        onClick={e => { e.stopPropagation(); setOpen(true); }}
        className="text-[#c08bff] transition-colors hover:text-[#d9b6ff]"
      >
        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
        </svg>
      </button>

      {open && (
        <Modal open onClose={() => setOpen(false)} title="Client report">
          <div onClick={e => e.stopPropagation()}>
            <LeadReportBody lead={lead} />
          </div>
        </Modal>
      )}
    </>
  );
}

/** Make it, read it, save it as PDF. Shared by the row button and the reports page. */
export function LeadReportBody({ lead }: { lead: ReportLead }) {
  const { t } = useI18n();
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pollRef = useRef<number | null>(null);

  // بيانات العميل الثابتة اللي الورقة بتتبني عليها — مجمّعة في مكان واحد عشان
  // تسخين اللقطات والتصدير يشتغلوا على نفس المصدر ومايفرقوش.
  const pdfBase = useMemo(() => ({
    clientName: lead.name ?? '—',
    clientCode: lead.clientCode,
    phone: lead.phone,
    website: lead.website,
    company: lead.company,
    region: lead.region,
    owner: lead.owner,
    reportMd: '',
    reportJson: null,
    facts: null,
    generatedAt: null,
  }), [lead.name, lead.clientCode, lead.phone, lead.website, lead.company, lead.region, lead.owner]);

  const fetchReport = useCallback(async () => {
    const { data, error } = await supabase.rpc('get_lead_report', { p_lead: lead.id });
    if (error) { setErr(error.message); return null; }
    const r = (data ?? null) as Report | null;
    setReport(r);
    // ⚠ بنسخّن لقطات الموقع أول ما التقرير يجهز، مش عند الضغط على «حفظ PDF»:
    // الخدمة بترجّع صورة مؤقتة في أول طلب على رابط جديد وبتبدأ تولّد اللقطة،
    // فلو استنينا لحد نافذة الطباعة الورقة بتطلع بمربع رمادي.
    if (r?.status === 'done' && r.facts) warmScreenshots({ ...pdfBase, facts: r.facts });
    return r;
  }, [lead.id, pdfBase]);

  useEffect(() => {
    let active = true;
    setLoading(true); setErr(''); setReport(null);
    void fetchReport().then(() => { if (active) setLoading(false); });
    return () => {
      active = false;
      if (pollRef.current) { window.clearInterval(pollRef.current); pollRef.current = null; }
    };
  }, [fetchReport]);

  const startPolling = useCallback(() => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    let tries = 0;
    pollRef.current = window.setInterval(() => {
      tries += 1;
      void fetchReport().then(r => {
        const settled = r && (r.status === 'done' || r.status === 'failed');
        if ((settled || tries > 40) && pollRef.current) {
          window.clearInterval(pollRef.current);
          pollRef.current = null;
          setBusy(false);
        }
      });
    }, 3000);
  }, [fetchReport]);

  const generate = async () => {
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('request_lead_report', { p_lead: lead.id });
    if (error) { setErr(error.message); setBusy(false); return; }
    const reportId = data?.report_id;
    if (!reportId) { setErr(t('Could not start the report')); setBusy(false); return; }
    const { error: fnError } = await supabase.functions.invoke('analyze-lead', { body: { report_id: reportId } });
    if (fnError) setErr(fnError.message);
    await fetchReport();
    startPolling();
  };

  // ⚠ زرارين مش زرار: نسخة العميل من غير أسئلة المكالمة، ونسخة الفريق بيها.
  // خيار واحد بـ checkbox كان هيخلّي التسريب غلطة ضغطة، والورقة دي بتروح للعميل.
  // ⚠ الباقات بتتجاب **لنسخة الفريق بس**، ومرة واحدة في عمر المودال.
  // `list_packages()` هي اللي بتقرر مين يشوف إيه: باقات المدير المحدودة،
  // و`min_price_sar` بترجع null من غير صلاحية `packages.view_min_price` —
  // فما بنفلترش هنا خالص، بناخد اللي بترجّعه زي ما هو.
  const packagesRef = useRef<PackagePrice[] | null>(null);
  const loadPackages = async (): Promise<PackagePrice[]> => {
    if (packagesRef.current) return packagesRef.current;
    const { data, error } = await supabase.rpc('list_packages');
    // قسم الأسعار ناقص أهون من إن الورقة ما تطلعش خالص — بنكمّل من غيره.
    if (error) { setErr(error.message); return []; }
    packagesRef.current = (data ?? []) as PackagePrice[];
    return packagesRef.current;
  };

  const savePdf = async (audience: 'client' | 'team') => {
    if (!report) return;
    const packages = audience === 'team' ? await loadPackages() : null;
    const ok = printReportPdf({
      ...pdfBase,
      audience,
      packages,
      reportMd: report.report_md ?? '',
      reportJson: report.report_json,
      facts: report.facts,
      generatedAt: report.finished_at,
    });
    if (!ok) setErr(t('The browser blocked the print window. Allow pop-ups for this site and try again.'));
  };

  const running = busy || report?.status === 'queued' || report?.status === 'running';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-white" dir="auto">{lead.name ?? '—'}</p>
          <p className="text-[11px] text-[#6b6b6b]" dir="ltr">
            {[lead.clientCode, lead.phone, lead.website].filter(Boolean).join(' · ') || '—'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {report?.status === 'done' && (
            <>
              <Button size="sm" variant="secondary" onClick={() => { void savePdf('client'); }}>
                {t('PDF for the client')}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => { void savePdf('team'); }}>
                {t('PDF for the team')}
              </Button>
            </>
          )}
          <Button size="sm" disabled={running} onClick={() => void generate()}>
            {running ? t('Working…') : report ? t('New report') : t('Make a report')}
          </Button>
        </div>
      </div>

      {loading && <p className="text-xs text-[#6b6b6b]">{t('Loading…')}</p>}
      {err && <p className="text-xs text-[#ff6b6b]" dir="auto">{err}</p>}

      {running && (
        <p className="text-xs text-[#a0a0a0]">{t('Reading the site and analysing it — this takes up to a minute.')}</p>
      )}

      {!loading && !report && !running && (
        <p className="text-xs text-[#6b6b6b]">{t('No report for this client yet.')}</p>
      )}

      {report?.status === 'failed' && (
        <p className="text-xs text-[#ff6b6b]" dir="auto">
          {t('The report failed')}{report.error ? `: ${report.error}` : ''}
        </p>
      )}

      {report?.status === 'done' && (
        <>
          <div className="max-h-[28rem] overflow-auto rounded border border-[#2a2a2a] bg-[#0c0c0c] p-3" dir="auto">
            {report.report_json
              ? <ReportView r={report.report_json} />
              : <pre className="whitespace-pre-wrap text-xs leading-relaxed text-[#d4d4d4]">{report.report_md}</pre>}
          </div>
          {report.finished_at && (
            <p className="text-[10px] text-[#6b6b6b]">
              {t('Generated at {when}', { when: new Date(report.finished_at).toLocaleString() })}
            </p>
          )}
        </>
      )}
    </div>
  );
}

/** نفس أقسام الـ PDF، معروضة في اللوحة — عشان اللي بيقرا على الشاشة يشوف نفس الترتيب. */
function ReportView({ r }: { r: ReportSections }) {
  const { t } = useI18n();
  const Head = ({ children }: { children: React.ReactNode }) => (
    <h4 className="mb-1 mt-3 border-s-2 border-[#dfff03] ps-2 text-xs font-semibold text-white first:mt-0">{children}</h4>
  );
  const List = ({ items }: { items: string[] }) => (
    <ul className="list-disc space-y-1 ps-5 text-xs leading-relaxed text-[#d4d4d4]">
      {items.map((x, i) => <li key={i}>{x}</li>)}
    </ul>
  );

  return (
    <div className="text-xs leading-relaxed text-[#d4d4d4]">
      {r.summary && (<><Head>{t('Executive summary')}</Head><p className="mb-2">{r.summary}</p></>)}

      {(r.works?.length || r.fails?.length) ? (
        <>
          <Head>{t('What works and what does not')}</Head>
          <div className="mb-2 grid gap-2 sm:grid-cols-2">
            {r.works?.length ? (
              <div className="rounded border border-[#2a2a2a] bg-[#101401] p-2">
                <p className="mb-1 font-semibold text-[#9bc53d]">✓ {t('Works well')}</p>
                <List items={r.works} />
              </div>
            ) : null}
            {r.fails?.length ? (
              <div className="rounded border border-[#2a2a2a] bg-[#140b0b] p-2">
                <p className="mb-1 font-semibold text-[#ff6b6b]">✗ {t('Does not work')}</p>
                <List items={r.fails} />
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      {r.seo && (<><Head>{t('SEO analysis')}</Head><p className="mb-2">{r.seo}</p></>)}
      {r.site && (<><Head>{t('The whole site and its problems')}</Head><p className="mb-2">{r.site}</p></>)}
      {r.speed && (<><Head>{t('Site speed')}</Head><p className="mb-2">{r.speed}</p></>)}

      {r.verdict && (
        <p className="mb-2 border-s-2 border-[#dfff03] bg-[#141601] p-2">
          <span className="font-semibold text-white">{t('Bottom line')}: </span>{r.verdict}
        </p>
      )}

      {r.issues?.length ? (
        <>
          <Head>{t('Technical issues to fix')}</Head>
          <ul className="mb-2 list-disc space-y-1 ps-5">
            {r.issues.map((i, n) => (
              <li key={n}>{i.title && <b className="text-[#ff9b8a]">{i.title}: </b>}{i.detail}</li>
            ))}
          </ul>
        </>
      ) : null}

      {r.recommendations?.length ? (
        <>
          <Head>{t('Recommendations, by priority')}</Head>
          <ol className="mb-2 space-y-1">
            {r.recommendations.map((i, n) => (
              <li key={n} className="flex gap-2">
                <span className="mt-0.5 flex h-4 w-4 flex-none items-center justify-center rounded bg-[#dfff03] text-[10px] font-bold text-black">{n + 1}</span>
                <span>{i.title && <b className="text-white">{i.title}. </b>}{i.detail}</span>
              </li>
            ))}
          </ol>
        </>
      ) : null}

      {/* الأسئلة دي شغل داخلي — بتفضل على الشاشة للسيلز، وبتطلع في نسخة الفريق بس */}
      {r.questions?.length ? (
        <>
          <Head>{t('Questions for the call')}</Head>
          <p className="text-[11px] text-[#c0392b] -mt-1 mb-1">{t('Internal — not in the client PDF')}</p>
          <List items={r.questions} />
        </>
      ) : null}
    </div>
  );
}
