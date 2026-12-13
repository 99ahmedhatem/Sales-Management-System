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
import { BEIRUTI_FONT_CSS } from '../assets/beirutiFont';

/** أقسام التقرير زي ما الموديل بيرجّعها (081). */
export interface ReportSections {
  summary?: string;
  works?: string[];
  fails?: string[];
  seo?: string;
  site?: string;
  speed?: string;
  verdict?: string;
  /**
   * كل مشكلة ومعاها حلّها في نفس البلوك. `fix` اتضافت بعد ما أحمد اعتمد شكل
   * تقرير عنان السماء: العميل بيقرا المشكلة والحل جنب بعض، فما يحسّش إن
   * الورقة بتعدّد عيوبه وبس. التقارير القديمة مفيهاش `fix` — بتتعرض من
   * غير سطر الحل عادي.
   */
  issues?: { title?: string; detail?: string; fix?: string }[];
  recommendations?: { title?: string; detail?: string }[];
  questions?: string[];

  /* ── الشكل اللي أحمد اعتمده في ديسمبر ٢٠٢٦ ────────────────────────────
     الحقول دي اختيارية كلها، والورقة بتقع على الحقول القديمة فوق لو مش
     موجودة — فالتقارير المحفوظة من قبل بتفضل تتعرض زي ما هي. */

  /** تقييم من ١٠ لكل محور. المفاتيح ثابتة عشان الشريط يترسم من غير تخمين. */
  scores?: { design?: number; content?: number; seo?: number; performance?: number };
  /** نقاط القوة — بتتعرض قبل المشاكل عشان الورقة ما تبدأش بالعيوب. */
  strengths?: string[];
  /** المشاكل مقسّمة على محاور، وكل مشكلة معاها أولويتها وحلّها. */
  axes?: {
    title?: string;
    subtitle?: string;
    issues?: { problem?: string; priority?: string; fix?: string }[];
  }[];
  /** خطة العمل على مراحل، وكل مرحلة ليها مداها الزمني. */
  plan?: { phase?: string; when?: string; items?: string[] }[];
  /** النتايج اللي الشغل بيستهدفها — **من غير أرقام موعودة**. */
  outcomes?: string[];
}

/**
 * باقة من `list_packages()` — بتتعرض في قسم التكلفة.
 *
 * ⚠ قرار أحمد: القسم ده **لنسخة الفريق بس**. السعر بيتقال في المكالمة بعد ما
 * المندوب يفهم احتياج العميل؛ ورقة فيها كل الباقات بتتبعت للعميل بتخلّيه
 * يقارن أرقام لوحده قبل ما حد يشرح له. و`min_price_sar` بيرجع null من
 * الداتابيز لو اليوزر مالوش صلاحية `packages.view_min_price` — فالداتابيز
 * هي اللي بتقرر مين يشوف أقل سعر، مش الورقة دي.
 */
export interface PackagePrice {
  id?: string;
  name?: string;
  description?: string | null;
  duration_months?: number | null;
  price_sar?: number | string | null;
  min_price_sar?: number | string | null;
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
  /** باقات انطلاق لقسم التكلفة. بتتجاهل تمامًا لو `audience` مش 'team'. */
  packages?: PackagePrice[] | null;
}

/* ألوان الورقة. جسم أبيض وبلوكات غامقة — نفس تقسيم التقرير اللي أحمد اعتمده.
   ⚠ اللايم (#ddfd02) مايتكتبش بيه نص على الأبيض: التباين تحت 1.5:1 ومش مقروء.
   فاللايم للبلوكات الغامقة بس، و ACCENT (زيتوني من نفس العيلة) للعناوين
   والأرقام على الصفحات البيضا. */
const BRAND = INTILLAQ_BRAND;
/* غلاف غامق وصفحات داخلية بيضا — الشكل اللي أحمد اعتمده (ديسمبر ٢٠٢٦).
   ⚠ اللايم ممنوع يتكتب بيه نص على الأبيض: التباين تحت 1.5:1. فعلى الصفحات
   البيضا اللايم بيشتغل **خلفية** (شارة سودا جواها لايم، أو شريط) والنص
   اللي فوقه أسود؛ والعناوين بتتكتب بالأسود. ACCENT = الأسود عشان أي كود
   قديم بيلوّن بيه نص يفضل مقروء. */
const ACCENT = '#111111';
const ACCENT_SOFT = 'rgba(221,253,2,.22)';
const BRAND_DEEP = '#2e3a00';
const DARK = '#111111';
const PAPER = '#ffffff';
const SURFACE = '#f5f5f3';
const INK = '#17171a';
const LINE = '#e3e3df';
const MUTED = '#5f5f66';
const DIM = '#8a8a90';
/* أخضر وأحمر معتمين: الفاتحين اللي كانوا على الخلفية السودا مش مقروءين على
   الأبيض ولا في الطباعة بالأبيض والأسود. */
const GOOD = '#2b7a3d';
const BAD = '#b4342a';
/* ألوان الأولوية في جداول المحاور. متقاسة على الأبيض، وكل واحدة معاها
   كلمتها مكتوبة — فاللون مش هو الدليل الوحيد لو الورقة اتطبعت أبيض وأسود. */
const PRIORITY: Record<string, { label: string; bg: string; fg: string }> = {
  critical: { label: 'حرجة', bg: '#b4342a', fg: '#ffffff' },
  high: { label: 'عالية', bg: '#f0b429', fg: '#1a1a1a' },
  medium: { label: 'متوسطة', bg: '#e8e8e4', fg: '#3a3a3a' },
  low: { label: 'منخفضة', bg: '#f2f2ef', fg: '#6b6b6b' },
};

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
/**
 * رأس القسم: رقم كبير بلاتيني صغير تحته على الشمال، والعنوان على اليمين وآخر
 * كلمة فيه بلون الهوية. `accent` هي الجزء اللي يتلوّن — لو مش موجود العنوان
 * كله بيفضل أسود. بترجّع نص فاضي لو مفيش محتوى، فالعنوان ما يظهرش لوحده.
 */
function section(num: number, latin: string, title: string, body: string, accent = ''): string {
  if (!body) return '';
  const heading = accent && title.endsWith(accent)
    ? `${esc(title.slice(0, -accent.length))}<span>${esc(accent)}</span>`
    : esc(title);
  const n = String(num).padStart(2, '0');
  return `<div class="sec">
    <div class="sec-head"><h2>${heading}</h2></div>
    <div class="sec-n"><b>${n}</b><i>${esc(latin)}</i></div>
  </div>${body}`;
}

const LATIN_DIGITS = 'ar-EG-u-nu-latn';

/* ───────────────────────── الجداول: أرقام مقروءة من الموقع ───────────────────────── */

const SOCIAL_LABELS: [string, string][] = [
  ['instagram', 'إنستقرام'],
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

  // ⚠ أخطر صف في التقرير كله. الصفحة اللي تنبني بالجافاسكربت ما نشوف فوترها، فالجدول
  // كان يطبع «مو موجود» سبع مرات تحت تنبيه مكتوب فيه «ما ينفع نحكم على السوشيال» —
  // ورقة تناقض نفسها، والعميل فاتح متجره وشايف حساباته. هذا بالضبط اللي صار مع
  // ثلاث تقارير اتبعتت (ديسمبر ٢٠٢٦). لما القراءة ناقصة: ما نعرض إلا اللي شفناه فعلاً.
  if (facts.render_limited === true) {
    const seen = SOCIAL_LABELS.filter(([k]) => social[k]);
    if (!seen.length) return '';
    const rows = seen.map(([key, label]) => `<tr>
      <td class="t-name">${esc(label)}</td>
      <td class="ok">مذكور في الموقع</td>
      <td dir="ltr" class="t-link">${esc(social[key])}</td>
    </tr>`).join('');
    return `
      <table class="grid">
        <thead><tr><th>المنصة</th><th>الحالة</th><th>الرابط</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="after-table">هذي الحسابات اللي ظهرت لنا في الصفحة. صفحة المتجر تنبني بالجافاسكربت، فممكن يكون عندكم حسابات ثانية ما وصلتها قراءتنا — ما نعدّها ناقصة.</p>`;
  }

  // ما فيه ولا رابط؟ ثمان صفوف «مو موجود» مو معلومة زيادة، هذي حشو. سطر واحد يكفي.
  if (!Object.keys(social).length) {
    return `<p class="after-table">ما فيه ولا رابط لحساب سوشيال في الصفحة اللي انقرت — لا إنستقرام ولا تيك توك ولا سناب ولا فيسبوك ولا X ولا لينكدإن ولا يوتيوب ولا واتساب. هذي أوضح فجوة تبيّن من برّا.</p>`;
  }

  const rows = SOCIAL_LABELS.map(([key, label]) => {
    const link = social[key];
    return `<tr>
      <td class="t-name">${esc(label)}</td>
      <td class="${link ? 'ok' : 'bad'}">${link ? 'مذكور في الموقع' : 'مو موجود'}</td>
      <td dir="ltr" class="t-link">${link ? esc(link) : '—'}</td>
    </tr>`;
  }).join('');

  const found = Object.keys(social).length;
  const note = found
    ? `الموقع يشاور على <strong>${found}</strong> ${found === 1 ? 'منصة' : 'منصات'} من ${SOCIAL_LABELS.length}. وجود الرابط معناه إن الحساب مذكور في الموقع — مو إنه نشط.`
    : 'ما فيه ولا رابط لحساب سوشيال في الصفحة الرئيسية — هذي أوضح فجوة تبيّن من برّا.';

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
  if (facts?.render_limited === true) return '';
  const seo = (facts.seo ?? {}) as Record<string, unknown>;
  const domain = (facts.domain ?? {}) as Record<string, unknown>;
  const meta = (facts.meta ?? {}) as Record<string, unknown>;
  const tags = (facts.marketing_tags ?? []) as string[];
  const num = (v: unknown) => (typeof v === 'number' ? v.toLocaleString(LATIN_DIGITS) : null);

  const yes = (v: unknown, good = 'موجود', bad = 'مو موجود') =>
    `<span class="${v ? 'ok' : 'bad'}">${v ? good : bad}</span>`;

  const rows: [string, string][] = [
    ['المنصة اللي الموقع مبني عليها', esc(facts.platform ?? 'غير معروف')],
    ['عمر الدومين', domain.age_years != null ? `${num(domain.age_years)} سنة` : 'ما فيه بيانات'],
    ['زمن تحميل الصفحة', facts.load_ms != null ? `${num(facts.load_ms)} مللي ثانية` : '—'],
    ['عدد الكلمات في الصفحة', num(seo.words_on_page) ?? '—'],
    [
      'صور بدون نص بديل (alt)',
      seo.images_total != null
        ? `${num(seo.images_without_alt)} من ${num(seo.images_total)}`
        : '—',
    ],
    [
      'وصف الصفحة (meta description)',
      seo.has_description
        ? `${num(seo.description_length)} حرف`
        : '<span class="bad">مو موجود</span>',
    ],
    ['عنوان الصفحة (title)', seo.title_length ? `${num(seo.title_length)} حرف` : '<span class="bad">مو موجود</span>'],
    ['عناوين H1', seo.h1_count != null ? `${num(seo.h1_count)}` : '—'],
    ['بيانات منظّمة (Schema)', yes(seo.has_schema)],
    ['Open Graph (شكل اللينك لما يتشارك)', yes(seo.has_open_graph)],
    ['جاهز للموبايل (viewport)', yes(seo.has_viewport, 'نعم', 'لا')],
    ['روابط داخلية / خارجية', `${num(seo.internal_links) ?? '—'} / ${num(seo.external_links) ?? '—'}`],
    [
      'يمنع الفهرسة (noindex)',
      seo.blocks_indexing ? '<span class="bad">نعم — جوجل ما يفهرس الصفحة</span>' : '<span class="ok">لا</span>',
    ],
    ['robots.txt', yes(seo.has_robots_txt)],
    ['sitemap.xml', yes(seo.has_sitemap_xml)],
    ['بكسلز تتبع / إعلانات', tags.length ? esc(tags.join(' · ')) : '<span class="bad">ما فيه</span>'],
    ['سلة شراء ظاهرة', yes(meta.hasCart, 'ظاهرة', 'مو ظاهرة')],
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
function unreadableNotice(facts: Record<string, unknown> | null, forTeam = false): string {
  if (!facts) return '';
  const unreadable = facts.site_reachable === false || facts.page_unreadable === true;
  if (!unreadable) return '';
  const note = String(facts.site_note ?? 'الصفحة ما انقرت من عندنا.');
  const domain = (facts.domain ?? {}) as Record<string, unknown>;
  // ⚠ السطر الأخير يختلف حسب اللي ماسك الورقة. «افتح الرابط بنفسك قبل المكالمة»
  // كانت تتطبع في نسخة العميل كمان — تعليمات مندوب داخل مستند رايح لصاحب المتجر.
  const tail = forTeam
    ? 'يعني ما ينفع نقول إن الموقع ناقصه الأشياء هذي — إحنا اللي ما قدرنا نقراها. افتح الرابط بنفسك قبل المكالمة.'
    : 'يعني ما ينفع نحكم على الأشياء هذي من قراءتنا — القراءة هي اللي ما وصلت، مو الموقع.';
  return `<div class="warn">
    <b>القراءات التقنية مو متاحة لهذا الموقع.</b> ${esc(note)}
    ${domain.page ? `<div class="warn-url" dir="ltr">${esc(domain.page)}</div>` : ''}
    <div class="warn-tail">${tail}</div>
  </div>`;
}

/**
 * ⚠ أخطر من الصفحة اللي مااتقريتش: الصفحة اللي اتقريت **ناقصة**. سلة وزد بيرجّعوا قشرة
 * فيها عنوان وكلام، والفوتر والسوشيال والتقييمات والروابط الداخلية بتتركّب في المتصفح.
 * ساعتها الجداول دي بتطلع أصفار وبتتقري كـ«غياب» عند العميل وهو فاتح موقعه وشايفهم.
 * حصل فعليًا في تلات تقارير اتبعتت (ديسمبر ٢٠٢٦) وعميلة ردّت تقول إن التقرير غلط.
 * القاعدة: غياب الدليل مش دليل الغياب — نقول مش قرينا، مش «مش موجود».
 */
function renderLimitedNotice(facts: Record<string, unknown> | null): string {
  if (!facts || facts.render_limited !== true) return '';
  if (facts.site_reachable === false || facts.page_unreadable === true) return '';
  const why = String(facts.render_limited_why ?? 'الصفحة تنبني في المتصفح بالجافاسكربت.');
  const domain = (facts.domain ?? {}) as Record<string, unknown>;
  return `<div class="warn">
    <b>قرينا نسخة ناقصة من الصفحة، فشلنا القراءات اللي تعتمد على محتواها.</b> ${esc(why)}
    ${domain.page ? `<div class="warn-url" dir="ltr">${esc(domain.page)}</div>` : ''}
    <div class="warn-tail">حسابات السوشيال وآراء العملاء والمدونة والروابط الداخلية والصور ونصوصها البديلة — كلها ما ينفع نحكم عليها من هنا. أرقام السرعة تحت مقيسة من السيرفر وسليمة.</div>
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
  // ⚠ الضغط والسيرفر مقروءين من هيدرز الرد، فهما صحيحين دايمًا. الباقي (السكربتات،
  // النطاقات الخارجية، ملفات الخطوط) معدود من وسوم الصفحة — ومع القشرة الوسوم ناقصة،
  // فالأرقام هذي تطلع أقل من الحقيقة وتتقرا كأنها حكم على المتجر. تنشال.
  const rows: [string, string][] = [
    // ⚠ null = ما قدرنا نتأكد (Deno بيشيل هيدر content-encoding بعد ما يفك الضغط).
    // السطر كان يطبع «مو مفعّل» بالأحمر لكل موقع حتى اللي ضغطه ممتاز.
    ...(sp.compressed == null
      ? [['الضغط (gzip/brotli)', '<span>ما تأكدنا من قراءتنا</span>'] as [string, string]]
      : [['الضغط (gzip/brotli)', judge(Boolean(sp.compressed), sp.compressed ? String(sp.compression ?? 'مفعّل') : 'مو مفعّل')] as [string, string]]),
  ];
  if (facts?.render_limited !== true) {
    rows.push(['إجمالي السكربتات', num(sp.scripts_total)]);
    rows.push([
      'نطاقات خارجية تتحمّل مع الصفحة',
      judge((sp.third_party_hosts as number ?? 0) <= 8, num(sp.third_party_hosts)),
    ]);
    rows.push(['ملفات خطوط', num(sp.font_files)]);
  }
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
    // ⚠ معدود من وسوم <script> و<link> في الصفحة. مع القشرة الوسوم ناقصة، فالبار
    // يرسم رقمًا أقل من الحقيقة وبلون حكم — بار كذّاب أسوأ من بار ناقص.
    ...(facts?.render_limited === true ? [] : [{
      label: 'موارد توقف رسم الصفحة',
      value: n((n(sp.scripts_blocking_render) ?? 0) + (n(sp.stylesheets_blocking_render) ?? 0)),
      limit: 3,
      unit: 'ملف',
    }]),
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
    <div class="sb-head">كل بار يتقاس بالنسبة للحد الموصى به — الخط المتقطّع في النص هو الحد</div>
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
  if (facts?.render_limited === true) return '';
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
    <div class="sb-head">الصور في الصفحة: إجمالي <b>${total.toLocaleString(LATIN_DIGITS)}</b> صورة — والنسبة هذي من إجماليهم</div>
    ${rows}
  </div>`;
}

/**
 * الصفحات الداخلية اللي اتقريت فعلًا. القيمة هنا إن العميل يشوف صفحاته بالاسم:
 * «صفحة المنتجات من غير وصف» أقوى ألف مرة من «الموقع محتاج سيو».
 */
function pagesTable(facts: Record<string, unknown> | null): string {
  const pages = (facts?.pages ?? null) as Record<string, unknown>[] | null;
  // ⚠ مع القشرة، أعمدة المحتوى لكل صفحة داخلية مقروءة من قشرتها هي كمان —
  // نفس غلط الصفحة الرئيسية مكرر على مستوى تحت. اللي ينفع هو إن الصفحة ردت ولا لا.
  if (facts?.render_limited === true) return '';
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
        <td colspan="4" class="bad">الصفحة ما فتحت من عندنا${p.status ? ` (${num(p.status)})` : ''}</td>
      </tr>`;
    }
    const imgs = p.images_total as number ?? 0;
    return `<tr>
      <td class="t-name" dir="ltr">${esc(path)}</td>
      <td>${p.title_length ? mark(true, `${num(p.title_length)} حرف`) : mark(false, 'ما فيه')}</td>
      <td>${p.has_description ? mark(true, 'موجود') : mark(false, 'ما فيه')}</td>
      <td>${mark((p.h1_count as number ?? 0) === 1, num(p.h1_count))}</td>
      <td>${imgs ? mark((p.images_without_alt as number ?? 0) === 0, `${num(p.images_without_alt)} من ${num(imgs)}`) : '—'}</td>
    </tr>`;
  }).join('');

  return `
    <table class="grid">
      <thead><tr><th>الصفحة</th><th>العنوان (title)</th><th>الوصف</th><th>H1</th><th>صور بدون alt</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <p class="after-table">القراءة هذي على <strong>${num(pages.length + 1)}</strong> صفحة من الموقع (الرئيسية + أهم الصفحات الداخلية المرتبطة فيها)، مو عيّنة كاملة للموقع كله.</p>`;
}

/** فحوصات على مستوى الموقع كله — مش على صفحة واحدة. */
function siteChecksTable(facts: Record<string, unknown> | null): string {
  const c = (facts?.site_checks ?? null) as Record<string, unknown> | null;
  if (!c) return '';
  const num = (v: unknown) => (typeof v === 'number' ? v.toLocaleString(LATIN_DIGITS) : '—');
  const verdict = (v: unknown, good: string, bad: string) =>
    v == null ? '<span>ما تأكدنا</span>' : `<span class="${v ? 'ok' : 'bad'}">${v ? good : bad}</span>`;

  const sitemapCell = c.sitemap_is_index != null
    ? `فهرس فيه ${num(c.sitemap_is_index)} ملف`
    : c.sitemap_url_count != null
      ? (c.sitemap_url_count as number) > 0
        ? `<span class="${(c.sitemap_url_count as number) >= 10 ? 'ok' : 'bad'}">${num(c.sitemap_url_count)} رابط</span>`
        : '<span class="bad">فاضي</span>'
      : '<span class="bad">مو موجود</span>';

  const rows: [string, string][] = [
    ['عدد الصفحات اللي انقرت', num(c.pages_read)],
    [
      'التحويل من http لـ https',
      verdict(c.http_redirects_to_https, 'يتحوّل تلقائي', 'ما يتحوّل — زيارة مكشوفة'),
    ],
    [
      'رابط غلط يرجّع 404',
      c.missing_page_returns_404 == null
        ? '<span>ما تأكدنا</span>'
        : c.missing_page_returns_404
          ? '<span class="ok">نعم</span>'
          : `<span class="bad">لا — يرجّع ${num(c.missing_page_status)}، فجوجل يفهرس صفحات وهمية</span>`,
    ],
    ['خريطة الموقع (sitemap.xml)', sitemapCell],
    ['robots.txt يدلّ على الخريطة', verdict(c.robots_names_sitemap, 'نعم', 'لا')],
    [
      'robots.txt يمنع الموقع كله',
      c.robots_blocks_everything == null
        ? '<span>ما تأكدنا</span>'
        : c.robots_blocks_everything
          ? '<span class="bad">نعم — هذا يقفل الموقع على جوجل</span>'
          : '<span class="ok">لا</span>',
    ],
  ];

  return `<table class="grid two">
    <tbody>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join('')}</tbody>
  </table>`;
}

/** إشارات الثقة: اللي بيحوّل الزائر لعميل، واللي غيابه بيتسمّى بالاسم. */
function trustTable(facts: Record<string, unknown> | null): string {
  if (facts?.site_reachable === false || facts?.page_unreadable === true) return '';
  if (facts?.render_limited === true) return '';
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
    ${works.length ? col('شغّال زين', '✓', works, 'col-ok') : ''}
    ${fails.length ? col('ما يشتغل', '✗', fails, 'col-bad') : ''}
  </div>`;
}

/**
 * المشاكل: كل واحدة بلوك فيه رقم في دايرة، العنوان، الشرح، وتحتها سطر «الحل».
 *
 * ⚠ الشكل ده مقصود: المشكلة من غير حلّها جنبها بتخلّي الورقة قايمة عيوب.
 * لو `fix` مش موجودة (تقرير قديم) بيتعرض البلوك من غير سطر الحل — مش
 * بنخترع حل، ومش بنخفي المشكلة.
 */
function issuesHtml(issues: { title?: string; detail?: string; fix?: string }[]): string {
  if (!issues.length) return '';
  return `<div class="issues">${issues
    .map((i, n) => `<div class="issue">
      <div class="issue-n">${(n + 1).toLocaleString(LATIN_DIGITS)}</div>
      <div class="issue-body">
        ${i.title ? `<h3>${esc(i.title)}</h3>` : ''}
        ${i.detail ? `<p class="issue-what">${inline(i.detail)}</p>` : ''}
        ${i.fix ? `<p class="issue-fix"><span>الحل</span> ${inline(i.fix)}</p>` : ''}
      </div>
    </div>`)
    .join('')}</div>`;
}

/** خطة التنفيذ: نفس بيانات `recommendations` بترتيب مرقّم وعنوان بارز. */
function planHtml(recs: { title?: string; detail?: string }[]): string {
  if (!recs.length) return '';
  return `<ol class="recs">${recs
    .map((r, n) => `<li>
        <span class="num">${(n + 1).toLocaleString(LATIN_DIGITS)}</span>
        <span class="rec-body">${r.title ? `<strong>${esc(r.title)}.</strong> ` : ''}${inline(r.detail ?? '')}</span>
      </li>`)
    .join('')}</ol>`;
}

const AXIS_LABELS: [keyof NonNullable<ReportSections['scores']>, string][] = [
  ['design', 'التصميم وتجربة المستخدم'],
  ['content', 'المحتوى والنصوص'],
  ['seo', 'محركات البحث (SEO)'],
  ['performance', 'الأداء والتقنية'],
];

/**
 * بطاقات التقييم /١٠ لكل محور.
 *
 * ⚠ الدرجة دي **تقدير بشري من قراءة الموقع**، مش مقياس محسوب — والورقة
 * بتقول كده تحتها بالنص. من غير السطر ده الرقم بيتقرا كإنه نتيجة أداة قياس،
 * والعميل يسأل «جبتوا 3/10 منين؟» ومايكونش فيه جواب.
 */
function scoreCards(scores: ReportSections['scores'], when: string): string {
  if (!scores) return '';
  const cards = AXIS_LABELS
    .map(([key, label]) => {
      const raw = Number(scores[key]);
      if (!Number.isFinite(raw)) return '';
      const n = Math.max(0, Math.min(10, Math.round(raw)));
      return `<div class="score">
        <div class="score-v">${n.toLocaleString(LATIN_DIGITS)}<em>/10</em></div>
        <div class="score-bar"><i style="width:${n * 10}%"></i></div>
        <div class="score-l">${esc(label)}</div>
      </div>`;
    })
    .filter(Boolean);
  if (!cards.length) return '';
  return `<div class="scores">${cards.join('')}</div>
  <p class="score-note">تقييم مبدئي من فريق انطلاق، بناءً على مراجعة الموقع بتاريخ ${esc(when)}.</p>`;
}

/** شريط أرقام: إجمالي المشاكل وتوزيعها على الأولويات — محسوب من المحاور نفسها. */
function issueCounts(axes: NonNullable<ReportSections['axes']>): string {
  const all = axes.flatMap(a => a.issues ?? []);
  if (!all.length) return '';
  const by = (k: string) => all.filter(i => (i.priority ?? '').toLowerCase() === k).length;
  const cells: [string, number, string][] = [
    ['إجمالي الملاحظات', all.length, ''],
    ['ملاحظات حرجة', by('critical'), BAD],
    ['أولوية عالية', by('high'), '#b07d0a'],
    ['متوسطة ومنخفضة', by('medium') + by('low'), MUTED],
  ];
  return `<div class="counts">${cells
    .map(([label, n, color]) => `<div class="count">
      <b${color ? ` style="color:${color}"` : ''}>${n.toLocaleString(LATIN_DIGITS)}</b>
      <span>${esc(label)}</span>
    </div>`)
    .join('')}</div>`;
}

/** جدول محور واحد: رقم · المشكلة · الأولوية · الحل المقترح. */
function axisTable(issues: NonNullable<NonNullable<ReportSections['axes']>[number]['issues']>, from: number): string {
  const rows = issues.filter(i => i && (i.problem || i.fix));
  if (!rows.length) return '';
  return `<table class="grid axis">
    <thead><tr>
      <th class="ax-n">#</th><th>المشكلة</th><th class="ax-p">الأولوية</th><th>الحل المقترح</th>
    </tr></thead>
    <tbody>${rows.map((i, n) => {
      const p = PRIORITY[(i.priority ?? '').toLowerCase()] ?? PRIORITY.medium;
      return `<tr>
        <td class="ax-n">${(from + n).toLocaleString(LATIN_DIGITS)}</td>
        <td>${inline(i.problem ?? '')}</td>
        <td class="ax-p"><span class="pr" style="background:${p.bg};color:${p.fg}">${esc(p.label)}</span></td>
        <td class="ax-fix">${inline(i.fix ?? '')}</td>
      </tr>`;
    }).join('')}</tbody>
  </table>`;
}

/** خطة العمل: كل مرحلة عنوان + شارة مدة + نقاطها. */
function phasesHtml(plan: NonNullable<ReportSections['plan']>): string {
  const rows = plan.filter(p => p && (p.phase || (p.items ?? []).length));
  if (!rows.length) return '';
  return `<div class="phases">${rows.map(p => `<div class="phase">
    <div class="phase-head">
      <h3>${esc(p.phase ?? '')}</h3>
      ${p.when ? `<span class="when">${esc(p.when)}</span>` : ''}
    </div>
    <ul>${(p.items ?? []).map(i => `<li>${inline(i)}</li>`).join('')}</ul>
  </div>`).join('')}</div>`;
}

/**
 * لقطات من موقع العميل.
 *
 * بتتحمّل من mShots (خدمة ووردبريس المجانية، من غير مفتاح ولا حساب) وقت
 * فتح نافذة الطباعة — يعني من متصفح المستخدم، مش من سيرفرنا.
 * ⚠ أول طلب على رابط جديد بيرجّع صورة مؤقتة لحد ما اللقطة تتولّد، عشان كده
 * `warmScreenshots` بتندهها بدري، و`onerror` بتخفي الصورة بدل ما تسيب
 * مربع مكسور في ورقة رايحة لعميل.
 */
function shotUrl(url: string, width = 1200): string {
  return `https://s0.wp.com/mshots/v1/${encodeURIComponent(url)}?w=${width}`;
}

function screenshots(shots: { url: string; caption: string }[]): string {
  const rows = shots.filter(s => s.url);
  if (!rows.length) return '';
  return `<div class="shots">${rows.map(s => `<figure class="shot">
    <img src="${esc(shotUrl(s.url))}" alt="" onerror="this.closest('figure').style.display='none'">
    <figcaption>${esc(s.caption)}</figcaption>
  </figure>`).join('')}</div>`;
}

const SAR = (value: number | string | null | undefined): string => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n.toLocaleString(LATIN_DIGITS, { maximumFractionDigits: 0 }) : '—';
};

/**
 * جدول الباقات — نسخة الفريق بس (شوف PackagePrice). الأسعار بتيجي من
 * `list_packages()` زي ما هي: مفيش حساب ولا خصم ولا تقريب هنا، عشان الرقم
 * اللي المندوب يقوله في المكالمة يبقى هو نفسه اللي في شاشة الباقات.
 */
function pricingTable(packages: PackagePrice[]): string {
  const rows = packages.filter(p => p && p.name && Number(p.price_sar) > 0);
  if (!rows.length) return '';
  const hasMin = rows.some(p => Number(p.min_price_sar) > 0);
  return `<div class="internal">للاستخدام الداخلي — مو للإرسال للعميل</div>
  <table class="grid price">
    <thead><tr>
      <th>الباقة</th><th>المدة</th><th>السعر</th>${hasMin ? '<th>أقل سعر</th>' : ''}
    </tr></thead>
    <tbody>${rows.map(p => {
      const months = Number(p.duration_months ?? 0);
      return `<tr>
        <td><span class="t-name">${esc(p.name)}</span>${p.description ? `<div class="t-link">${esc(p.description)}</div>` : ''}</td>
        <td>${months > 0 ? `${months.toLocaleString(LATIN_DIGITS)} ${months === 1 ? 'شهر' : 'شهور'}` : '—'}</td>
        <td class="p-sar">${SAR(p.price_sar)}</td>
        ${hasMin ? `<td class="p-min">${SAR(p.min_price_sar)}</td>` : ''}
      </tr>`;
    }).join('')}</tbody>
  </table>
  <p class="after-table">الأسعار بالريال السعودي كما هي في شاشة الباقات. أي سعر تحت «أقل سعر» يحتاج موافقة.</p>`;
}

/**
 * «كيف قرينا الموقع»: القسم اللي بيقول للعميل إن كل رقم في الورقة مقروء من
 * موقعه مش مقدَّر — ويقول كمان **اللي ما قريناهوش**. ده اللي بيخلّي الورقة
 * تتحمّل المراجعة: عميلة ردّت قبل كده «في أخطاء بالتقرير» لما ادّعينا نقص
 * حاجة ما شفناهاش.
 */
function methodHtml(readScope: string, when: string): string {
  return `<p>كل رقم في هذا التقرير مقروء آليًا من ${esc(readScope)} بتاريخ ${esc(when)} — مو تقدير ولا متوسّط سوق.
  قرينا الصفحة نفسها بمسارها زي ما هي، وقِسنا التهيئة التقنية والسرعة والصور والروابط والحضور على المنصات من الصفحة مباشرة.</p>
  <p class="note">ما قِسنا أرقام الزيارات ولا مصادرها، لأنها تحتاج صلاحية دخول على أدوات القياس عندكم —
  وما نكتب رقم ما قِسناه. ووجود بكسل تتبّع معناه إن الأداة مركّبة، مو دليل على حملة شغّالة الحين.
  القراءة قابلة للتغيّر مع أي تحديث على الموقع.</p>`;
}

/** بلوك الختام — اللوجو وسطر دعوة. بيقفل الورقة بدل ما تنتهي على جدول. */
function closingBlock(): string {
  return `<div class="cta">
    <img src="${INTILLAQ_LOGO_DATA_URI}" alt="intillaq">
    <h3>جاهزين نبدأ معكم</h3>
    <p>أي ملاحظة في التقرير تبون تفاصيلها، نشرحها لكم على الموقع مباشرة ونوريكم وين بالضبط.</p>
  </div>`;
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
  const axes = (r?.axes ?? []).filter(a => (a.issues ?? []).length);
  const strengths = r?.strengths ?? [];
  const hasSections = Boolean(
    r && (r.summary || works.length || fails.length || r.seo || r.site || r.speed || r.verdict
      || r.issues?.length || r.recommendations?.length
      || axes.length || strengths.length || r.plan?.length || r.outcomes?.length),
  );

  // الاسم أحيانًا بيبقى عنوان الصفحة كامل (اتسحب كده وقت تجميع الداتا). بنقصّه في
  // الهيدر عشان ما يبلعش الصفحة، والاسم الكامل بيفضل في سطر البيانات تحته.
  const shortName = input.clientName.length > 48 ? `${input.clientName.slice(0, 48)}…` : input.clientName;

  // ⚠ كود العميل واسم المسؤول بيانات **داخلية**: بتتعرض لنسخة الفريق بس.
  // النسخة اللي بتروح للعميل بتوصل لطرف تاني، و«كود: CLT-…» و«المسؤول: عهد»
  // على غلافها بيقولوا له إنه سجل في قاعدة بيانات مبيعات — وده مش شكل التقرير
  // اللي المفروض يستلمه.
  const forTeam = input.audience === 'team';
  const metaBits = [
    forTeam && input.clientCode && `كود: ${esc(input.clientCode)}`,
    input.phone && `تليفون: ${esc(input.phone)}`,
    input.company && `الشركة: ${esc(input.company)}`,
    input.region && `الدولة: ${esc(input.region)}`,
    forTeam && input.owner && `المسؤول: ${esc(input.owner)}`,
  ].filter(Boolean) as string[];

  // مصدر الأرقام: بيتغيّر بتغيّر عدد الصفحات اللي انقرت فعلاً، فالملاحظة ما تدّعيش
  // قراءة أوسع من اللي حصل.
  const pagesRead = Number(((input.facts?.site_checks ?? {}) as Record<string, unknown>).pages_read ?? 0);
  const readScope = pagesRead > 1
    ? `${pagesRead.toLocaleString(LATIN_DIGITS)} صفحات من الموقع`
    : 'الصفحة الرئيسية للموقع';
  // شريط الأربع أرقام على الغلاف: أول نظرة بتجاوب على الأسئلة البديهية قبل ما
  // حد يقلّب. كله مقروء من facts — مفيش رقم هنا متحسوب أو متقدَّر.
  const f = input.facts ?? {};
  const fSpeed = (f.speed ?? {}) as Record<string, unknown>;
  const fDomain = (f.domain ?? {}) as Record<string, unknown>;
  const ageYears = Number(fDomain.age_years ?? 0);
  const tags = Array.isArray(f.marketing_tags) ? f.marketing_tags.length : 0;
  const socials = Number(f.social_count ?? 0);
  const loadMs = Number(fSpeed.total_ms ?? f.load_ms ?? 0);
  // الوحدة بتروح في السطر الصغير تحت الرقم، مش جنبه: رقم لاتيني وجنبه كلمة
  // عربية في سطر RTL بيلزقوا في بعض ويتقروا كإنهم كلمة واحدة («ثانية1.8»).
  const stat = (value: string, unit: string, label: string) =>
    `<div class="cover-stat"><b>${esc(value)}</b><span>${esc(unit ? `${label} · ${unit}` : label)}</span></div>`;
  const coverStats = `<div class="cover-stats">
    ${stat(String(f.platform ?? '—'), '', 'المنصة')}
    ${stat(loadMs > 0 ? (loadMs / 1000).toFixed(1) : '—', loadMs > 0 ? 'ثانية' : '', 'زمن التحميل')}
    ${stat(String(tags), '', 'أدوات تتبّع')}
    ${ageYears > 0
      ? stat(ageYears.toLocaleString(LATIN_DIGITS), 'سنة', 'عمر الدومين')
      : stat(String(socials), '', 'حساب تواصل')}
  </div>`;

  const provenance = `<p class="note">ملاحظة: كل الأرقام أعلاه مقروءة آليًا من ${readScope} بتاريخ ${esc(when)}، وقابلة للتغيّر. وجود بكسل تتبع معناه إن الأداة مركّبة — مو دليل على حملة شغّالة الحين.</p>`;

  // الترتيب ده هو اللي أحمد اعتمده (تقرير عنان السماء، ديسمبر ٢٠٢٦):
  // الكلام الأول — خلاصة، اللي شغّال، المشاكل بحلّها، الخطة — وبعدين الأرقام
  // كدليل. الترتيب القديم كان بيبدأ بجداول القراءات التقنية، فالعميل يقابل
  // جدول قبل ما يعرف ليه بنكلّمه أصلاً.
  //
  // ⚠ الأرقام بتتحسب من ترتيب الأقسام الظاهرة فعلاً، مش ثابتة في النداء:
  // `section()` بترجّع نص فاضي لو المحتوى فاضي، فرقم ثابت كان بيسيب فجوة
  // (٠١ ثم ٠٣) في أي تقرير ناقص قسم.
  // الصفحات اللي بتتصوّر: الرئيسية، وأول صفحتين داخليتين انقروا فعلاً.
  // ⚠ ما بنصوّرش صفحة ما قريناهاش: اللقطة بتتقري كدليل، ولو جابت صفحة
  // تانية غير اللي الكلام عليها بتبقى دليل على حاجة ما قلناهاش.
  const innerPages = (Array.isArray(f.pages) ? f.pages : []) as Record<string, unknown>[];
  const homeUrl = String(fDomain.page ?? fDomain.host ?? input.website ?? '');
  const shots = [
    homeUrl ? { url: homeUrl, caption: 'الصفحة الرئيسية كما تظهر للزائر' } : null,
    ...innerPages
      .filter(p => Number(p.status) === 200 && typeof p.url === 'string')
      .slice(0, 2)
      .map((p, i) => ({ url: String(p.url), caption: `صفحة داخلية ${(i + 1).toLocaleString(LATIN_DIGITS)} من الموقع` })),
  ].filter(Boolean) as { url: string; caption: string }[];

  // عدّاد مستمر عبر المحاور: المشكلة رقم ١٣ في المحور التاني تفضل ١٣، عشان
  // لما حد يقول «رقم ١٣» في المكالمة يلاقيها واحدة بس في الورقة.
  let seen = 0;
  const axisSections = axes.map(a => {
    const list = (a.issues ?? []).filter(i => i && (i.problem || i.fix));
    const html = `${a.subtitle ? `<p class="sec-lede">${inline(a.subtitle)}</p>` : ''}
      ${axisTable(list, seen + 1)}`;
    seen += list.length;
    return { title: a.title ?? 'ملاحظات', html };
  });

  const parts: [string, string, string, string][] = [
    ['SUMMARY', 'الملخّص التنفيذي',
      (r?.summary ? `<div class="callout">${inline(r.summary)}</div>` : '')
      + scoreCards(r?.scores, when)
      + (axes.length ? issueCounts(axes) : '')
      + (strengths.length
        ? `<h3 class="sub">نقاط القوة الحالية</h3>
           <ul class="bullets">${strengths.map(s => `<li>${inline(s)}</li>`).join('')}</ul>`
        : diagnosisHtml(works, fails))
      + (r?.verdict ? `<div class="verdict">${inline(r.verdict)}<span class="verdict-tag">— الخلاصة</span></div>` : ''),
      'التنفيذي'],
    ...axisSections.map(a => ['FINDINGS', a.title, a.html, ''] as [string, string, string, string]),
    ['SCREENS', 'الموقع كما يظهر للزائر', screenshots(shots), 'للزائر'],
    // التقارير القديمة مفيهاش محاور — بتقع على شكل «المشاكل + الحل» القديم.
    ['ISSUES', 'المشاكل اللي لقيناها', axes.length ? '' : issuesHtml(r?.issues ?? []), 'لقيناها'],
    ['PLAN', 'ماذا سنفعل؟ خطة العمل',
      (r?.plan?.length ? phasesHtml(r.plan) : planHtml(r?.recommendations ?? []))
      + ((r?.outcomes ?? []).length
        ? `<h3 class="sub">النتائج التي نعمل عليها</h3>
           <ul class="bullets">${(r?.outcomes ?? []).map(o => `<li>${inline(o)}</li>`).join('')}</ul>
           <p class="note">نتائج محركات البحث تراكمية ولا أحد يضمن ترتيبًا بعينه — نلتزم بالعمل والتقارير الشفافة.</p>`
        : ''),
      'خطة العمل'],
    // ⚠ جداول القراءات والسرعة **لنسخة الفريق بس**، وده قرار أحمد بعد ما قارن
    // الورقتين: صفحة مليانة شارات حمرا «مو موجود» تقلب التقرير لقايمة عيوب،
    // والعميل اللي بيقراها بيحس إننا بنعدّد عليه مش بنعرض عليه شغل.
    // الأرقام نفسها ما ضاعتش من نسخة العميل — هي جوه «المشاكل اللي لقيناها»
    // مكتوبة في سياقها ومعاها حلّها، وده اللي خلّى التقرير يعجبه أصلًا.
    // والمندوب محتاج الجداول قدامه في المكالمة، فهي باقية في نسخته.
    ['TECHNICAL', 'القراءات التقنية',
      forTeam
        ? platformsTable(input.facts) + technicalTable(input.facts) + trustTable(input.facts)
          + (r?.seo ? `<p class="after-table">${inline(r.seo)}</p>` : '')
          + (r?.site ? `<p class="after-table">${inline(r.site)}</p>` : '')
          + pagesTable(input.facts) + siteChecksTable(input.facts)
        : '', 'التقنية'],
    ['SPEED', 'سرعة الموقع', forTeam
      ? (r?.speed ? `<p>${inline(r.speed)}</p>` : '')
        + speedChart(input.facts) + imagesChart(input.facts) + speedTable(input.facts)
      : '', 'الموقع'],
    ['PRICING', 'الباقات والأسعار',
      forTeam ? pricingTable(input.packages ?? []) : '', 'والأسعار'],
    ['CALL', 'أسئلة المكالمة',
      forTeam && (r?.questions ?? []).length
        ? `<div class="internal">للاستخدام الداخلي — مو للإرسال للعميل</div>
           <ul class="qs">${(r?.questions ?? []).map(q => `<li>${inline(q)}</li>`).join('')}</ul>`
        : '', 'المكالمة'],
    ['METHOD', 'كيف قرينا الموقع', methodHtml(readScope, when), 'قرينا الموقع'],
  ];
  let n = 0;
  const numbered = parts
    .map(([latin, title, content, accent]) => (content ? section(++n, latin, title, content, accent) : ''))
    .join('\n');

  const body = hasSections
    ? `
      ${unreadableNotice(input.facts, true)}
      ${renderLimitedNotice(input.facts)}
      ${numbered}
      <div class="tail">${closingBlock()}</div>
    `
    : `
      ${unreadableNotice(input.facts)}
      ${renderLimitedNotice(input.facts)}
      ${section(1, 'PRESENCE', 'الحضور على المنصات', platformsTable(input.facts), 'المنصات')}
      ${section(2, 'TECHNICAL', 'القراءات التقنية',
        technicalTable(input.facts) + trustTable(input.facts)
        + pagesTable(input.facts) + siteChecksTable(input.facts), 'التقنية')}
      ${section(3, 'SPEED', 'سرعة الموقع',
        speedChart(input.facts) + imagesChart(input.facts) + speedTable(input.facts), 'الموقع')}
      ${legacyMarkdown(input.reportMd || 'ما فيه تحليل مكتوب في هذا التقرير.')}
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
     أي بلوك غامق على كل صفحة). فالهامش هنا صفر، والمسافات الآمنة متبنية جوه
     الورقة بجدول: الـ thead بيكرّر مسافة فوق على كل صفحة، والـ tfoot بيكرّر
     الفوتر تحتها. وده كمان اللي بيخلّي الغلاف الغامق يوصل لحرف الورقة. */
  @page { size: A4; margin: 0; }
  * { box-sizing: border-box; }
  html, body { background: ${PAPER}; }
  ${BEIRUTI_FONT_CSS}
  body {
    margin: 0; color: ${INK};
    font-family: Beiruti, "Segoe UI", "Noto Naskh Arabic", "Arial", system-ui, sans-serif;
    font-size: 10.5pt; line-height: 1.75;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  table.page { width: 100%; border-collapse: collapse; }
  table.page > thead td { height: 14mm; padding: 0; }
  table.page > tbody > tr > td { padding: 0 12mm; vertical-align: top; }
  table.page > tfoot td { padding: 6px 12mm 9mm; }

  /* ── الغلاف ─────────────────────────────────────────────────────────
     بلوك غامق بيخرج لحرف الورقة بهوامش سالبة: -14mm فوق بتاكل مسافة الـ
     thead، و-12mm على الجنبين بتاكل حشو الخلية. */
  /* الغلاف صفحة لوحده زي المرجع: الارتفاع بيملا الورقة (297mm ناقص مسافة
     الـ thead والفوتر) وبعده كسر صفحة، فالمحتوى بيبدأ نضيف من صفحة 2. */
  /* ⚠ الغلاف **برّا** جدول الورقة، مش جواه. جوه الجدول المسافة العلوية
     (thead) بتفضل بيضا فوقه مهما حطينا هامش سالب، فكان بيطلع شريط أبيض على
     رأس الغلاف. وبرّا الجدول بياخد الورقة كلها من حرف لحرف، وكمان بيستغنى
     عن الفوتر في صفحة الغلاف — وده الصح أصلاً. */
  .cover {
    /* الورقة كلها غامقة دلوقتي، فالغلاف محتاج حاجة تفرّقه: وهج زيتوني من
       الهوية بيدي عمق من غير ما يغيّر اللون. */
    background: ${DARK} radial-gradient(85% 42% at 50% -6%, ${BRAND_DEEP} 0%, ${DARK} 62%);
    color: #fff;
    height: 297mm; padding: 56mm 26mm 26mm;
    page-break-after: always; break-after: page;
  }
  /* ⚠ اللوجو اتنسي في أول نسخة من الغلاف الجديد — ورقة من غير لوجو مش
     هوية. لو الغلاف اتغيّر تاني، ده أول حاجة تتأكد منها. */
  .cover-logo { text-align: center; margin-bottom: 7mm; }
  .cover-logo img { height: 30px; width: auto; }
  .cover-kicker {
    font-size: 8.5pt; letter-spacing: .22em; color: ${DIM};
    text-align: center; margin-bottom: 22mm;
  }
  .cover-eyebrow {
    display: flex; align-items: center; justify-content: center; gap: 12px;
    font-size: 9pt; color: ${DIM}; margin-bottom: 10px;
  }
  .cover-eyebrow i { display: block; width: 52px; height: 1px; background: ${BRAND}; }
  .cover h1 {
    font-size: 30pt; line-height: 1.3; margin: 0 0 16px; text-align: center; font-weight: 700;
  }
  .cover h1 span { color: ${BRAND}; }
  .cover-lede {
    font-size: 10.5pt; color: #cfcfcf; text-align: center;
    max-width: 118mm; margin: 0 auto 22mm; line-height: 1.9;
  }
  .cover-stats {
    display: flex; border-top: 1px solid #2c2c2c; padding-top: 14px;
  }
  .cover-stat { flex: 1; text-align: center; border-inline-start: 1px solid #2c2c2c; }
  .cover-stat:first-child { border-inline-start: 0; }
  .cover-stat b { display: block; font-size: 19pt; font-weight: 600; line-height: 1.2; }
  .cover-stat b em { font-style: normal; font-size: 11pt; color: ${BRAND}; }
  .cover-stat span {
    display: block; font-size: 7.5pt; letter-spacing: .14em; color: ${DIM}; margin-top: 4px;
  }
  .cover-meta {
    font-size: 8.5pt; color: ${DIM}; text-align: center;
    margin: 16px auto 0; max-width: 140mm; line-height: 2.1;
  }
  .cover-meta span { margin-inline-end: 14px; white-space: nowrap; }

  /* ── رأس القسم: الرقم على الشمال والعنوان على اليمين ───────────────── */
  .sec { display: flex; align-items: flex-start; gap: 16px; margin: 18px 0 10px; }
  .sec-head { flex: 1; }
  .sec h2 {
    font-size: 15pt; font-weight: 700; margin: 0; line-height: 1.4; text-align: start;
  }
  .sec h2 span { color: ${ACCENT}; }
  /* خط لايم رفيع تحت العنوان: الهوية بتبان من غير ما نكتب بلايم على أبيض. */
  .sec-head::after {
    content: ''; display: block; width: 46px; height: 3px;
    background: ${BRAND}; margin-top: 7px;
  }
  /* الرقم في مربع أسود واللايم جواه — أعلى تباين ممكن، وبيدي الورقة لون
     الهوية الحقيقي بدل الزيتوني لوحده. */
  .sec-n { flex: none; width: 54px; text-align: center; }
  .sec-n b {
    display: block; background: ${BRAND}; color: #000;
    font-size: 15pt; font-weight: 700; line-height: 1; padding: 9px 0; border-radius: 4px;
  }
  .sec-n i {
    display: block; font-style: normal; font-size: 6.5pt;
    letter-spacing: .18em; color: ${DIM}; margin-top: 5px;
  }
  .sec-lede { font-size: 9.5pt; color: ${MUTED}; margin: -4px 0 10px; }

  p { margin: 0 0 8px; }
  /* ⚠ كان أبيض من أيام الورقة الغامقة — على الورقة البيضا ده بيخلّي كل
     كلمة **عريضة** بيضا على أبيض، يعني مختفية. أول نسخة من الشكل الجديد
     طلعت كده: «المتجر مبني على منصة ____» والكلمة المهمة مش موجودة. */
  strong, b { color: ${INK}; }
  .callout strong, .callout b, .verdict strong, .verdict b { color: ${BRAND}; }
  /* ونفس الغلطة بالمقلوب: الغلاف غامق، فأي b جواه لازم يرجع أبيض بدل لون
     الحبر الغامق اللي اتحط للصفحات البيضا — وإلا أرقام الغلاف تختفي. */
  .cover strong, .cover b { color: #ffffff; }
  code { background: ${SURFACE}; padding: 1px 5px; border-radius: 3px; font-size: 9.5pt; }
  h3.sub {
    font-size: 11pt; font-weight: 700; margin: 16px 0 8px; padding-inline-start: 10px;
    border-inline-start: 4px solid ${BRAND};
  }
  ul.bullets { margin: 0 0 8px; padding-inline-start: 18px; }
  ul.bullets li { font-size: 9.5pt; margin-bottom: 5px; }

  /* ── بطاقات التقييم /١٠ ───────────────────────────────────────────── */
  .scores { display: flex; gap: 8px; margin: 12px 0 6px; }
  .score {
    flex: 1; border: 1px solid ${LINE}; border-radius: 6px; padding: 12px 10px; text-align: center;
  }
  .score-v { font-size: 18pt; font-weight: 700; line-height: 1.1; }
  .score-v em { font-style: normal; font-size: 8.5pt; color: ${DIM}; font-weight: 400; }
  .score-bar { height: 4px; background: ${LINE}; border-radius: 2px; margin: 8px 0 7px; overflow: hidden; }
  .score-bar i { display: block; height: 100%; background: ${DARK}; }
  .score-l { font-size: 7.5pt; color: ${MUTED}; line-height: 1.5; }
  .score-note { font-size: 8pt; color: ${DIM}; margin: 0 0 12px; }

  /* ── شريط أعداد الملاحظات ─────────────────────────────────────────── */
  .counts { display: flex; gap: 8px; margin: 12px 0; }
  .count {
    flex: 1; background: ${SURFACE}; border-radius: 6px; padding: 12px 8px; text-align: center;
  }
  .count b { display: block; font-size: 19pt; font-weight: 700; line-height: 1.1; color: ${INK}; }
  .count span { display: block; font-size: 7.5pt; color: ${MUTED}; margin-top: 4px; }

  /* ── جدول المحور ──────────────────────────────────────────────────── */
  table.axis thead th { background: ${DARK}; color: #ffffff; padding: 8px 10px; border-bottom: 0; }
  table.axis th.ax-n, table.axis td.ax-n { width: 7%; text-align: center; color: ${DIM}; }
  table.axis th.ax-p, table.axis td.ax-p { width: 14%; text-align: center; }
  table.axis td { font-size: 9pt; }
  table.axis td.ax-fix { color: ${MUTED}; width: 40%; }
  .pr {
    display: inline-block; font-size: 7.5pt; font-weight: 700;
    padding: 2px 8px; border-radius: 10px; white-space: nowrap;
  }

  /* ── خطة العمل بمراحل ─────────────────────────────────────────────── */
  .phase { margin-bottom: 14px; }
  .phase-head { display: flex; align-items: center; gap: 10px; margin-bottom: 6px; }
  .phase-head h3 { font-size: 11pt; font-weight: 700; margin: 0; }
  .phase-head .when {
    font-size: 7.5pt; font-weight: 700; background: ${BRAND}; color: #000;
    padding: 2px 9px; border-radius: 10px; white-space: nowrap;
  }
  .phase ul { margin: 0; padding-inline-start: 18px; }
  .phase li { font-size: 9.5pt; margin-bottom: 4px; }

  /* ── لقطات الموقع ─────────────────────────────────────────────────── */
  /* ⚠ شبكة عمودين مش flex-wrap: بـ flex اللقطة التالتة كانت بتاخد الصف
     كله لوحدها وتطلع بضعف حجم اللي فوقها — شكل غلط في ورقة رايحة لعميل. */
  .shots { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 8px 0 4px; }
  .shot { margin: 0; }
  .shot img {
    width: 100%; height: auto; display: block;
    border: 1px solid ${LINE}; border-radius: 6px;
  }
  .shot figcaption { font-size: 8pt; color: ${MUTED}; margin-top: 5px; text-align: center; }

  /* ── جداول: سطور رفيعة، العمود الأول رمادي صغير ───────────────────── */
  table.grid { width: 100%; border-collapse: collapse; margin: 4px 0; font-size: 9.5pt; }
  table.grid thead th {
    font-size: 8pt; font-weight: 600; color: ${MUTED}; text-align: start;
    padding: 0 10px 8px; border-bottom: 2px solid ${BRAND};
  }
  table.grid td, table.grid tbody th {
    padding: 9px 10px; border-bottom: 1px solid ${LINE}; text-align: start; vertical-align: top;
    /* ⚠ من غير ده، رابط صفحة داخلية طويل (مسار عربي مشفّر %D9%83…) بيفرد
       الجدول أوسع من الورقة ويقصّ آخر عمود. حصل فعلاً في تقرير برو لوت. */
    overflow-wrap: anywhere; word-break: break-word;
  }
  table.grid { table-layout: fixed; }
  table.two tbody th { width: 34%; font-weight: 400; color: ${MUTED}; font-size: 9pt; }
  .t-name { font-weight: 600; }
  .t-link { color: ${MUTED}; font-size: 8.5pt; word-break: break-all; }
  .ok { color: ${GOOD}; font-weight: 600; }
  .bad { color: ${BAD}; font-weight: 600; }
  .after-table { font-size: 9pt; color: ${MUTED}; margin: 8px 0 0; }

  /* ── بلوك اقتباس غامق ─────────────────────────────────────────────── */
  /* ⚠ البلوك ده غامق عن قصد وسط ورقة بيضا: هو اللي بيحمل الجملة اللي عايزين
     العميل يخرج بيها، واللايم بيتقرا نص عليه (وعلى الأبيض مايتقراش). */
  .callout, .verdict {
    background: ${DARK}; color: #ffffff; padding: 20px 22px; margin: 10px 0 14px;
    border-inline-start: 4px solid ${BRAND};
    text-align: center; font-size: 12pt; line-height: 1.85; border-radius: 4px;
  }
  .callout strong, .verdict strong { color: ${BRAND}; }
  .callout b, .verdict b { color: ${BRAND}; }
  .verdict-tag {
    display: block; font-size: 8.5pt; color: ${DIM}; margin-top: 12px; letter-spacing: .1em;
  }

  /* ── كروت: رمادي فاتح بحرف ملوّن (زي كروت SWOT في المرجع) ─────────── */
  .chips { margin: 10px 0 0; }
  .chip {
    display: inline-block; font-size: 8.5pt; border-radius: 3px;
    padding: 3px 10px; margin: 0 0 6px 6px; background: #1a1a1a; color: ${MUTED};
  }
  .chip-ok { color: ${GOOD}; background: ${ACCENT_SOFT}; }
  .chip-bad { color: ${BAD}; }

  .cols { display: flex; gap: 12px; }
  .col { flex: 1; background: ${SURFACE}; border-radius: 4px; padding: 14px 16px; }
  .col-ok { border-inline-end: 3px solid ${GOOD}; }
  .col-bad { border-inline-end: 3px solid ${BAD}; }
  .col-head { font-weight: 700; font-size: 10.5pt; margin-bottom: 8px; }
  .col-head em { font-style: normal; font-size: 7.5pt; letter-spacing: .16em; color: ${DIM}; }
  .col-ok .col-head { color: ${GOOD}; }
  .col-bad .col-head { color: ${BAD}; }
  .col ul { margin: 0; padding-inline-start: 16px; font-size: 9.5pt; }
  .col li { margin-bottom: 6px; }

  /* ── المشاكل: رقم في دايرة، العنوان، الشرح، وسطر الحل تحتها ──────────
     ⚠ كل بلوك ممنوع يتقطع بين صفحتين: مشكلة في آخر ورقة وحلّها في اللي
     بعدها بتتقرا كإننا سيبنا المشكلة من غير حل. */
  .issues { margin: 4px 0 0; }
  .issue { display: flex; gap: 12px; margin-bottom: 14px; }
  .issue-n {
    flex: none; width: 24px; height: 24px; border: 1px solid ${BRAND}; color: ${BRAND};
    border-radius: 50%; font-size: 9.5pt; font-weight: 700;
    display: flex; align-items: center; justify-content: center; margin-top: 2px;
  }
  .issue-body { flex: 1; }
  .issue-body h3 { font-size: 11pt; font-weight: 600; color: #fff; margin: 0 0 3px; line-height: 1.5; }
  .issue-what { font-size: 9.5pt; color: ${MUTED}; margin: 0 0 6px; }
  .issue-fix {
    font-size: 9.5pt; color: ${INK}; background: ${SURFACE};
    border-radius: 4px; padding: 9px 12px; margin: 0;
  }
  .issue-fix span { color: ${BRAND}; font-weight: 700; margin-inline-end: 8px; }

  /* ── جدول الأسعار (نسخة الفريق) ───────────────────────────────────── */
  table.price td.p-sar { color: ${BRAND}; font-weight: 700; white-space: nowrap; font-size: 10.5pt; }
  table.price td.p-min { color: ${MUTED}; white-space: nowrap; }

  /* ── بلوك الختام ──────────────────────────────────────────────────── */
  .cta {
    margin-top: 22px; text-align: center; border: 1px solid ${LINE}; border-radius: 6px;
    /* ⚠ غامق عن قصد: العنوان جواه أبيض، ولما البلوك بقى فاتح مع الورقة
       البيضا اختفى الكلام. وكمان بيقفل الورقة ببلوك هوية بدل جدول. */
    padding: 26px 20px; background: ${DARK} radial-gradient(100% 120% at 50% 0%, ${ACCENT_SOFT} 0%, transparent 65%);
    border-color: ${DARK};
  }
  .cta p { color: #cfcfcf; }
  .cta img { height: 26px; width: auto; margin-bottom: 12px; }
  .cta h3 { font-size: 13pt; color: #fff; font-weight: 600; margin: 0 0 6px; }
  .cta p { font-size: 9.5pt; color: ${MUTED}; max-width: 110mm; margin: 0 auto; }

  ul.qs { margin: 0; padding-inline-start: 18px; font-size: 9.5pt; }
  ul.qs li { margin-bottom: 5px; }
  li::marker { color: ${ACCENT}; }

  /* ⚠ الرقم جاي من الـ HTML في span.num — ممنوع يتزاد counter في ::before،
     وإلا بيطلع مرتين جنب بعض (01 1). حصل فعلاً. */
  ol.recs { margin: 0; padding: 0; list-style: none; }
  ol.recs li {
    display: flex; gap: 12px; align-items: flex-start;
    border-bottom: 1px solid ${LINE}; padding: 10px 0; font-size: 9.5pt;
  }
  ol.recs .num {
    flex: none; width: 22px; font-size: 11pt; font-weight: 600;
    color: ${ACCENT}; line-height: 1.5;
  }
  ol.recs .rec-body { flex: 1; }

  /* ── رسم السرعة ───────────────────────────────────────────────────── */
  .speedchart { margin: 8px 0 10px; page-break-inside: avoid; break-inside: avoid; }
  .sb-head { font-size: 8.5pt; color: ${MUTED}; margin-bottom: 10px; }
  .sb-row { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
  .sb-label { flex: none; width: 36%; font-size: 9pt; }
  .sb-track { position: relative; flex: 1; height: 10px; background: #262626; border-radius: 2px; overflow: hidden; }
  /* ⚠ من غير .sb-fill البارات بتطلع فاضية والرسم بيبقى بلا معنى — حصل فعلاً
     لما الستايل اتكتب من أول وجديد. أي تغيير في الستايل لازم يتبعه رندر وبص. */
  .sb-fill { position: absolute; inset-inline-start: 0; top: 0; bottom: 0; background: ${ACCENT}; }
  .sb-fill.sb-over { background: ${BAD}; }
  .sb-limit {
    position: absolute; inset-inline-start: 50%; top: 0; bottom: 0;
    border-inline-start: 1px dashed #7a7a7a;
  }
  .sb-value { flex: none; width: 29%; font-size: 8.5pt; color: ${MUTED}; }
  .sb-value b { font-size: 10pt; color: #fff; }
  .sb-sub { color: ${DIM}; }
  .sb-scale {
    display: flex; justify-content: space-between; font-size: 7.5pt; color: ${DIM}; margin-top: 4px;
    padding-inline-start: calc(36% + 10px); padding-inline-end: calc(29% + 10px);
  }
  .sb-scale-mid { color: ${MUTED}; }

  .warn {
    background: rgba(240,170,20,.10); border-inline-end: 3px solid #f0aa14;
    padding: 14px 16px; margin: 0 0 12px; font-size: 9.5pt;
  }
  .warn-url { font-size: 8.5pt; color: ${MUTED}; margin-top: 4px; word-break: break-all; }
  .warn-tail { font-size: 9pt; color: #e0c184; margin-top: 6px; }
  .note { font-size: 8.5pt; color: ${DIM}; margin-top: 14px; }
  .internal {
    display: inline-block; font-size: 8pt; color: ${BAD};
    border: 1px solid rgba(255,111,97,.35); border-radius: 3px; padding: 2px 9px; margin-bottom: 8px;
  }

  footer {
    padding-top: 8px; border-top: 2px solid ${BRAND};
    font-size: 8pt; color: ${DIM};
    display: flex; justify-content: space-between; gap: 12px;
  }
  footer b { color: ${BRAND}; letter-spacing: .14em; }

  .tail { page-break-inside: avoid; break-inside: avoid; }
  h2, .sec { page-break-after: avoid; break-after: avoid; }
  .cols, .callout, .verdict, ol.recs li, .chips, .issue, .cta,
  .scores, .counts, .phase, .shot { page-break-inside: avoid; break-inside: avoid; }
  /* ⚠ لازم تتحدد بـ .page: جدول الورقة الخارجي صفه الوحيد شايل المحتوى كله،
     ولو منعنا قطع الصف فيه التقرير هيحاول يتحشر في صفحة واحدة. والجدول
     الداخلي مسموح يتقسم والممنوع قطع الصف — منع قطع الجدول كان بينقل جدول
     القراءات التقنية (١٦ صف) بالكامل للصفحة اللي بعدها ويسيب نص ورقة فاضية. */
  table.grid { page-break-inside: auto; break-inside: auto; }
  table.grid tr { page-break-inside: avoid; break-inside: avoid; }
  table.grid thead { display: table-header-group; }
</style>
</head>
<body>
<div class="cover">
  <div class="cover-logo"><img src="${INTILLAQ_LOGO_DATA_URI}" alt="intillaq"></div>
  <div class="cover-kicker">${esc(String(d.getFullYear()))} · انطلاق</div>
  <div class="cover-eyebrow"><i></i>تقرير فحص الموقع · قراءة آلية مباشرة<i></i></div>
  <h1>تحليل موقع <span>${esc(shortName)}</span></h1>
  <p class="cover-lede">
    قرينا ${esc(readScope)} وطلعنا بتقرير واضح: وش شغّال، وش اللي يحتاج ترتيب،
    وكيف نعالجه — وكل رقم فيه مقروء من الموقع مباشرة.
  </p>
  ${coverStats}
  <p class="cover-meta">
    ${metaBits.map(b => `<span>${b}</span>`).join('')}
    ${input.website ? `<span dir="ltr">${esc(input.website)}</span>` : ''}
    <span>${esc(when)}</span>
  </p>
</div>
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

  // الطباعة بعد ما الصفحة ترسم، وإلا بتطلع فاضية في بعض المتصفحات.
  //
  // ⚠ وكمان بعد ما الفونت واللقطات يجهزوا. لقطات الموقع بتتحمّل من الشبكة،
  // و`print()` مابتستناهاش: لو اتندهت بدري بتطلع الورقة بمربعات فاضية مكان
  // الصور. فبنستنى `document.fonts.ready` وتحميل كل صورة — بسقف ٨ ثواني،
  // لأن ورقة من غير لقطة أحسن من زرار شكله اتعلّق.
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

/**
 * بتسخّن لقطات الموقع قبل ما المستخدم يضغط «حفظ PDF».
 *
 * mShots بترجّع صورة مؤقتة في أول طلب على رابط جديد وبتبدأ تولّد اللقطة،
 * فلو استنينا لحد نافذة الطباعة الورقة بتطلع بصورة رمادية. بنندهها أول ما
 * التقرير يخلص، فبتبقى جاهزة بعد دقيقة. أي فشل بيتبلع: ده تحسين، مش شرط.
 */
export function warmScreenshots(input: ReportPdfInput): void {
  const f = input.facts ?? {};
  const domain = (f.domain ?? {}) as Record<string, unknown>;
  const pages = (Array.isArray(f.pages) ? f.pages : []) as Record<string, unknown>[];
  const urls = [
    String(domain.page ?? domain.host ?? input.website ?? ''),
    ...pages.filter(p => Number(p.status) === 200 && typeof p.url === 'string').slice(0, 2).map(p => String(p.url)),
  ].filter(Boolean);
  for (const u of urls) {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.src = shotUrl(u);
  }
}

/** نفس المستند كـ HTML — بيتستخدم في اختبار الشكل من غير ما نفتح نافذة طباعة. */
export function reportPdfHtml(input: ReportPdfInput): string {
  return documentHtml(input);
}
