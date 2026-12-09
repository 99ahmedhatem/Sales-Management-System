// تقرير العميل كـ PDF — بنفس شكل تقارير انطلاق الداخلية.
//
// بيتعمل بطباعة المتصفح (window.print → "حفظ كـ PDF") مش بمكتبة PDF، لسبب واحد مهم:
// مكتبات الـ PDF بتحتاج تضمين خط عربي وتتعامل مع اتجاه النص بنفسها، والنتيجة حروف
// مقطّعة أو مقلوبة. المتصفح بيرسم العربي صح أصلاً، وبيدّي PDF مختار من المستخدم
// بأي مقاس ورق — من غير أي مكتبة زيادة في الـ bundle.
//
// الهوية: الورقة كلها غامقة (#0a0a0a) باللايم #ddfd02 — نفس شكل التقرير التشويقي
// اللي بيتبعت للعملاء على الواتس، عشان اللي يستلم الاتنين يحس إنهم من نفس الجهة.
// ⚠ ده قرار أحمد بالنص، وبيلغي اللي كان مكتوب هنا قبل كده (جسم أبيض عشان الطباعة).
// التنازل مقصود ومعروف: الورقة الغامقة بتتقرا أحلى على الشاشة والموبايل — وده
// المسار الفعلي للتقرير — وبتستهلك حبر لو حد طبعها على ورق فعلاً.
// اللوجو متضمَّن base64 عن قصد (شوف src/assets/intillaqLogo.ts): نافذة الطباعة
// بتتفتح about:blank، فأي مسار نسبي مش هيتحمّل، وأي تحميل من الشبكة ممكن الطباعة
// تسبقه والصورة تطلع فاضية.
//
// البنية (081): الأقسام جاية من report_json بحقول ثابتة، والجداول بتتبني هنا من
// `facts` — يعني الأرقام اللي في التقرير مقروءة من الموقع، الموديل ما بيكتبهاش.
// التقارير القديمة فيها ماركداون بس، فلسه بيتعرض بنفس الشكل.

import { INTILLAQ_BRAND, INTILLAQ_LOGO_DATA_URI } from '../assets/intillaqLogo';

/** أقسام التقرير زي ما الموديل بيرجّعها (081). */
export interface ReportSections {
  summary?: string;
  works?: string[];
  fails?: string[];
  seo?: string;
  site?: string;
  speed?: string;
  verdict?: string;
  issues?: { title?: string; detail?: string }[];
  recommendations?: { title?: string; detail?: string }[];
  questions?: string[];
}

export interface ReportPdfInput {
  clientName: string;
  clientCode?: string | null;
  phone?: string | null;
  website?: string | null;
  company?: string | null;
  region?: string | null;
  owner?: string | null;
  reportMd: string;
  reportJson?: ReportSections | null;
  facts: Record<string, unknown> | null;
  generatedAt?: string | null;
  preparedBy?: string | null;
  /**
   * مين اللي هيقرا الورقة دي.
   *
   * ⚠ 'client' هو الافتراضي عن قصد. قسم «أسئلة يسألها السيلز في المكالمة» شغل
   * داخلي — أسئلة بنكتشف بيها احتياج العميل قبل ما نكلمه. لو الورقة اتبعتت
   * للعميل وهي فيها الأسئلة دي، بيقرا خطة المكالمة اللي هتتعمل معاه. فالخطأ
   * المكلف هنا هو التسريب مش النقص، والافتراضي لازم يكون الآمن.
   */
  audience?: 'client' | 'team';
}

const BRAND = INTILLAQ_BRAND;
const BRAND_DEEP = '#2e3a00';
/** خلفية اللايم الباهتة جوه الكروت الغامقة — لايم بشفافية، مش لون فاتح. */
const BRAND_TINT = 'rgba(221,253,2,.07)';
const INK = '#ececec';
/** الأحمر لازم يفتح على خلفية غامقة: #c0392b على #0a0a0a مابيبانش. */
const BAD = '#ff6f61';

/* ألوان الورقة الغامقة. الأسماء وصفية عشان أي تعديل بعدين يبقى في مكان واحد. */
const PAPER = '#0a0a0a';
const SURFACE = '#141414';
const SURFACE_2 = '#191919';
const LINE = '#282828';
const MUTED = '#a0a0a0';
const DIM = '#787878';
const GOOD = '#9fe870';
const LINK = '#8ab4f8';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** **عريض** و `كود` جوه السطر، بعد التهريب — فمفيش HTML من الموديل بينفّذ. */
function inline(text: unknown): string {
  return esc(text)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

/** عنوان قسم بالشريط اللايم. */
function section(title: string, body: string): string {
  return body ? `<h2>${esc(title)}</h2>${body}` : '';
}

const LATIN_DIGITS = 'ar-EG-u-nu-latn';

/* ───────────────────────── الجداول: أرقام مقروءة من الموقع ───────────────────────── */

const SOCIAL_LABELS: [string, string][] = [
  ['instagram', 'إنستجرام'],
  ['tiktok', 'تيك توك'],
  ['snapchat', 'سناب شات'],
  ['twitter', 'X (تويتر)'],
  ['facebook', 'فيسبوك'],
  ['linkedin', 'لينكدإن'],
  ['youtube', 'يوتيوب'],
  ['whatsapp', 'واتساب'],
];

/** الحضور على المنصات: موجود في الموقع ولا لأ — ومن غير أي ادعاء إن الحساب نشط. */
function platformsTable(facts: Record<string, unknown> | null): string {
  if (!facts) return '';
  const social = (facts.social ?? {}) as Record<string, string>;

  // مفيش ولا لينك؟ تمن صفوف «مش موجود» مش معلومة زيادة، دي حشو. سطر واحد يكفي.
  if (!Object.keys(social).length) {
    return `<p class="after-table">مفيش ولا لينك لحساب سوشيال في الصفحة اللي اتقريت — لا إنستجرام ولا تيك توك ولا سناب ولا فيسبوك ولا X ولا لينكدإن ولا يوتيوب ولا واتساب. دي أوضح فجوة ظاهرة من برّه.</p>`;
  }

  const rows = SOCIAL_LABELS.map(([key, label]) => {
    const link = social[key];
    return `<tr>
      <td class="t-name">${esc(label)}</td>
      <td class="${link ? 'ok' : 'bad'}">${link ? 'مذكور في الموقع' : 'مش موجود'}</td>
      <td dir="ltr" class="t-link">${link ? esc(link) : '—'}</td>
    </tr>`;
  }).join('');

  const found = Object.keys(social).length;
  const note = found
    ? `الموقع بيشاور على <strong>${found}</strong> ${found === 1 ? 'منصة' : 'منصات'} من ${SOCIAL_LABELS.length}. وجود اللينك معناه إن الحساب مذكور — مش إنه نشط؛ ده بيتأكد في المكالمة.`
    : 'مفيش ولا لينك لحساب سوشيال في الصفحة الرئيسية — ده أوضح فجوة ظاهرة من برّه.';

  return `
    <table class="grid">
      <thead><tr><th>المنصة</th><th>الحالة</th><th>الرابط</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="after-table">${note}</p>`;
}

/** قراءات تقنية من الصفحة الرئيسية: كل رقم هنا مقروء من الـ HTML. */
function technicalTable(facts: Record<string, unknown> | null): string {
  if (!facts) return '';
  if (facts.site_reachable === false || facts.page_unreadable === true) return '';
  const seo = (facts.seo ?? {}) as Record<string, unknown>;
  const domain = (facts.domain ?? {}) as Record<string, unknown>;
  const meta = (facts.meta ?? {}) as Record<string, unknown>;
  const tags = (facts.marketing_tags ?? []) as string[];
  const num = (v: unknown) => (typeof v === 'number' ? v.toLocaleString(LATIN_DIGITS) : null);

  const yes = (v: unknown, good = 'موجود', bad = 'مش موجود') =>
    `<span class="${v ? 'ok' : 'bad'}">${v ? good : bad}</span>`;

  const rows: [string, string][] = [
    ['المنصة اللي الموقع متبني عليها', esc(facts.platform ?? 'غير معروف')],
    ['عمر الدومين', domain.age_years != null ? `${num(domain.age_years)} سنة` : 'مافيش بيانات'],
    ['زمن تحميل الصفحة', facts.load_ms != null ? `${num(facts.load_ms)} مللي ثانية` : '—'],
    ['عدد الكلمات في الصفحة', num(seo.words_on_page) ?? '—'],
    [
      'صور من غير نص بديل (alt)',
      seo.images_total != null
        ? `${num(seo.images_without_alt)} من ${num(seo.images_total)}`
        : '—',
    ],
    [
      'وصف الصفحة (meta description)',
      seo.has_description
        ? `${num(seo.description_length)} حرف`
        : '<span class="bad">مش موجود</span>',
    ],
    ['عنوان الصفحة (title)', seo.title_length ? `${num(seo.title_length)} حرف` : '<span class="bad">مش موجود</span>'],
    ['عناوين H1', seo.h1_count != null ? `${num(seo.h1_count)}` : '—'],
    ['بيانات منظّمة (Schema)', yes(seo.has_schema)],
    ['Open Graph (شكل اللينك لما يتشارك)', yes(seo.has_open_graph)],
    ['جاهز للموبايل (viewport)', yes(seo.has_viewport, 'نعم', 'لأ')],
    ['روابط داخلية / خارجية', `${num(seo.internal_links) ?? '—'} / ${num(seo.external_links) ?? '—'}`],
    [
      'يمنع الفهرسة (noindex)',
      seo.blocks_indexing ? '<span class="bad">نعم — جوجل مش بيفهرس الصفحة</span>' : '<span class="ok">لأ</span>',
    ],
    ['robots.txt', yes(seo.has_robots_txt)],
    ['sitemap.xml', yes(seo.has_sitemap_xml)],
    ['بكسلز تتبع / إعلانات', tags.length ? esc(tags.join(' · ')) : '<span class="bad">مفيش</span>'],
    ['سلة شراء ظاهرة', yes(meta.hasCart, 'ظاهرة', 'مش ظاهرة')],
  ];

  return `<table class="grid two">
    <tbody>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</tbody>
  </table>`;
}



/**
 * الصفحة مافتحتش أو رجعت فاضية؟ نقول كده بصراحة بدل ما نطبع جدول كله «مش موجود».
 * تقرير بيقول لعميل إن موقعه من غير عنوان وهو عنده عنوان بيحرق السيلز قدامه، وده
 * بالظبط اللي حصل أول مرة: الرابط كان لمتجر سلة بمسار، وإحنا كنا بنقرا جذر الدومين.
 */
function unreadableNotice(facts: Record<string, unknown> | null): string {
  if (!facts) return '';
  const unreadable = facts.site_reachable === false || facts.page_unreadable === true;
  if (!unreadable) return '';
  const note = String(facts.site_note ?? 'الصفحة مااتقريتش من عندنا.');
  const domain = (facts.domain ?? {}) as Record<string, unknown>;
  return `<div class="warn">
    <b>القراءات التقنية مش متاحة لهذا العميل.</b> ${esc(note)}
    ${domain.page ? `<div class="warn-url" dir="ltr">${esc(domain.page)}</div>` : ''}
    <div class="warn-tail">يعني ماينفعش نقول إن الموقع ناقصه الحاجات دي — إحنا اللي ماقدرناش نقراها. افتح الرابط بنفسك قبل المكالمة.</div>
  </div>`;
}

/** سرعة الموقع: كل رقم مقروء من الصفحة نفسها — السيرفر، الحجم، اللي بيوقف الرسم، الصور. */
function speedTable(facts: Record<string, unknown> | null): string {
  if (facts?.site_reachable === false || facts?.page_unreadable === true) return '';
  const sp = (facts?.speed ?? null) as Record<string, unknown> | null;
  if (!sp) return '';
  const num = (v: unknown) => (typeof v === 'number' ? v.toLocaleString(LATIN_DIGITS) : '—');

  /** حكم بسيط على الرقم عشان الصفحة تتقرا من نظرة، مش مجرد أرقام. */
  const judge = (ok: boolean, text: string) => `<span class="${ok ? 'ok' : 'bad'}">${text}</span>`;

  // ⚠ الأرقام الأربعة الكبيرة (أول بايت، التحميل، الحجم، اللي بيوقف الرسم) ونسب الصور
  // بقت في الرسم البياني فوق. تكرارها هنا مرة تانية بيطوّل التقرير من غير ما يضيف
  // معلومة، والورقة اللي كلها جدول مكرر بتخلّي العميل يقلب من غير ما يقرا.
  // الجدول ده بقى للتفاصيل اللي مش في الرسم بس.
  const rows: [string, string][] = [
    ['الضغط (gzip/brotli)', judge(Boolean(sp.compressed), sp.compressed ? String(sp.compression) : 'مش مفعّل')],
    ['إجمالي السكربتات', num(sp.scripts_total)],
    [
      'نطاقات خارجية بتتحمّل مع الصفحة',
      judge((sp.third_party_hosts as number ?? 0) <= 8, num(sp.third_party_hosts)),
    ],
    ['ملفات خطوط', num(sp.font_files)],
  ];
  // سطر «—» مش معلومة، فالسيرفر بيتكتب بس لما يكون معروف فعلاً
  if (sp.server) rows.push(['السيرفر', esc(sp.server)]);

  return `<table class="grid two">
    <tbody>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</tbody>
  </table>`;
}

/**
 * رسم بياني لسرعة الموقع — بار أفقي لكل قياس.
 *
 * ⚠ القياسات بوحدات مختلفة (مللي ثانية، كيلوبايت، عدد)، ومحور واحد لأرقام
 * بوحدات مختلفة رسم كداب. فالمحور هنا حاجة واحدة بس: **نسبة الرقم من الحد
 * الموصى به**. الحد بيقع في نص المسار بالظبط (50%)، فالعين بتقرا «تحت الخط
 * ولا فوقه» من نظرة، والرقم الحقيقي بوحدته مكتوب جنب البار — فمفيش معلومة ضايعة.
 *
 * واللون مش لوحده بيحمل المعنى: كل بار مكتوب جنبه «ممتاز / فوق الحد»، عشان
 * التقرير يتطبع أبيض وأسود أو يتقرا بعمى ألوان وبرضه يفهم.
 *
 * الحدود مش مزاج: 800ms أول بايت هو حد جوجل لـ TTFB «محتاج تحسين»، و2.5s
 * تحميل هو حد LCP الجيد، و150KB لـ HTML لوحده رقم محترم، و3 موارد بتوقف الرسم
 * هو السقف اللي بعديه الصفحة بتبان فاضية للزائر لحظات محسوسة.
 */
function speedChart(facts: Record<string, unknown> | null): string {
  if (facts?.site_reachable === false || facts?.page_unreadable === true) return '';
  const sp = (facts?.speed ?? null) as Record<string, unknown> | null;
  if (!sp) return '';

  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const fmt = (v: number) => v.toLocaleString(LATIN_DIGITS);

  const bars: { label: string; value: number | null; limit: number; unit: string }[] = [
    { label: 'زمن أول بايت (سرعة السيرفر)', value: n(sp.ttfb_ms), limit: 800, unit: 'مللي ثانية' },
    { label: 'زمن تحميل الصفحة كاملة', value: n(sp.total_ms), limit: 2500, unit: 'مللي ثانية' },
    { label: 'حجم صفحة HTML', value: n(sp.page_kb), limit: 150, unit: 'كيلوبايت' },
    {
      label: 'موارد بتوقف رسم الصفحة',
      value: n((n(sp.scripts_blocking_render) ?? 0) + (n(sp.stylesheets_blocking_render) ?? 0)),
      limit: 3,
      unit: 'ملف',
    },
  ].filter(b => b.value != null);

  if (!bars.length) return '';

  const rows = bars.map(b => {
    const value = b.value as number;
    const ratio = value / b.limit;
    // الحد في نص المسار، والبار بيتقص عند الضعف — بار بيخرج بره الورقة مابيقولش حاجة زيادة
    const width = Math.max(1.5, Math.min(ratio * 50, 100));
    const over = ratio > 1;
    const verdict = ratio <= 0.6 ? 'ممتاز' : over ? 'فوق الحد' : 'مقبول';
    return `<div class="sb-row">
      <div class="sb-label">${esc(b.label)}</div>
      <div class="sb-track">
        <div class="sb-fill ${over ? 'sb-over' : ''}" style="width:${width.toFixed(1)}%"></div>
        <div class="sb-limit"></div>
      </div>
      <div class="sb-value">
        <b>${fmt(value)}</b> ${esc(b.unit)}
        <span class="${over ? 'bad' : 'ok'}">· ${verdict}</span>
      </div>
    </div>`;
  }).join('');

  return `<div class="speedchart">
    <div class="sb-head">كل بار بيتقاس بالنسبة للحد الموصى به — الخط المتقطّع في النص هو الحد</div>
    ${rows}
    <div class="sb-scale"><span>0</span><span class="sb-scale-mid">الحد الموصى به</span><span>ضعف الحد</span></div>
  </div>`;
}

/**
 * الصور: نسبة الصور المظبوطة من إجمالي الصور. تلات أشرطة بنفس المحور (0–100%)،
 * فالمقارنة بينهم صحيحة. ده أهم جزء عملي في السرعة عند أغلب العملاء — الصور
 * عادةً هي تقل الصفحة كلها.
 */
function imagesChart(facts: Record<string, unknown> | null): string {
  if (facts?.site_reachable === false || facts?.page_unreadable === true) return '';
  const sp = (facts?.speed ?? null) as Record<string, unknown> | null;
  const total = typeof sp?.images_total === 'number' ? sp.images_total : 0;
  if (!total) return '';

  const items: [string, number][] = [
    ['تحميل مؤجل (lazy)', typeof sp?.images_lazy === 'number' ? sp.images_lazy : 0],
    ['أبعاد محدّدة', typeof sp?.images_with_dimensions === 'number' ? sp.images_with_dimensions : 0],
    ['صيغة حديثة (WebP/AVIF)', typeof sp?.images_modern_format === 'number' ? sp.images_modern_format : 0],
  ];

  const rows = items.map(([label, got]) => {
    const pct = Math.round((got / total) * 100);
    const weak = pct < 50;
    return `<div class="sb-row">
      <div class="sb-label">${esc(label)}</div>
      <div class="sb-track">
        <div class="sb-fill ${weak ? 'sb-over' : ''}" style="width:${Math.max(pct, 1.5)}%"></div>
      </div>
      <div class="sb-value">
        <b>${pct.toLocaleString(LATIN_DIGITS)}%</b>
        <span class="sb-sub">(${got.toLocaleString(LATIN_DIGITS)} من ${total.toLocaleString(LATIN_DIGITS)})</span>
      </div>
    </div>`;
  }).join('');

  return `<div class="speedchart">
    <div class="sb-head">الصور في الصفحة: إجمالي <b>${total.toLocaleString(LATIN_DIGITS)}</b> صورة — والنسبة دي من إجماليهم</div>
    ${rows}
  </div>`;
}

/**
 * الصفحات الداخلية اللي اتقريت فعلًا. القيمة هنا إن العميل يشوف صفحاته بالاسم:
 * «صفحة المنتجات من غير وصف» أقوى ألف مرة من «الموقع محتاج سيو».
 */
function pagesTable(facts: Record<string, unknown> | null): string {
  const pages = (facts?.pages ?? null) as Record<string, unknown>[] | null;
  if (!pages?.length) return '';
  const num = (v: unknown) => (typeof v === 'number' ? v.toLocaleString(LATIN_DIGITS) : '—');
  const mark = (ok: boolean, text: string) => `<span class="${ok ? 'ok' : 'bad'}">${text}</span>`;

  const rows = pages.map(p => {
    const dead = !p.status || (p.status as number) >= 400;
    const path = (() => {
      try { return new URL(String(p.url)).pathname || '/'; } catch { return String(p.url); }
    })();
    if (dead) {
      return `<tr>
        <td class="t-name" dir="ltr">${esc(path)}</td>
        <td colspan="4" class="bad">الصفحة مافتحتش من عندنا${p.status ? ` (${num(p.status)})` : ''}</td>
      </tr>`;
    }
    const imgs = p.images_total as number ?? 0;
    return `<tr>
      <td class="t-name" dir="ltr">${esc(path)}</td>
      <td>${p.title_length ? mark(true, `${num(p.title_length)} حرف`) : mark(false, 'مفيش')}</td>
      <td>${p.has_description ? mark(true, 'موجود') : mark(false, 'مفيش')}</td>
      <td>${mark((p.h1_count as number ?? 0) === 1, num(p.h1_count))}</td>
      <td>${imgs ? mark((p.images_without_alt as number ?? 0) === 0, `${num(p.images_without_alt)} من ${num(imgs)}`) : '—'}</td>
    </tr>`;
  }).join('');

  return `
    <table class="grid">
      <thead><tr><th>الصفحة</th><th>العنوان (title)</th><th>الوصف</th><th>H1</th><th>صور بدون alt</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="after-table">القراءة دي على <strong>${num(pages.length + 1)}</strong> صفحة من الموقع (الرئيسية + أهم الصفحات الداخلية المرتبطة بيها)، مش عيّنة كاملة للموقع كله.</p>`;
}

/** فحوصات على مستوى الموقع كله — مش على صفحة واحدة. */
function siteChecksTable(facts: Record<string, unknown> | null): string {
  const c = (facts?.site_checks ?? null) as Record<string, unknown> | null;
  if (!c) return '';
  const num = (v: unknown) => (typeof v === 'number' ? v.toLocaleString(LATIN_DIGITS) : '—');
  const verdict = (v: unknown, good: string, bad: string) =>
    v == null ? '<span>مااتأكدناش</span>' : `<span class="${v ? 'ok' : 'bad'}">${v ? good : bad}</span>`;

  const sitemapCell = c.sitemap_is_index != null
    ? `فهرس فيه ${num(c.sitemap_is_index)} ملف`
    : c.sitemap_url_count != null
      ? (c.sitemap_url_count as number) > 0
        ? `<span class="${(c.sitemap_url_count as number) >= 10 ? 'ok' : 'bad'}">${num(c.sitemap_url_count)} رابط</span>`
        : '<span class="bad">فاضي</span>'
      : '<span class="bad">مش موجود</span>';

  const rows: [string, string][] = [
    ['عدد الصفحات اللي اتقريت', num(c.pages_read)],
    [
      'التحويل من http لـ https',
      verdict(c.http_redirects_to_https, 'بيتحوّل تلقائي', 'مابيتحوّلش — زيارة مكشوفة'),
    ],
    [
      'رابط غلط بيرجّع 404',
      c.missing_page_returns_404 == null
        ? '<span>مااتأكدناش</span>'
        : c.missing_page_returns_404
          ? '<span class="ok">نعم</span>'
          : `<span class="bad">لأ — بيرجّع ${num(c.missing_page_status)}، فجوجل بيفهرس صفحات وهمية</span>`,
    ],
    ['خريطة الموقع (sitemap.xml)', sitemapCell],
    ['robots.txt بيدلّ على الخريطة', verdict(c.robots_names_sitemap, 'نعم', 'لأ')],
    [
      'robots.txt بيمنع الموقع كله',
      c.robots_blocks_everything == null
        ? '<span>مااتأكدناش</span>'
        : c.robots_blocks_everything
          ? '<span class="bad">نعم — ده بيقفل الموقع على جوجل</span>'
          : '<span class="ok">لأ</span>',
    ],
  ];

  return `<table class="grid two">
    <tbody>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</tbody>
  </table>`;
}

/** إشارات الثقة: اللي بيحوّل الزائر لعميل، واللي غيابه بيتسمّى بالاسم. */
function trustTable(facts: Record<string, unknown> | null): string {
  if (facts?.site_reachable === false || facts?.page_unreadable === true) return '';
  const trust = (facts?.trust ?? null) as Record<string, boolean> | null;
  if (!trust) return '';
  const labels: [string, string][] = [
    ['has_testimonials', 'آراء عملاء'],
    ['has_reviews_widget', 'تقييمات موثّقة'],
    ['has_client_logos', 'شعارات عملاء'],
    ['has_case_studies', 'دراسات حالة'],
    ['has_blog', 'مدونة'],
    ['has_faq', 'أسئلة شائعة'],
    ['has_about', 'صفحة «من نحن»'],
    ['has_live_chat', 'شات مباشر'],
  ];
  return `<div class="chips">${labels
    .map(([k, label]) =>
      `<span class="chip ${trust[k] ? 'chip-ok' : 'chip-bad'}">${trust[k] ? '✓' : '✗'} ${esc(label)}</span>`)
    .join('')}</div>`;
}

/* ───────────────────────── الأقسام اللي الموديل بيكتبها ───────────────────────── */

function diagnosisHtml(works: string[], fails: string[]): string {
  if (!works.length && !fails.length) return '';
  const col = (title: string, mark: string, items: string[], kind: string) => `
    <div class="col ${kind}">
      <div class="col-head">${esc(title)} ${mark}</div>
      <ul>${items.map(i => `<li>${inline(i)}</li>`).join('')}</ul>
    </div>`;

  return `<div class="cols">
    ${works.length ? col('يعمل جيدًا', '✓', works, 'col-ok') : ''}
    ${fails.length ? col('لا يعمل', '✗', fails, 'col-bad') : ''}
  </div>`;
}

function issuesHtml(issues: { title?: string; detail?: string }[]): string {
  if (!issues.length) return '';
  return `<ul class="issues">${issues
    .map(i => `<li>${i.title ? `<b>${esc(i.title)}:</b> ` : ''}${inline(i.detail ?? '')}</li>`)
    .join('')}</ul>`;
}

function recommendationsHtml(recs: { title?: string; detail?: string }[]): string {
  if (!recs.length) return '';
  return `<ol class="recs">${recs
    .map((r, n) => `<li>
        <span class="num">${(n + 1).toLocaleString(LATIN_DIGITS)}</span>
        <span class="rec-body">${r.title ? `<strong>${esc(r.title)}.</strong> ` : ''}${inline(r.detail ?? '')}</span>
      </li>`)
    .join('')}</ol>`;
}

/**
 * التقارير القديمة (قبل 081) فيها ماركداون بس. بنعرضها زي ما هي بدل ما نضيّعها،
 * والجداول فوقها بتتبني من facts عادي — فحتى القديم بيطلع بالشكل الجديد.
 */
function legacyMarkdown(md: string): string {
  const lines = esc(md).split(/\r?\n/);
  const out: string[] = [];
  let inList = false;
  const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) { closeList(); continue; }

    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) { closeList(); out.push(`<h2>${heading[2]}</h2>`); continue; }

    const bullet = line.match(/^[-*•]\s+(.*)$/);
    if (bullet) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${bullet[1].replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')}</li>`);
      continue;
    }

    closeList();
    out.push(`<p>${line.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')}</p>`);
  }
  closeList();
  return out.join('\n');
}

/* ───────────────────────────────── المستند ───────────────────────────────── */

function documentHtml(input: ReportPdfInput): string {
  // ar-EG بالأرقام اللاتينية: باقي التقرير (أسعار، عمر الدومين، تليفون) كله لاتيني،
  // والأرقام الهندية جنبهم بتبان كإنها غلطة.
  const d = input.generatedAt ? new Date(input.generatedAt) : new Date();
  const when = d.toLocaleDateString(LATIN_DIGITS, { day: 'numeric', month: 'long', year: 'numeric' });
  const monthYear = d.toLocaleDateString(LATIN_DIGITS, { month: 'long', year: 'numeric' });

  const r = input.reportJson ?? null;
  const works = r?.works ?? [];
  const fails = r?.fails ?? [];
  const hasSections = Boolean(
    r && (r.summary || works.length || fails.length || r.seo || r.site || r.speed || r.verdict
      || r.issues?.length || r.recommendations?.length),
  );

  // الاسم أحيانًا بيبقى عنوان الصفحة كامل (اتسحب كده وقت تجميع الداتا). بنقصّه في
  // الهيدر عشان ما يبلعش الصفحة، والاسم الكامل بيفضل في سطر البيانات تحته.
  const shortName = input.clientName.length > 48 ? `${input.clientName.slice(0, 48)}…` : input.clientName;

  const metaBits = [
    input.clientCode && `كود: ${esc(input.clientCode)}`,
    input.phone && `تليفون: ${esc(input.phone)}`,
    input.company && `الشركة: ${esc(input.company)}`,
    input.region && `الدولة: ${esc(input.region)}`,
    input.owner && `المسؤول: ${esc(input.owner)}`,
  ].filter(Boolean) as string[];

  // مصدر الأرقام: بيتغيّر بتغيّر عدد الصفحات اللي اتقريت فعلاً، فالملاحظة ما تدّعيش
  // قراءة أوسع من اللي حصل.
  const pagesRead = Number(((input.facts?.site_checks ?? {}) as Record<string, unknown>).pages_read ?? 0);
  const readScope = pagesRead > 1
    ? `${pagesRead.toLocaleString(LATIN_DIGITS)} صفحات من الموقع`
    : 'الصفحة الرئيسية للموقع';
  const provenance = `<p class="note">ملاحظة: كل الأرقام أعلاه مقروءة آليًا من ${readScope} بتاريخ ${esc(when)}، وقابلة للتغيّر. وجود بكسل تتبع معناه إن الأداة مركّبة — مش دليل على حملة شغالة دلوقتي.</p>`;

  const body = hasSections
    ? `
      ${unreadableNotice(input.facts)}

      ${r?.summary ? section('الملخص التنفيذي', `<div class="callout">${inline(r.summary)}</div>`) : ''}

      ${section('الحضور على المنصات', platformsTable(input.facts))}

      ${section('قراءات تقنية من الصفحة الرئيسية', technicalTable(input.facts) + trustTable(input.facts))}

      ${section('التشخيص: ما الذي يعمل وما الذي لا يعمل', diagnosisHtml(works, fails))}

      ${r?.seo ? section('تحليل السيو', `<p>${inline(r.seo)}</p>`) : ''}

      ${section('الموقع ككل والمشاكل اللي فيه',
        (r?.site ? `<p>${inline(r.site)}</p>` : '') + pagesTable(input.facts) + siteChecksTable(input.facts))}

      ${section('سرعة الموقع', (r?.speed ? `<p>${inline(r.speed)}</p>` : '')
        + speedChart(input.facts) + imagesChart(input.facts) + speedTable(input.facts))}

      ${r?.verdict ? `<p class="verdict"><b>الخلاصة:</b> ${inline(r.verdict)}</p>` : ''}

      ${section('مشاكل تقنية يجب إصلاحها', issuesHtml(r?.issues ?? []))}

      ${section('التوصيات — بالأولوية', recommendationsHtml(r?.recommendations ?? []))}

      <div class="tail">
        ${input.audience === 'team'
          ? section('أسئلة يسألها السيلز في المكالمة',
              (r?.questions ?? []).length
                ? `<div class="internal">للاستخدام الداخلي — مش للإرسال للعميل</div>
                   <ul class="qs">${(r?.questions ?? []).map(q => `<li>${inline(q)}</li>`).join('')}</ul>`
                : '')
          : ''}
        ${provenance}
      </div>
    `
    : `
      ${unreadableNotice(input.facts)}
      ${section('الحضور على المنصات', platformsTable(input.facts))}
      ${section('قراءات تقنية من الصفحة الرئيسية', technicalTable(input.facts) + trustTable(input.facts))}
      ${section('الموقع ككل والمشاكل اللي فيه', pagesTable(input.facts) + siteChecksTable(input.facts))}
      ${section('سرعة الموقع', speedChart(input.facts) + imagesChart(input.facts) + speedTable(input.facts))}
      ${legacyMarkdown(input.reportMd || 'مفيش تحليل مكتوب في التقرير ده.')}
      ${provenance}
    `;

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>تقرير — ${esc(input.clientName)}</title>
<style>
  /* ⚠ هامش الـ @page نفسه ما بيتلوّنش أبداً في الطباعة: لا خلفية html ولا عنصر
     ثابت بإزاحات سالبة بيوصلوه (اتجرّبوا الاتنين، والنتيجة إطار أبيض حوالين
     الورقة الغامقة على كل صفحة). فالهامش هنا صفر، والمسافات الآمنة متبنية جوه
     الورقة بجدول: الـ thead بيكرّر مسافة فوق على كل صفحة، والـ tfoot بيكرّر
     الفوتر تحتها — ودي كمان شالت حيلة position fixed القديمة للفوتر. */
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  html { background: ${PAPER}; }
  body {
    margin: 0; color: ${INK}; background: ${PAPER};
    font-family: "Segoe UI", "Noto Naskh Arabic", "Arial", system-ui, sans-serif;
    font-size: 10.5pt; line-height: 1.7;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  /* شبكة الورقة: صف واحد للمحتوى، ورأس وتذييل بيتكرروا على كل صفحة. */
  table.page { width: 100%; border-collapse: collapse; }
  table.page > thead td { height: 14mm; padding: 0; }
  table.page > tbody > tr > td { padding: 0 12mm; vertical-align: top; }
  table.page > tfoot td { padding: 6px 12mm 9mm; }
  .sheet { max-width: 186mm; margin: 0 auto; }

  /* الهيدر: نفس إحساس الهوية — أسود بوهج زيتوني خفيف واللوجو اللايم.
     ⚠ على ورقة غامقة الوهج لوحده ما بيفرّقش الهيدر عن باقي الصفحة، فالإطار
     الخفيف هو اللي بيحدّده — من غيره اللوجو بيطفو في الفراغ. */
  header.brand {
    background: #000 radial-gradient(120% 200% at 12% -50%, ${BRAND_DEEP} 0%, #000 62%);
    border: 1px solid ${LINE};
    color: #fff; padding: 18px 24px 20px; border-radius: 14px; margin-bottom: 16px;
  }
  header.brand img { height: 34px; width: auto; display: block; }
  .kicker { font-size: 9pt; color: ${MUTED}; margin: 12px 0 12px; }
  header.brand h1 { font-size: 21pt; margin: 0 0 8px; line-height: 1.35; }
  .byline { font-size: 9.5pt; color: #b9b9b9; margin: 0; }
  .pill {
    display: inline-block; margin-top: 14px; background: ${BRAND}; color: #000;
    font-size: 10pt; font-weight: 700; border-radius: 999px; padding: 5px 16px;
  }

  .client-meta { font-size: 9.5pt; color: ${MUTED}; margin: 0 0 3px; }
  .client-meta span { margin-inline-end: 14px; display: inline-block; }
  .site { font-size: 9.5pt; color: ${LINK}; }

  h2 {
    font-size: 13.5pt; margin: 16px 0 8px; line-height: 1.4;
    padding-inline-start: 12px; border-inline-start: 5px solid ${BRAND};
  }
  p { margin: 0 0 8px; }
  strong, b { color: #ffffff; }
  code { background: ${SURFACE_2}; padding: 1px 5px; border-radius: 3px; font-size: 9.5pt; }

  /* الملخص التنفيذي */
  .callout {
    background: ${BRAND_TINT}; border: 1px solid rgba(221,253,2,.22); border-radius: 12px;
    padding: 12px 16px; margin: 0 0 6px;
  }
  .verdict {
    border-inline-start: 4px solid ${BRAND}; background: ${SURFACE};
    padding: 10px 14px; border-radius: 8px; margin: 14px 0 6px;
  }

  table.grid { width: 100%; border-collapse: collapse; margin: 6px 0 4px; font-size: 10pt; }
  table.grid thead th {
    background: ${BRAND}; color: #000; font-weight: 700; padding: 7px 12px; text-align: start;
  }
  table.grid td, table.grid tbody th { padding: 5px 12px; border-bottom: 1px solid ${LINE}; text-align: start; }
  table.grid tbody tr:nth-child(even) { background: ${SURFACE}; }
  table.two tbody th { width: 46%; font-weight: 600; color: ${MUTED}; background: ${SURFACE_2}; }
  .t-name { font-weight: 600; }
  .t-link { color: ${LINK}; font-size: 9pt; word-break: break-all; }
  .ok { color: ${GOOD}; font-weight: 600; }
  .bad { color: ${BAD}; font-weight: 600; }
  .after-table { font-size: 9.5pt; color: ${MUTED}; margin: 8px 0 0; }

  .chips { margin: 10px 0 0; }
  .chip {
    display: inline-block; font-size: 9pt; border-radius: 999px;
    padding: 3px 11px; margin: 0 0 6px 6px; border: 1px solid ${LINE};
  }
  .chip-ok { background: ${BRAND_TINT}; border-color: rgba(221,253,2,.3); color: ${BRAND}; }
  .chip-bad { background: rgba(255,111,97,.1); border-color: rgba(255,111,97,.3); color: ${BAD}; }

  /* التشخيص في عمودين زي التقرير الأصلي */
  .cols { display: flex; gap: 12px; }
  .col { flex: 1; border: 1px solid ${LINE}; border-radius: 12px; padding: 12px 14px; }
  .col-ok { background: ${BRAND_TINT}; border-color: rgba(221,253,2,.22); }
  .col-bad { background: ${SURFACE}; }
  .col-head { font-weight: 700; font-size: 11pt; margin-bottom: 6px; }
  .col-ok .col-head { color: ${BRAND}; }
  .col-bad .col-head { color: ${BAD}; }
  .col ul { margin: 0; padding-inline-start: 16px; }
  .col li { margin-bottom: 5px; font-size: 9.5pt; }

  ul.issues { margin: 0; padding-inline-start: 18px; }
  ul.issues li { margin-bottom: 7px; }
  ul.issues b { color: ${BAD}; }
  ul.qs { margin: 0; padding-inline-start: 18px; }
  ul.qs li { margin-bottom: 5px; }
  li::marker { color: ${BRAND}; }

  /* التوصيات: رقم في دايرة لايم وكارت حواليه */
  ol.recs { list-style: none; margin: 0; padding: 0; }
  ol.recs li {
    display: flex; gap: 10px; align-items: flex-start;
    background: ${SURFACE}; border: 1px solid ${LINE}; border-inline-end: 4px solid ${BRAND};
    border-radius: 10px; padding: 8px 13px; margin-bottom: 6px;
  }
  .num {
    flex: none; width: 21px; height: 21px; border-radius: 6px; background: ${BRAND};
    color: #000; font-weight: 700; font-size: 9.5pt; text-align: center; line-height: 21px;
  }
  .rec-body { flex: 1; }

  /* رسم السرعة: بارات أفقية. كله divs مش SVG عن قصد — الطباعة بتتعامل مع
     الـ divs أضمن، و print-color-adjust فوق بيخلّي الخلفيات تطبع فعلاً. */
  .speedchart {
    background: ${SURFACE}; border: 1px solid ${LINE}; border-radius: 12px; padding: 12px 14px 10px;
    margin: 8px 0 10px; page-break-inside: avoid; break-inside: avoid;
  }
  .sb-head { font-size: 9pt; color: ${MUTED}; margin-bottom: 10px; }
  .sb-row { display: flex; align-items: center; gap: 10px; margin-bottom: 7px; }
  .sb-label { flex: none; width: 36%; font-size: 9.5pt; color: ${INK}; }
  .sb-track {
    position: relative; flex: 1; height: 13px;
    background: #2a2a2a; border-radius: 4px; overflow: hidden;
  }
  .sb-fill { height: 100%; background: ${BRAND}; border-radius: 4px; }
  .sb-over { background: ${BAD}; }
  /* الحد الموصى به: خط رأسي في نص المسار بالظبط */
  /* ⚠ الخط أبيض مش رمادي: لما البار بيعدّي الحد، الخط بيبقى فوق لون مليان —
     ورمادي على أحمر مابيبانش، والحد هو أهم حاجة في الرسمة كلها. */
  .sb-limit {
    position: absolute; top: 0; bottom: 0; inset-inline-start: 50%;
    width: 0; border-inline-start: 1.5px dashed #fff;
  }
  .sb-value { flex: none; width: 29%; font-size: 9pt; color: ${MUTED}; }
  .sb-value b { font-size: 10pt; }
  .sb-sub { color: ${DIM}; }
  .sb-scale {
    display: flex; justify-content: space-between;
    font-size: 8pt; color: ${DIM}; margin-top: 4px;
    padding-inline-start: calc(36% + 10px); padding-inline-end: calc(29% + 10px);
  }
  .sb-scale-mid { color: ${MUTED}; }

  /* شريط بيفرّق النسخة الداخلية عن نسخة العميل — عشان اللي ماسك الورقة مطبوعة
     يعرف من نظرة إنها مش للإرسال، من غير ما يقرا المحتوى. */
  .internal {
    display: inline-block; margin-bottom: 6px; padding: 2px 8px;
    border: 1px solid ${BAD}; border-radius: 4px;
    color: ${BAD}; font-size: 8.5pt; font-weight: 700;
  }

  .warn {
    background: rgba(240,170,20,.1); border: 1px solid rgba(240,170,20,.3);
    border-inline-start: 4px solid #f0aa14;
    border-radius: 10px; padding: 12px 16px; margin: 0 0 10px; font-size: 10pt;
  }
  .warn-url { font-size: 9pt; color: ${LINK}; margin-top: 4px; word-break: break-all; }
  .warn-tail { font-size: 9.5pt; color: #e0c184; margin-top: 6px; }
  .note { font-size: 9pt; color: ${DIM}; margin-top: 14px; }
  /* آخر قسم والملاحظة بيمشوا مع بعض: ورقة فيها سطر الملاحظة لوحده شكلها غلطة. */
  .tail { page-break-inside: avoid; break-inside: avoid; }
  /* الفوتر بقى tfoot: المتصفح بيكرّره تحت كل صفحة ويحجز مكانه فعلاً، بدل
     position fixed اللي كان بيحتاج هامش @page محجوز ليه بإيدنا.
     ⚠ ممنوع أي باك-تيك جوه نص الـ HTML ده: الملف كله تمبليت واحد، والباك-تيك
     بيقفله في النص وبيكسر البناء. */
  footer {
    padding-top: 6px; border-top: 1px solid ${LINE};
    font-size: 8.5pt; color: ${DIM};
    display: flex; justify-content: space-between; gap: 12px;
  }
  footer b { color: ${BRAND}; letter-spacing: .04em; }

  /* ما نقطعش قسم على صفحتين من غير داعي */
  h2 { page-break-after: avoid; break-after: avoid; }
  .cols, .callout, ol.recs li, .chips { page-break-inside: avoid; break-inside: avoid; }
  /* ⚠ الجدول نفسه مسموح يتقسم، والممنوع هو قطع الصف. جدول «القراءات التقنية»
     فيه ١٦ صف، ولو منعنا قطعه بيتنقل بالكامل للصفحة اللي بعدها ويسيب نص ورقة
     فاضية وراه — وده كان بيحصل فعلاً. الصف ما بينقسمش، فالجدول بيفضل مقروء. */
     ⚠ لازم تتحدد بـ .sheet: جدول الورقة الخارجي صفه الوحيد شايل المحتوى كله،
     ولو منعنا قطع الصف فيه التقرير هيحاول يتحشر في صفحة واحدة. */
  .sheet table { page-break-inside: auto; break-inside: auto; }
  .sheet tr { page-break-inside: avoid; break-inside: avoid; }
  .sheet thead { display: table-header-group; }
</style>
</head>
<body>
<table class="page">
<thead><tr><td></td></tr></thead>
<tfoot><tr><td>
  <footer>
    <span><b>INTILLAQ</b> · intillaq.com</span>
    <span>تقرير تحليل العميل — ${esc(monthYear)}</span>
  </footer>
</td></tr></tfoot>
<tbody><tr><td>
  <div class="sheet">
    <header class="brand">
      <img src="${INTILLAQ_LOGO_DATA_URI}" alt="intillaq">
      <div class="kicker">انطلاق · تقرير مبدئي</div>
      <h1>${esc(shortName)}</h1>
      <p class="byline">إعداد: ${esc(input.preparedBy || 'فريق انطلاق الرقمي')} · ${esc(when)}</p>
      <div><span class="pill">تحليل ورأي وتوصيات</span></div>
    </header>

    ${metaBits.length ? `<p class="client-meta">${metaBits.map(b => `<span>${b}</span>`).join('')}</p>` : ''}
    ${input.website ? `<p class="client-meta site" dir="ltr">${esc(input.website)}</p>` : ''}

    ${body}
  </div>
</td></tr></tbody>
</table>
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

/** نفس المستند كـ HTML — بيتستخدم في اختبار الشكل من غير ما نفتح نافذة طباعة. */
export function reportPdfHtml(input: ReportPdfInput): string {
  return documentHtml(input);
}
