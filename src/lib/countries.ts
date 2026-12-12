// الدول اللي السستم بيعرفها — **قايمة واحدة** بتخدم الفلاتر والاستيراد.
//
// قبل كده كانت معرّفة في أربع أماكن مستقلة (TelesalesDashboard · AdminActivity ·
// DistributeLeadsModal · smartImport) وكلها خمس دول بس: السعودية · عُمان · العراق ·
// الإمارات · مصر. أول شيتين سوشيال (١٬٦٦٠ عميل) كان مكتوب فيهم كلهم «السعودية»،
// والقراءة الفعلية لحساباتهم طلّعت الجزاير والمغرب وقطر والعراق ولبنان والبحرين —
// دول **مش موجودة في أي فلتر**، فالعميل بيوصل للسستم ومحدش يقدر يوصل له.
//
// ⚠ القيم لازم تطابق `public.social_country` في ميجريشن 106 بالحرف: هي اللي
// بتكتب `leads.region_detected`، والفلتر بيقارن نص بنص. أي دولة تتزود هناك
// تتزود هنا، والعكس.

export type Country = {
  /** القيمة المخزّنة في leads.region — متطابقة مع social_country في 106 */
  value: string;
  /** الاسم المعروض: إنجليزي وجنبه عربي، زي باقي الشاشات */
  label: string;
  /** أسماء بديلة للاستيراد (كلها lowercase) */
  aliases: string[];
};

export const COUNTRIES: Country[] = [
  { value: 'Saudi Arabia', label: 'Saudi Arabia (السعودية)',
    aliases: ['saudi arabia', 'saudi', 'ksa', 'sa', 'السعودية', 'السعوديه', 'المملكة العربية السعودية'] },
  { value: 'UAE', label: 'UAE (الإمارات)',
    aliases: ['uae', 'ae', 'united arab emirates', 'emirates', 'الامارات', 'الإمارات',
              'dubai', 'abu dhabi', 'sharjah', 'ajman', 'fujairah', 'rak', 'ras al khaimah',
              'دبي', 'ابوظبي', 'أبوظبي', 'الشارقة'] },
  { value: 'Kuwait', label: 'Kuwait (الكويت)', aliases: ['kuwait', 'kw', 'q8', 'الكويت'] },
  { value: 'Qatar', label: 'Qatar (قطر)', aliases: ['qatar', 'qa', 'قطر', 'الدوحة'] },
  { value: 'Bahrain', label: 'Bahrain (البحرين)', aliases: ['bahrain', 'bh', 'البحرين', 'المنامة'] },
  { value: 'Oman', label: 'Oman (عُمان)', aliases: ['oman', 'om', 'omn', 'عمان', 'سلطنة عمان', 'مسقط'] },
  { value: 'Egypt', label: 'Egypt (مصر)', aliases: ['egypt', 'eg', 'مصر', 'القاهرة'] },
  { value: 'Iraq', label: 'Iraq (العراق)', aliases: ['iraq', 'iq', 'irq', 'العراق', 'بغداد'] },
  { value: 'Jordan', label: 'Jordan (الأردن)', aliases: ['jordan', 'jo', 'الاردن', 'الأردن', 'عمان الاردن'] },
  { value: 'Lebanon', label: 'Lebanon (لبنان)', aliases: ['lebanon', 'lb', 'liban', 'لبنان', 'بيروت'] },
  { value: 'Syria', label: 'Syria (سوريا)', aliases: ['syria', 'sy', 'سوريا', 'سورية', 'دمشق'] },
  { value: 'Palestine', label: 'Palestine (فلسطين)', aliases: ['palestine', 'ps', 'فلسطين', 'غزة'] },
  { value: 'Yemen', label: 'Yemen (اليمن)', aliases: ['yemen', 'ye', 'اليمن', 'صنعاء'] },
  { value: 'Sudan', label: 'Sudan (السودان)', aliases: ['sudan', 'sd', 'السودان', 'الخرطوم'] },
  { value: 'Libya', label: 'Libya (ليبيا)', aliases: ['libya', 'ly', 'ليبيا', 'بنغازي'] },
  { value: 'Tunisia', label: 'Tunisia (تونس)', aliases: ['tunisia', 'tn', 'tunisie', 'تونس'] },
  { value: 'Algeria', label: 'Algeria (الجزائر)', aliases: ['algeria', 'dz', 'algerie', 'الجزائر'] },
  { value: 'Morocco', label: 'Morocco (المغرب)', aliases: ['morocco', 'ma', 'maroc', 'المغرب'] },
];

/** خيارات الفلتر: «كل الدول» + الدول كلها */
export const COUNTRY_FILTER_OPTIONS = [
  { value: '', label: 'كل الدول' },
  ...COUNTRIES.map((c) => ({ value: c.value, label: c.label })),
];

/** نفس القايمة بعناوين إنجليزية (شاشات الأدمن الإنجليزية) */
export const COUNTRY_FILTER_OPTIONS_EN = [
  { value: '', label: 'All Countries' },
  ...COUNTRIES.map((c) => ({ value: c.value, label: c.value })),
];

/** "ksa" · "KSA" · "السعودية" → "Saudi Arabia". القيمة المجهولة تتسجّل زي ما هي. */
export function normalizeCountry(value: string): string {
  const key = value.trim().toLowerCase();
  if (!key) return '';
  for (const c of COUNTRIES) if (c.aliases.includes(key)) return c.value;
  return value.trim();
}
