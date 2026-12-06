// تقرير العميل كـ PDF.
//
// بيتعمل بطباعة المتصفح (window.print → "حفظ كـ PDF") مش بمكتبة PDF، لسبب واحد مهم:
// مكتبات الـ PDF بتحتاج تضمين خط عربي وتتعامل مع اتجاه النص بنفسها، والنتيجة حروف
// مقطّعة أو مقلوبة. المتصفح بيرسم العربي صح أصلاً، وبيدّي PDF مختار من المستخدم
// بأي مقاس ورق — من غير أي مكتبة زيادة في الـ bundle.
//
// الهوية: هيدر غامق بلوجو انطلاق الحقيقي ولون الهوية، وجسم أبيض عشان يتقرا ويتطبع.
// التقرير الغامق كله كان هيبقى شبه الموقع أكتر، بس بيستهلك حبر وبيتقرا أوحش مطبوع.
// اللوجو متضمَّن base64 عن قصد (شوف src/assets/intillaqLogo.ts): نافذة الطباعة
// بتتفتح about:blank، فأي مسار نسبي مش هيتحمّل، وأي تحميل من الشبكة ممكن الطباعة
// تسبقه والصورة تطلع فاضية.

import { INTILLAQ_BRAND, INTILLAQ_LOGO_DATA_URI } from '../assets/intillaqLogo';

export interface ReportPdfInput {
  clientName: string;
  clientCode?: string | null;
  phone?: string | null;
  website?: string | null;
  company?: string | null;
  region?: string | null;
  owner?: string | null;
  reportMd: string;
  facts: Record<string, unknown> | null;
  generatedAt?: string | null;
  preparedBy?: string | null;
}

const BRAND = INTILLAQ_BRAND;
const BRAND_DEEP = '#2e3a00';
const INK = '#111111';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Markdown مبسّط → HTML. التقرير جاي من الموديل بأقسام ## ونقط -، فدي كل اللي محتاجينه.
 * أي حاجة تانية بتتعرض كنص عادي بعد التهريب، فمفيش HTML من الموديل بيتنفّذ.
 */
function markdownToHtml(md: string): string {
  const lines = esc(md).split(/\r?\n/);
  const out: string[] = [];
  let inList = false;

  const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { closeList(); continue; }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      closeList();
      const level = Math.min(heading[1].length + 1, 4); // ## → h3
      out.push(`<h${level}>${heading[2]}</h${level}>`);
      continue;
    }

    const bullet = line.match(/^[-*•]\s+(.*)$/);
    if (bullet) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${inline(bullet[1])}</li>`);
      continue;
    }

    closeList();
    out.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  return out.join('\n');
}

/** **عريض** و `كود` جوه السطر. */
function inline(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

/** شريط الملخص: أهم ٤ حقائق في أول نظرة، قبل ما حد يقرا سطر. */
function summaryHtml(facts: Record<string, unknown> | null): string {
  if (!facts) return '';
  const domain = facts.domain as { age_years?: number } | undefined;
  const social = (facts.social ?? {}) as Record<string, string>;
  const tags = (facts.marketing_tags ?? []) as string[];

  const cards: [string, string][] = [
    ['المنصة', esc(facts.platform ?? 'غير معروف')],
    ['عمر الدومين', domain?.age_years != null ? `${domain.age_years} سنة` : 'مافيش بيانات'],
    ['بكسلز تتبع', tags.length ? String(tags.length) : 'مفيش'],
    ['حسابات سوشيال', Object.keys(social).length ? String(Object.keys(social).length) : 'مفيش'],
  ];

  return `<div class="summary">${cards
    .map(([k, v]) => `<div class="card"><div class="card-k">${k}</div><div class="card-v">${v}</div></div>`)
    .join('')}</div>`;
}

function factsHtml(facts: Record<string, unknown> | null): string {
  if (!facts) return '';
  const domain = facts.domain as { age_years?: number; registrar?: string; registered?: string } | undefined;
  const social = (facts.social ?? {}) as Record<string, string>;
  const tags = (facts.marketing_tags ?? []) as string[];
  const meta = facts.meta as { title?: string; prices?: string[]; hasCart?: boolean } | undefined;

  const rows: [string, string][] = [
    ['المنصة', esc(facts.platform ?? '—')],
    ['عمر الدومين', domain?.age_years != null ? `${domain.age_years} سنة` : '—'],
    ['مسجّل عند', esc(domain?.registrar ?? '—')],
    ['الموقع فتح', facts.site_reachable ? 'نعم' : 'لأ'],
    ['سلة شراء', meta?.hasCart ? 'موجودة' : 'مش ظاهرة'],
    ['بكسلز التتبع', tags.length ? esc(tags.join(' · ')) : 'مفيش'],
    ['حسابات سوشيال', Object.keys(social).length ? esc(Object.keys(social).join(' · ')) : 'مفيش'],
    ['عنوان الصفحة', esc(meta?.title ?? '—')],
  ];

  return `
    <h3>الحقائق المجمّعة من الموقع</h3>
    <p class="muted">دي البيانات الخام اللي التحليل اتبنى عليها — مش رأي، مقروءة من الموقع نفسه.</p>
    <table>
      <tbody>
        ${rows.map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('')}
      </tbody>
    </table>`;
}

function documentHtml(input: ReportPdfInput): string {
  // ar-EG بالأرقام اللاتينية: باقي التقرير (أسعار، عمر الدومين، تليفون) كله لاتيني،
  // والأرقام الهندية جنبهم بتبان كإنها غلطة.
  const fmt = (d: Date) => d.toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' });
  const when = fmt(input.generatedAt ? new Date(input.generatedAt) : new Date());
  const metaBits = [
    input.clientCode && `كود: ${esc(input.clientCode)}`,
    input.phone && `تليفون: ${esc(input.phone)}`,
    input.company && `الشركة: ${esc(input.company)}`,
    input.region && `الدولة: ${esc(input.region)}`,
    input.owner && `المسؤول: ${esc(input.owner)}`,
  ].filter(Boolean) as string[];

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>تقرير العميل — ${esc(input.clientName)}</title>
<style>
  @page { size: A4; margin: 13mm 12mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0; color: ${INK}; background: #fff;
    font-family: "Segoe UI", "Noto Naskh Arabic", "Arial", system-ui, sans-serif;
    font-size: 11pt; line-height: 1.75;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .sheet { max-width: 186mm; margin: 0 auto; }

  /* الهيدر: نفس إحساس الهوية — أسود بوهج زيتوني خفيف واللوجو اللايم */
  header.brand {
    background: #000 radial-gradient(120% 180% at 15% -40%, ${BRAND_DEEP} 0%, #000 60%);
    color: #fff; padding: 16px 20px; border-radius: 12px; margin-bottom: 20px;
    display: flex; align-items: center; justify-content: space-between; gap: 18px;
  }
  header.brand img { height: 30px; width: auto; display: block; }
  .doc-kind { font-size: 9.5pt; color: #9c9c9c; text-align: start; line-height: 1.6; }
  .doc-kind b { display: block; color: ${BRAND}; font-size: 10.5pt; font-weight: 600; }

  h1 { font-size: 18pt; margin: 0 0 6px; line-height: 1.35; }
  .client-meta { font-size: 9.5pt; color: #555; margin: 0 0 3px; }
  .client-meta span { margin-inline-end: 14px; white-space: nowrap; }
  .site { font-size: 9.5pt; color: #3a6ea5; }
  .rule { height: 3px; background: ${BRAND}; border-radius: 2px; margin: 12px 0 16px; }

  /* شريط الملخص */
  .summary { display: flex; gap: 8px; margin: 0 0 20px; }
  .summary .card {
    flex: 1; border: 1px solid #e6e6e6; border-top: 3px solid ${BRAND};
    border-radius: 8px; padding: 8px 10px; background: #fcfcfc;
  }
  .card-k { font-size: 8.5pt; color: #777; margin-bottom: 2px; }
  .card-v { font-size: 11.5pt; font-weight: 600; color: #1a1a1a; line-height: 1.35; }

  h2, h3 { margin: 20px 0 7px; line-height: 1.4; }
  h2 { font-size: 13.5pt; }
  h3 {
    font-size: 12pt; padding-inline-start: 11px; position: relative;
    border-inline-start: 4px solid ${BRAND};
  }
  h4 { font-size: 11pt; margin: 13px 0 4px; color: #333; }
  p { margin: 0 0 8px; }
  ul { margin: 0 0 10px; padding-inline-start: 18px; }
  li { margin-bottom: 5px; }
  li::marker { color: ${BRAND_DEEP}; }
  strong { color: #000; }
  code { background: #f2f2f2; padding: 1px 5px; border-radius: 3px; font-size: 10pt; }
  .muted { color: #666; font-size: 9.5pt; margin-top: -2px; }

  table { width: 100%; border-collapse: collapse; margin: 8px 0 14px; font-size: 10.5pt; }
  th, td { border: 1px solid #e6e6e6; padding: 7px 10px; text-align: start; vertical-align: top; }
  th { background: #fafafa; width: 34%; font-weight: 600; color: #444; }

  footer {
    margin-top: 24px; padding-top: 10px; border-top: 1px solid #e6e6e6;
    font-size: 8.5pt; color: #888;
    display: flex; justify-content: space-between; gap: 12px;
  }

  /* ما نقطعش قسم على صفحتين من غير داعي */
  h2, h3, h4 { page-break-after: avoid; break-after: avoid; }
  table, ul, .summary { page-break-inside: avoid; break-inside: avoid; }
</style>
</head>
<body>
  <div class="sheet">
    <header class="brand">
      <img src="${INTILLAQ_LOGO_DATA_URI}" alt="intillaq">
      <div class="doc-kind"><b>تقرير عميل</b>${esc(when)}</div>
    </header>

    <h1>${esc(input.clientName)}</h1>
    ${metaBits.length ? `<p class="client-meta">${metaBits.map(b => `<span>${b}</span>`).join('')}</p>` : ''}
    ${input.website ? `<p class="client-meta site" dir="ltr">${esc(input.website)}</p>` : ''}
    <div class="rule"></div>

    ${summaryHtml(input.facts)}

    ${markdownToHtml(input.reportMd || 'مفيش تحليل مكتوب في التقرير ده.')}

    ${factsHtml(input.facts)}

    <footer>
      <span>${input.preparedBy ? `اتعمل بواسطة: ${esc(input.preparedBy)}` : ''}</span>
      <span>البكسل معناه إن أداة تتبع مركّبة — مش دليل على حملة شغالة دلوقتي.</span>
    </footer>
  </div>
</body>
</html>`;
}

/**
 * بيفتح معاينة الطباعة على التقرير. المستخدم يختار "حفظ كـ PDF" من الديالوج.
 * بيرجّع false لو المتصفح منع النافذة (مانع النوافذ المنبثقة).
 */
export function printReportPdf(input: ReportPdfInput): boolean {
  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) return false;

  win.document.open();
  win.document.write(documentHtml(input));
  win.document.close();

  // الطباعة بعد ما الصفحة ترسم، وإلا بتطلع فاضية في بعض المتصفحات
  const fire = () => { win.focus(); win.print(); };
  if (win.document.readyState === 'complete') window.setTimeout(fire, 250);
  else win.onload = () => window.setTimeout(fire, 250);

  return true;
}
