// عمر الدومين جنب الدومين، وفلتر بيه (ميجريشن 108)
//
// الفكرة: دومين عمره شهرين يعني صاحبه لسه بيبني، ودي أفضل لحظة للكلام.
//
// ⚠ المصدر مكتوب مع الرقم عن قصد:
//   whois / rdap     → تاريخ تسجيل حقيقي
//   ssl_first_cert   → **تقديري** من أول شهادة SSL، لأن السعودية (SaudiNIC)
//                      مابتنشرش RDAP ولا بتقبل WHOIS من بره المملكة.
//                      الدقة متقاسة: ٤ من ٥ دومينات مطابقين لليوم بالظبط،
//                      والخامس شهادته أقدم من تسجيله (دومين اتسجّل من جديد).
// رقم تقديري مكتوب عليه إنه مضبوط هو كذب على المندوب؛ مكتوب عليه «تقديري»
// فهو معلومة. فالشارة بتاخد لون تاني وعليها نقطة، والـ title بيشرح.
//
// والمتاجر على سلة وزد (`platform_store`) ملهاش دومين خاص — بتبان «متجر منصة»
// وعمرها عمر المنصة مش العميل، فمابنعرضش ليها رقم خالص.

export const DOMAIN_AGE_COLUMNS =
  'domain_registered_at, domain_age_source, domain_note';

export type DomainAgeRow = {
  domain_registered_at?: string | null;
  domain_age_source?: string | null;
  domain_note?: string | null;
};

const MS_YEAR = 365.25 * 24 * 3600 * 1000;

/** نص قصير للعمر: «٣ شهور» · «سنة و٢ شهور» · «٤ سنين» */
function ageLabel(registered: string): string {
  const months = Math.max(
    0,
    Math.round((Date.now() - new Date(registered).getTime()) / (MS_YEAR / 12)),
  );
  if (months < 1) return 'أقل من شهر';
  if (months < 12) return `${months} شهر`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  const ys = y === 1 ? 'سنة' : y === 2 ? 'سنتين' : `${y} سنين`;
  return m ? `${ys} و${m} شهر` : ys;
}

/** أحدث = أهم، فالألوان بتتدرّج من الأخضر (جديد) للرمادي (قديم) */
function tone(registered: string): { color: string; bg: string } {
  const years = (Date.now() - new Date(registered).getTime()) / MS_YEAR;
  if (years < 0.5) return { color: '#dfff03', bg: 'rgba(223,255,3,0.14)' };
  if (years < 1) return { color: '#9ae66e', bg: 'rgba(154,230,110,0.12)' };
  if (years < 3) return { color: '#8aa0b4', bg: 'rgba(138,160,180,0.10)' };
  return { color: '#6b6b6b', bg: 'rgba(107,107,107,0.10)' };
}

export function DomainAgeBadge({ row }: { row: DomainAgeRow | undefined }) {
  if (!row) return null;
  const note = row.domain_note ?? null;

  if (note === 'platform_store') {
    return (
      <span className="text-[10px] text-[#6b6b6b]" title="متجر على سلة أو زد — ملوش دومين خاص، فعمر الدومين مش معلومة عنه">
        متجر منصة
      </span>
    );
  }
  if (!row.domain_registered_at) {
    // ⚠ التلات حالات دي حكم **علينا** مش على العميل، فبتتكتب «مش متاح»:
    //   no_source = مفيش جهة بتنشر تاريخ تسجيل الامتداد ده
    //   no_cert   = مفيش شهادة SSL نقدّر منها (الدومين السعودي والعماني)
    // أما not_found فهي معلومة عن العميل فعلاً: الدومين نفسه مش مسجّل.
    if (note === 'no_source' || note === 'no_cert') {
      return (
        <span
          className="text-[10px] text-[#6b6b6b]"
          title={note === 'no_cert'
            ? 'مفيش شهادة SSL للدومين ده في سجلات الشهادات، فمفيش طريقة نقدّر بيها عمره'
            : 'مفيش جهة بتنشر تاريخ تسجيل الدومين ده'}
        >
          مش متاح
        </span>
      );
    }
    if (note === 'not_found') {
      return (
        <span className="text-[10px] text-[#ff7a7a]" title="الدومين نفسه مش مسجّل في سجل النطاقات — الموقع ساقط">
          دومين ساقط
        </span>
      );
    }
    return null; // لسه ماتقراش — ساكت أحسن من «مش معروف»
  }

  const estimated = row.domain_age_source === 'ssl_first_cert';
  const t = tone(row.domain_registered_at);
  // التاريخ مكتوب جنب العمر، مش في الـ tooltip بس: «٥ شهور» وحدها سؤال،
  // و«٥ شهور · 2026-07-15» جواب. والنقطة بتفرّق التقديري عن المضبوط.
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap"
      title={
        estimated
          ? 'تقديري: أول شهادة SSL للدومين — السعودية مابتنشرش تاريخ تسجيل الدومين، فده تاريخ أول مرة الموقع شغّل HTTPS'
          : 'تاريخ تسجيل الدومين من سجل النطاقات'
      }
    >
      <span
        className="inline-flex items-center gap-1 rounded px-1.5 py-[1px] text-[10px]"
        style={{ color: t.color, backgroundColor: t.bg }}
      >
        {ageLabel(row.domain_registered_at)}
        {estimated && <span aria-hidden>•</span>}
      </span>
      <span className="text-[10px] text-[#6b6b6b] tabular-nums" dir="ltr">
        {row.domain_registered_at}
      </span>
    </span>
  );
}

// ───────────────────────────── الفلتر (في الداتابيز، مش في المتصفح)

export const DOMAIN_AGE_FILTER_OPTIONS = [
  { value: '', label: 'أي عمر دومين' },
  { value: 'lt3m', label: 'أقل من ٣ شهور' },
  { value: 'lt6m', label: 'أقل من ٦ شهور' },
  { value: 'lt1y', label: 'أقل من سنة' },
  { value: '1to3y', label: 'من سنة لـ٣ سنين' },
  { value: 'gt3y', label: 'أكتر من ٣ سنين' },
  { value: 'none', label: 'مفيش تاريخ' },
];

function daysAgo(days: number): string {
  return new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
}

export function applyDomainAgeFilter(query: any, value: string) {
  if (value === 'lt3m') return query.gte('domain_registered_at', daysAgo(91));
  if (value === 'lt6m') return query.gte('domain_registered_at', daysAgo(183));
  if (value === 'lt1y') return query.gte('domain_registered_at', daysAgo(365));
  if (value === '1to3y')
    return query.lt('domain_registered_at', daysAgo(365)).gte('domain_registered_at', daysAgo(1096));
  if (value === 'gt3y') return query.lt('domain_registered_at', daysAgo(1096));
  if (value === 'none') return query.is('domain_registered_at', null);
  return query;
}
