// البكسلات الإعلانية على موقع العميل، وفلتر بيها (ميجريشن 113)
//
// الفكرة: متجر مركّب بكسل ميتا وتيك توك وسناب = متجر **بيصرف على الإعلانات
// فعلاً**. ده أقوى مؤشر على إن عنده ميزانية وبيفهم إن التسويق بيجيب فلوس —
// أحسن بكتير من متجر جديد لسه ما جرّبش.
//
// ⚠ «بكسل» مش «حملة شغّالة»، والفرق ده مش تفصيلة لغوية:
// على ١٬٣٢٥ متجر اتقاسوا، بنترست طلع على ١٬٠٣٤ منهم. مستحيل يكونوا كلهم
// بيعلنوا على بنترست — الـ GTM بيحط البكسلات كلها مرة واحدة. فلو الشارة
// قالت «بيعلن على ٦ منصات» المندوب هيقولها للعميل في المكالمة، والعميل
// هيرد «إحنا مابنعلنش على بنترست» — ويروح الكلام كله. عشان كده الشارة
// بتقول «٦ بكسل» والـ tooltip بيشرح، والأسماء نفسها معروضة كدليل.

export const ADS_PIXELS_COLUMNS = 'ads_pixels, ads_networks';

export type AdsPixelsRow = {
  ads_pixels?: number | null;
  ads_networks?: string[] | null;
};

const AR = (n: number) => n.toLocaleString('ar-EG');

/** كل ما البكسلات تكتر، العميل أجدى — فاللون بيقوى معاها. */
function tone(n: number): { color: string; bg: string } {
  if (n >= 5) return { color: '#dfff03', bg: 'rgba(223,255,3,0.14)' };
  if (n >= 3) return { color: '#9ae66e', bg: 'rgba(154,230,110,0.12)' };
  return { color: '#8aa0b4', bg: 'rgba(138,160,180,0.10)' };
}

export function AdsPixelsBadge({ row }: { row: AdsPixelsRow | undefined }) {
  const n = row?.ads_pixels ?? null;
  // ماقِسناش ≠ مفيش. الصامت أصدق من «٠».
  if (n === null || n === undefined) return null;
  if (n === 0) {
    return (
      <span className="text-[10px] text-[#6b6b6b]" title="فحصنا الموقع وما لقينا بكسلات إعلانية">
        مفيش بكسل
      </span>
    );
  }

  const nets = row?.ads_networks ?? [];
  const t = tone(n);
  return (
    <span
      className="inline-flex items-center gap-1 whitespace-nowrap"
      title={
        `بكسلات إعلانية مرصودة على الموقع: ${nets.join(' · ') || '—'}\n\n`
        + 'ده معناه إن المتجر مركّب أدوات إعلانات — غالبًا كلها مرة واحدة من Google Tag Manager — '
        + 'يعني بيصرف على التسويق. مش معناه إن عنده حملة شغّالة على كل منصة فيهم دلوقتي.'
      }
    >
      <span
        className="inline-flex items-center gap-1 rounded px-1.5 py-[1px] text-[10px]"
        style={{ color: t.color, backgroundColor: t.bg }}
      >
        {AR(n)} بكسل
      </span>
      {nets.length > 0 && (
        <span className="text-[10px] text-[#6b6b6b] truncate max-w-[120px]">
          {nets[0]}
          {nets.length > 1 ? ` +${AR(nets.length - 1)}` : ''}
        </span>
      )}
    </span>
  );
}

// ───────────────────────────── الفلتر (في الداتابيز، مش في المتصفح)

export const ADS_PIXELS_FILTER_OPTIONS = [
  { value: '', label: 'أي بكسلات' },
  { value: 'gte5', label: '٥ بكسلات أو أكتر' },
  { value: 'gte3', label: '٣ بكسلات أو أكتر' },
  { value: 'gte1', label: 'عنده بكسل إعلاني' },
  { value: 'none', label: 'مفيش / ماقِسناش' },
];

export function applyAdsPixelsFilter(query: any, value: string) {
  if (value === 'gte5') return query.gte('ads_pixels', 5);
  if (value === 'gte3') return query.gte('ads_pixels', 3);
  if (value === 'gte1') return query.gte('ads_pixels', 1);
  if (value === 'none') return query.is('ads_pixels', null);
  return query;
}
