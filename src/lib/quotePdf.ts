/**
 * عرض السعر (Quote) كـ PDF بهوية انطلاق.
 *
 * الشكل منقول من عروض الأسعار اللي أحمد عملها بإيده (ديسمبر ٢٠٢٦):
 * غلاف بصورة الهيرو واللوجو والعنوان وشرايط «صلاحية العرض · تاريخ العرض · مدة
 * العقد»، بعدين قسم لكل خدمة بترتيب عربي (أولاً، ثانياً…) بعنوان لاتيني جنبه
 * وسطر تعريفي ونقاط، بعدين جدول «ملخص الخدمات والمخرجات»، بعدين «عرض السعر»،
 * بعدين «شروط وملاحظات»، وآخر صفحة «اتصل بنا».
 *
 * ⚠ الملف كله تمبليت نصي واحد زي reportPdf.ts: **أي باك-تيك جوه نص الـ HTML أو
 * جوه تعليق داخله بيقفل التمبليت ويكسر البناء**، والرسالة بتطلع في سطر مالوش
 * علاقة. اكتب «position fixed» مش بباك-تيك.
 *
 * ⚠ وكمان زي التقرير: ما نكتبش رقم لاتيني وجنبه وحدة على سطر عربي — «500 ريال»
 * بتتلزق وتتقرا توكن واحد. الرقم بيتلف في span بـ dir ltr والوحدة في span لوحدها.
 */
import { INTILLAQ_LOGO_DATA_URI } from '../assets/intillaqLogo';
import { QUOTE_COVER_DATA_URI } from '../assets/quoteCover';
import { BEIRUTI_FONT_CSS } from '../assets/beirutiFont';

/** لمعة الهوية — مسحوبة من بكسلات اللوجو نفسه، مش من متغيّر الواجهة. */
const BRAND = '#ddfd02';
const PAPER = '#0b0b08';
const SURFACE = '#121210';
const LINE = '#2b2b22';
const INK = '#ffffff';
const SOFT = '#cfcfc4';
const DIM = '#8f8f82';
const DEEP = '#1a1d05';

export interface QuoteServiceBlock {
  h?: string | null;
  items?: string[] | null;
}

export interface QuoteService {
  code: string;
  title_ar: string;
  latin?: string | null;
  tagline_ar?: string | null;
  blocks?: QuoteServiceBlock[] | null;
  deliverable_ar?: string | null;
}

export interface QuoteItem {
  label: string;
  detail?: string | null;
  amount?: number | string | null;
}

export interface QuotePdfInput {
  quoteCode?: string | null;
  clientName: string;
  clientPhone?: string | null;
  clientWebsite?: string | null;
  headline: string;
  intro?: string | null;
  durationLabel?: string | null;
  validityDays?: number | null;
  currency?: string | null;
  services: QuoteService[];
  items: QuoteItem[];
  notes?: string[] | null;
  paymentTerms?: string | null;
  createdAt?: string | null;
}

const CURRENCIES: Record<string, string> = {
  SAR: 'ريال سعودي',
  OMR: 'ريال عُماني',
  AED: 'درهم إماراتي',
  KWD: 'دينار كويتي',
  QAR: 'ريال قطري',
  BHD: 'دينار بحريني',
  EGP: 'جنيه مصري',
  USD: 'دولار أمريكي',
};

export function currencyLabel(code?: string | null): string {
  return CURRENCIES[String(code ?? 'SAR').toUpperCase()] ?? String(code ?? '');
}

export const CURRENCY_OPTIONS = Object.entries(CURRENCIES).map(([value, label]) => ({ value, label }));

const ORDINALS = ['أولاً', 'ثانياً', 'ثالثاً', 'رابعاً', 'خامساً', 'سادساً', 'سابعاً', 'ثامناً', 'تاسعاً', 'عاشراً'];

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** رقم بفواصل، ملفوف LTR عشان ما يتلزقش بالوحدة على سطر عربي. */
function num(value: number | string | null | undefined): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  return '<span dir="ltr" class="n">' + n.toLocaleString('en-US', { maximumFractionDigits: 2 }) + '</span>';
}

function money(value: number | string | null | undefined, currency?: string | null): string {
  const n = num(value);
  if (!n) return '<span class="dim">—</span>';
  return n + ' <span class="cur">' + esc(currencyLabel(currency)) + '</span>';
}

/**
 * ⚠ التاريخ باسم الشهر، مش بشرطات مايلة.
 * «17/12/2026» جوه سطر عربي بيتقلب لـ «172026/12/» — الشرطة المايلة محايدة
 * في الـ bidi فبتتنقل، وحتى dir ltr على السبان ما منعتهاش. اسم الشهر بيشيل
 * المشكلة من أصلها وبيقرا أوضح للعميل.
 */
function dateLabel(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(d.getTime()) ? new Date() : d;
  return safe.toLocaleDateString('ar-EG-u-nu-latn', { year: 'numeric', month: 'long', day: 'numeric' });
}

/** قسم خدمة واحدة: «أولاً: إدارة السوشيال ميديا» + سطر تعريفي + مجموعات نقاط. */
function serviceSection(service: QuoteService, index: number): string {
  const ordinal = ORDINALS[index] ?? String(index + 1);
  const latin = service.latin ? ' <em>(' + esc(service.latin) + ')</em>' : '';
  const tagline = service.tagline_ar
    ? '<p class="tagline">' + esc(service.tagline_ar) + '</p>'
    : '';
  const blocks = (service.blocks ?? [])
    .filter(b => b && (b.h || (b.items ?? []).length))
    .map(b => {
      const head = b.h ? '<h4>' + esc(b.h) + '</h4>' : '';
      const items = (b.items ?? []).filter(Boolean);
      const list = items.length
        ? '<ul>' + items.map(i => '<li>' + esc(i) + '</li>').join('') + '</ul>'
        : '';
      return '<div class="blk">' + head + list + '</div>';
    })
    .join('');

  return [
    '<section class="svc">',
    '<h3><span class="ord">' + esc(ordinal) + ':</span> ' + esc(service.title_ar) + latin + '</h3>',
    tagline,
    blocks,
    '</section>',
  ].join('');
}

/** جدول «ملخص الخدمات والمخرجات» — الخدمة جنب مخرجاتها. */
function summaryTable(services: QuoteService[]): string {
  const rows = services
    .filter(s => s.deliverable_ar)
    .map(s =>
      '<tr><th>' + esc(s.title_ar) + '</th><td>' + esc(s.deliverable_ar) + '</td></tr>')
    .join('');
  if (!rows) return '';
  return [
    '<h3 class="plain">ملخص الخدمات والمخرجات</h3>',
    '<table class="grid"><thead><tr><th>الخدمة</th><th>المخرجات</th></tr></thead>',
    '<tbody>' + rows + '</tbody></table>',
  ].join('');
}

/** جدول عرض السعر: بند وقيمته، وصف الإجمالي لو فيه أكتر من بند. */
function priceTable(items: QuoteItem[], currency?: string | null): string {
  const rows = items.filter(i => i && String(i.label ?? '').trim());
  if (!rows.length) return '';
  const total = rows.reduce((sum, i) => {
    const n = Number(i.amount);
    return sum + (Number.isFinite(n) ? n : 0);
  }, 0);
  const body = rows
    .map(i => {
      const detail = i.detail ? '<span class="sub">' + esc(i.detail) + '</span>' : '';
      return '<tr><th>' + esc(i.label) + detail + '</th><td class="val">' + money(i.amount, currency) + '</td></tr>';
    })
    .join('');
  const totalRow = rows.length > 1
    ? '<tr class="total"><th>الإجمالي</th><td class="val">' + money(total, currency) + '</td></tr>'
    : '';
  return [
    '<h3 class="plain">عرض السعر</h3>',
    '<table class="grid price"><thead><tr><th>البند</th><th>القيمة</th></tr></thead>',
    '<tbody>' + body + totalRow + '</tbody></table>',
  ].join('');
}

function notesBlock(notes: string[], paymentTerms?: string | null): string {
  const terms = paymentTerms
    ? '<h3 class="plain">شروط الدفع</h3><p class="tagline">' + esc(paymentTerms) + '</p>'
    : '';
  const list = notes.filter(n => String(n ?? '').trim());
  const bullets = list.length
    ? '<h3 class="plain">شروط وملاحظات</h3><ul class="notes">' +
      list.map(n => '<li>' + esc(n) + '</li>').join('') + '</ul>'
    : '';
  // ⚠ الاتنين في بلوك واحد ما ينقسمش: لما شروط الدفع فضلت في صفحة والملاحظات
  // راحت للّي بعدها، طلعت ورقة فيها أربع نقاط وباقيها فاضي.
  if (!terms && !bullets) return '';
  return '<div class="tail">' + terms + bullets + '</div>';
}

function clientBlock(input: QuotePdfInput): string {
  const bits: string[] = [];
  if (input.clientPhone) {
    bits.push('<div class="cl"><span>رقم التواصل</span><b dir="ltr">' + esc(input.clientPhone) + '</b></div>');
  }
  if (input.clientWebsite) {
    bits.push('<div class="cl"><span>الموقع</span><b dir="ltr">' + esc(input.clientWebsite) + '</b></div>');
  }
  if (input.quoteCode) {
    bits.push('<div class="cl"><span>رقم العرض</span><b dir="ltr">' + esc(input.quoteCode) + '</b></div>');
  }
  if (!bits.length) return '';
  return '<div class="client">' + bits.join('') + '</div>';
}

function documentHtml(input: QuotePdfInput): string {
  const services = (input.services ?? []).filter(Boolean);
  const notes = input.notes ?? [];
  const when = dateLabel(input.createdAt);
  const validity = Number(input.validityDays ?? 15);

  const chips = [
    '<span class="chip">صلاحية العرض: ' + num(validity) + ' يوم</span>',
    '<span class="chip">تاريخ العرض: ' + esc(when) + '</span>',
    input.durationLabel ? '<span class="chip">مدة التعاقد: ' + esc(input.durationLabel) + '</span>' : '',
  ].filter(Boolean).join('');

  const sections = services.map((s, i) => serviceSection(s, i)).join('');

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>عرض سعر — ${esc(input.clientName)}</title>
<style>
  /* ⚠ هامش الـ @page ما بيتلوّنش في الطباعة مهما عملت، فهو صفر هنا والمسافات
     الآمنة متبنية جوه الورقة بجدول: الـ thead بيكرّر الهيدر فوق كل صفحة
     والـ tfoot بيكرّر الفوتر تحتها. نفس حل reportPdf.ts بالظبط. */
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  html, body { background: ${PAPER}; }
  ${BEIRUTI_FONT_CSS}
  body {
    margin: 0; color: ${INK};
    font-family: Beiruti, "Segoe UI", "Noto Naskh Arabic", Arial, system-ui, sans-serif;
    font-size: 10.5pt; line-height: 1.85;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }

  /* ── الغلاف: برّا جدول الورقة عشان الصورة توصل لحرف الورقة ───────────── */
  .cover {
    height: 297mm; background: ${PAPER};
    page-break-after: always; break-after: page;
    display: flex; flex-direction: column;
  }
  /* ⚠ الارتفاع مظبوط على نسبة الصورة نفسها (1200×796 ≈ 1.51)، يعني 210mm عرض
     تقابل 139mm طول. أي ارتفاع تاني بيخلّي cover يقصّ كلمة INTILLAQ اللي تحت. */
  .cover-art {
    height: 139mm; background: #000 center center / cover no-repeat;
    border-bottom: 1px solid ${LINE};
  }
  .cover-body {
    flex: 1; padding: 14mm 20mm 18mm;
    background: ${PAPER} radial-gradient(90% 55% at 50% 0%, ${DEEP} 0%, ${PAPER} 70%);
    text-align: center;
  }
  .cover-logo img { height: 34px; width: auto; }
  .cover-rule { height: 1px; background: ${BRAND}; opacity: .85; margin: 9mm 0 7mm; }
  .cover-brand { font-size: 17pt; font-weight: 700; margin: 0 0 4mm; }
  .cover h1 {
    font-size: 15pt; font-weight: 600; color: ${SOFT};
    margin: 0 0 9mm; line-height: 1.6;
  }
  .chips { display: flex; gap: 5mm; justify-content: center; flex-wrap: wrap; margin-bottom: 8mm; }
  .chip {
    border: 1px solid ${BRAND}; border-radius: 3mm; padding: 2.4mm 5mm;
    font-size: 9.5pt; font-weight: 600; color: ${INK}; white-space: nowrap;
  }
  .cover-lede {
    font-size: 10.5pt; color: ${SOFT}; line-height: 2;
    max-width: 150mm; margin: 0 auto; text-align: start;
  }
  .client {
    display: flex; gap: 6mm; justify-content: center; flex-wrap: wrap;
    margin-top: 9mm; padding-top: 6mm; border-top: 1px solid ${LINE};
  }
  .cl { text-align: center; }
  .cl span { display: block; font-size: 8pt; color: ${DIM}; letter-spacing: .04em; }
  .cl b { font-size: 10pt; font-weight: 600; color: ${BRAND}; }

  /* ── الورقة الداخلية ──────────────────────────────────────────────── */
  table.page { width: 100%; border-collapse: collapse; }
  table.page > thead td { padding: 10mm 16mm 5mm; }
  table.page > tbody > tr > td { padding: 0 16mm; vertical-align: top; }
  table.page > tfoot td { padding: 5mm 16mm 9mm; }

  .runhead { display: flex; align-items: center; justify-content: space-between; gap: 6mm; }
  .runhead img { height: 20px; width: auto; }
  .runhead span { font-size: 8.5pt; color: ${DIM}; text-align: start; }
  .runfoot {
    display: flex; justify-content: space-between; align-items: center;
    border-top: 1px solid ${LINE}; padding-top: 3mm;
    font-size: 8pt; color: ${DIM};
  }
  .runfoot span { direction: ltr; }

  /* ── أقسام الخدمات ───────────────────────────────────────────────── */
  .svc { break-inside: auto; margin-bottom: 9mm; }
  .svc h3, h3.plain {
    font-size: 12.5pt; font-weight: 700; color: ${INK};
    margin: 0 0 2mm; padding-bottom: 2.5mm;
    border-bottom: 1px solid ${LINE}; position: relative;
  }
  .svc h3::after, h3.plain::after {
    content: ""; position: absolute; inset-inline-start: 0; bottom: -1px;
    width: 26mm; height: 2px; background: ${BRAND};
  }
  .svc h3 .ord { color: ${BRAND}; }
  .svc h3 em { font-style: normal; font-weight: 600; color: ${DIM}; font-size: 10.5pt; }
  h3.plain { margin-top: 8mm; }
  .tagline { color: ${SOFT}; font-size: 10pt; margin: 3mm 0 4mm; }
  .blk { break-inside: avoid; margin-bottom: 4mm; }
  .blk h4 { font-size: 10.5pt; font-weight: 700; color: ${BRAND}; margin: 0 0 1.5mm; }
  .blk ul, ul.notes { margin: 0; padding: 0; list-style: none; }
  .blk li, ul.notes li {
    position: relative; padding-inline-start: 6mm; margin-bottom: 1.2mm;
    color: ${SOFT}; font-size: 10pt; break-inside: avoid;
  }
  .blk li::before, ul.notes li::before {
    content: ""; position: absolute; inset-inline-start: 1.5mm; top: 3.2mm;
    width: 1.6mm; height: 1.6mm; border-radius: 50%; background: ${BRAND};
  }
  ul.notes { margin-top: 3mm; }

  /* ── الجداول ─────────────────────────────────────────────────────── */
  table.grid {
    width: 100%; border-collapse: collapse; margin: 4mm 0 2mm;
    border: 1px solid ${BRAND};
  }
  table.grid thead th {
    background: ${DEEP}; color: ${BRAND}; font-size: 10.5pt; font-weight: 700;
    padding: 3mm 4mm; border: 1px solid ${BRAND}; text-align: center;
  }
  table.grid tbody th {
    text-align: start; font-weight: 700; color: ${INK}; font-size: 10pt;
    padding: 3mm 4mm; border: 1px solid ${LINE}; background: ${SURFACE}; width: 42%;
  }
  table.grid tbody td {
    padding: 3mm 4mm; border: 1px solid ${LINE}; color: ${SOFT}; font-size: 10pt;
  }
  table.grid tbody th .sub {
    display: block; font-weight: 400; font-size: 8.5pt; color: ${DIM}; line-height: 1.6;
  }
  table.grid td.val { text-align: center; color: ${BRAND}; font-weight: 700; font-size: 11pt; }
  table.grid tr.total th { background: ${DEEP}; color: ${BRAND}; }
  table.grid tr.total td.val { background: ${DEEP}; font-size: 13pt; }
  .n { font-feature-settings: "tnum"; }
  .cur { font-size: 9.5pt; font-weight: 600; }
  .dim { color: ${DIM}; }
  /* ⚠ الصف هو اللي ممنوع ينقسم، مش الجدول: منع قطع الجدول بينقل جدول كامل
     للصفحة اللي بعدها ويسيب نص ورقة فاضية. */
  .sheet tr { break-inside: avoid; }
  .tail { break-inside: avoid; }

  /* ── آخر صفحة ────────────────────────────────────────────────────── */
  .outro {
    height: 297mm; background: ${PAPER};
    page-break-before: always; break-before: page;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    text-align: center; padding: 20mm;
  }
  .outro img { height: 56px; width: auto; margin-bottom: 10mm; }
  .outro h2 { font-size: 24pt; font-weight: 700; margin: 0 0 6mm; }
  .outro p { font-size: 11pt; color: ${SOFT}; direction: ltr; margin: 0; }
  .wordmark {
    margin-top: 16mm; font-family: Georgia, "Times New Roman", serif;
    font-size: 46pt; font-weight: 700; letter-spacing: .06em;
    color: ${BRAND}; opacity: .17; line-height: 1;
  }
</style>
</head>
<body>

<div class="cover">
  <div class="cover-art" style="background-image:url('${QUOTE_COVER_DATA_URI}')"></div>
  <div class="cover-body">
    <div class="cover-logo"><img src="${INTILLAQ_LOGO_DATA_URI}" alt="intillaq"></div>
    <div class="cover-rule"></div>
    <p class="cover-brand">مؤسسة انطلاق</p>
    <h1>${esc(input.headline)}</h1>
    <div class="chips">${chips}</div>
    ${input.intro ? '<p class="cover-lede">' + esc(input.intro) + '</p>' : ''}
    ${clientBlock(input)}
  </div>
</div>

<table class="page sheet">
  <thead><tr><td>
    <div class="runhead">
      <img src="${INTILLAQ_LOGO_DATA_URI}" alt="intillaq">
      <span>${esc(input.headline)}</span>
    </div>
  </td></tr></thead>
  <tfoot><tr><td>
    <div class="runfoot">
      <span>info@intillaq.com</span>
      <span>https://intillaq.com/</span>
    </div>
  </td></tr></tfoot>
  <tbody><tr><td>
    ${sections}
    ${summaryTable(services)}
    ${priceTable(input.items ?? [], input.currency)}
    ${notesBlock(notes, input.paymentTerms)}
  </td></tr></tbody>
</table>

<div class="outro">
  <img src="${INTILLAQ_LOGO_DATA_URI}" alt="intillaq">
  <h2>اتصل بنا</h2>
  <p>info@intillaq.com | +966 54 902 7679 | https://intillaq.com/</p>
  <div class="wordmark">INTILLAQ</div>
</div>

</body></html>`;
}

/** بيفتح نافذة طباعة بالعرض. بيرجّع false لو المتصفح منع النافذة المنبثقة. */
export function printQuotePdf(input: QuotePdfInput): boolean {
  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) return false;

  win.document.open();
  win.document.write(documentHtml(input));
  win.document.close();

  // الطباعة بعد ما الفونت والصور يجهزوا، وإلا الغلاف بيطلع من غير صورة.
  const fire = () => { win.focus(); win.print(); };
  const ready = () => {
    const doc = win.document;
    const imgs = Array.from(doc.images).filter(i => !i.complete);
    const waits: Promise<unknown>[] = imgs.map(
      i => new Promise(res => { i.addEventListener('load', res); i.addEventListener('error', res); }),
    );
    if (doc.fonts?.ready) waits.push(doc.fonts.ready);
    const timeout = new Promise(res => window.setTimeout(res, 8000));
    void Promise.race([Promise.all(waits), timeout]).then(() => window.setTimeout(fire, 150));
  };
  if (win.document.readyState === 'complete') ready();
  else win.onload = ready;

  return true;
}

/** نفس المستند كـ HTML — للاختبار بالرندر من غير ما نفتح نافذة طباعة. */
export function quotePdfHtml(input: QuotePdfInput): string {
  return documentHtml(input);
}
