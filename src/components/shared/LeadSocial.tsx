/**
 * حسابات السوشيال ميديا للعميل (102).
 *
 * العميل اللي ملوش موقع إلكتروني كان بيدخل السستم من غير أي حاجة يفتحها السيلز.
 * دي الخانة اللي بتحل ده: الحساب بيتخزن مطبّع في `leads.social` (jsonb) والسيلز
 * بيفتحه بضغطة.
 *
 * ⚠ التطبيع كله في الداتابيز (`social_url`) مش هنا — عشان الاستيراد من الشيت
 * والتعديل من الشاشة يطلّعوا **نفس** الرابط بالظبط. الواجهة بتبعت اللي المستخدم
 * كتبه زي ما هو، والسيرفر بيرجّع المحفوظ.
 */
import { useEffect, useState } from 'react';
import { Button, Input, Modal } from '../ui';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';

/** المنصات المعروضة. القيد في الداتابيز بيسمح بتمانية، فالزيادة هنا تعديل واجهة بس. */
export const SOCIAL_PLATFORMS = [
  { key: 'instagram', label: 'إنستقرام', color: '#e1306c', hint: '@الحساب أو الرابط' },
  { key: 'snapchat', label: 'سناب شات', color: '#f7d417', hint: '@الحساب أو الرابط' },
  { key: 'tiktok', label: 'تيك توك', color: '#25f4ee', hint: '@الحساب أو الرابط' },
  { key: 'twitter', label: 'إكس (تويتر)', color: '#9bb0c9', hint: '@الحساب أو الرابط' },
] as const;

export type SocialKey = (typeof SOCIAL_PLATFORMS)[number]['key'];
export type SocialMap = Partial<Record<SocialKey, string>>;

/**
 * ترتيب المنصات لاختيار الحساب الأساسي — **نفس ترتيب `social_primary` في الداتابيز** (104).
 * لو اتغيّر هنا لازم يتغيّر هناك، وإلا الشاشة هتمنع تكرار السيرفر مابيمنعوش والعكس.
 */
export const SOCIAL_PRIORITY = ['instagram', 'tiktok', 'snapchat', 'twitter'] as const;

/** الأعمدة اللي أي select على leads لازم ياخدها عشان الخانة والفلتر يشتغلوا. */
export const SOCIAL_COLUMNS = 'social, social_count';

/** أيقونة بحرف المنصة — مفيش مكتبة أيقونات في المشروع، والحرف بيتعرّف فورًا. */
const GLYPH: Record<SocialKey, string> = {
  instagram: 'in',
  snapchat: 'sc',
  tiktok: 'tt',
  twitter: '𝕏',
};

/** بياخد صف من الداتابيز أو عميل محوّل — المهم إن فيه مفتاح `social`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function socialMapOf(row: any): SocialMap {
  const s = row?.social;
  if (!s || typeof s !== 'object' || Array.isArray(s)) return {};
  const out: SocialMap = {};
  for (const { key } of SOCIAL_PLATFORMS) {
    const v = (s as Record<string, unknown>)[key];
    if (typeof v === 'string' && v) out[key] = v;
  }
  return out;
}

/**
 * خانة الصف: أيقونات الحسابات الموجودة بس، كل واحدة بلون منصتها وبتفتح في تاب جديد.
 * ⚠ ممنوع تعرض المنصة الغائبة كـ«مفيش» — الدرس من تقارير العملاء: اللي مش
 * موجود في بياناتنا مش معناه إنه مش موجود عند العميل.
 */
export function SocialCell({
  social,
  onEdit,
}: {
  social: SocialMap;
  onEdit?: () => void;
}) {
  const { t } = useI18n();
  const present = SOCIAL_PLATFORMS.filter(p => social[p.key]);

  return (
    <span className="inline-flex items-center gap-1">
      {present.length === 0 && <span className="text-xs text-[#6b6b6b]">—</span>}
      {present.map(p => (
        <a
          key={p.key}
          href={social[p.key]}
          target="_blank"
          rel="noopener noreferrer"
          dir="ltr"
          onClick={e => e.stopPropagation()}
          title={`${p.label} · ${social[p.key]}`}
          style={{ color: p.color, borderColor: `${p.color}55` }}
          className="inline-flex h-6 min-w-6 items-center justify-center rounded border px-1 text-[11px] leading-none transition-colors hover:bg-white/5"
        >
          {GLYPH[p.key]}
        </a>
      ))}
      {onEdit && (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onEdit();
          }}
          title={t('Edit social accounts')}
          className="inline-flex h-6 w-6 items-center justify-center rounded border border-[#2a2a2a] text-[11px] text-[#8a8a8a] transition-colors hover:border-[#dfff03]/40 hover:text-[#dfff03]"
        >
          ✎
        </button>
      )}
    </span>
  );
}

/**
 * تعديل الحسابات. بيبعت اللي المستخدم كتبه (معرف أو رابط) و`set_lead_social`
 * بيطبّعه ويرجّع المحفوظ — فاللي يظهر بعد الحفظ هو اللي اتخزن فعلاً، مش اللي اتكتب.
 */
export function SocialEditModal({
  open,
  onClose,
  leadId,
  social,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  leadId: string;
  social: SocialMap;
  onSaved: (saved: SocialMap) => void;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [dropped, setDropped] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setDraft(Object.fromEntries(SOCIAL_PLATFORMS.map(p => [p.key, social[p.key] ?? ''])));
    setError('');
    setDropped([]);
  }, [open, leadId]);

  async function save() {
    setSaving(true);
    setError('');
    setDropped([]);
    const payload: Record<string, string> = {};
    for (const p of SOCIAL_PLATFORMS) {
      const v = (draft[p.key] ?? '').trim();
      if (v) payload[p.key] = v;
    }
    const { data, error: rpcError } = await supabase.rpc('set_lead_social', {
      p_lead_id: leadId,
      p_social: payload,
    });
    setSaving(false);
    if (rpcError) {
      setError(rpcError.message);
      return;
    }
    const saved = socialMapOf({ social: data });
    // اللي المستخدم كتبه والسيرفر رفضه: لازم يشوفه، مايختفيش في صمت
    const lost = SOCIAL_PLATFORMS.filter(p => payload[p.key] && !saved[p.key]).map(p => p.label);
    if (lost.length) {
      setDropped(lost);
      setDraft(Object.fromEntries(SOCIAL_PLATFORMS.map(p => [p.key, saved[p.key] ?? ''])));
      onSaved(saved);
      return;
    }
    onSaved(saved);
    onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title={t('Social accounts')}>
      <div className="space-y-3">
        <p className="text-xs text-[#8a8a8a]">
          {t('Paste the link or just the handle — the system stores one standard link.')}
        </p>
        {SOCIAL_PLATFORMS.map(p => (
          <div key={p.key} className="space-y-1">
            <label className="flex items-center gap-2 text-xs" style={{ color: p.color }}>
              <span
                style={{ borderColor: `${p.color}55` }}
                className="inline-flex h-5 min-w-5 items-center justify-center rounded border px-1 text-[10px] leading-none"
              >
                {GLYPH[p.key]}
              </span>
              {p.label}
            </label>
            {/* المعرفات والروابط لاتينية، فالخانة LTR جوة صفحة عربية */}
            <Input
              value={draft[p.key] ?? ''}
              onChange={v => setDraft(d => ({ ...d, [p.key]: v }))}
              placeholder={p.hint}
              className="w-full [direction:ltr] text-left"
            />
          </div>
        ))}
        {dropped.length > 0 && (
          <p className="rounded border border-[#f0b429]/40 bg-[#f0b429]/10 px-3 py-2 text-xs text-[#f0b429]">
            {t('These were not saved because they are not a valid account:')} {dropped.join(' · ')}
          </p>
        )}
        {error && <p className="text-xs text-[#ff6b6b]">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            {t('Cancel')}
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// ───────────────────────────────────────────────────────── الفلتر
/**
 * ⚠ الفلتر بيشتغل في الداتابيز، مش على صفحة الـ 100 صف اللي في المتصفح
 * (قاعدة الفلترة في AGENTS.md). `social_count` عمود محسوب وعليه فهرس،
 * ووجود منصة معيّنة بيتفحص بـ `social->>key is not null`.
 */
export const SOCIAL_FILTER_OPTIONS = [
  // ⚠ ممنوع يبقى «كل العملاء»: في نفس الصف فلترين تانيين بنفس الاسم،
  // وتلات قوايم متشابهة معناها محدش عارف أنهي واحدة فيهم دي.
  { value: '', label: 'كل السوشيال' },
  { value: 'any', label: 'عنده سوشيال' },
  { value: 'none', label: 'مفيش سوشيال' },
  { value: 'any_no_site', label: 'سوشيال بس من غير موقع' },
  ...SOCIAL_PLATFORMS.map(p => ({ value: `p:${p.key}`, label: `عنده ${p.label}` })),
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function applySocialFilter(query: any, value: string) {
  let q = query;
  if (!value) return q;
  if (value === 'any') return q.gt('social_count', 0);
  if (value === 'none') return q.eq('social_count', 0);
  if (value === 'any_no_site') {
    // العميل اللي جه من شيت سوشيال: عنده حسابات وملوش موقع (null أو نص فاضي)
    return q.gt('social_count', 0).or('website.is.null,website.eq.');
  }
  if (value.startsWith('p:')) {
    const key = value.slice(2);
    if (SOCIAL_PLATFORMS.some(p => p.key === key)) q = q.not(`social->>${key}`, 'is', null);
  }
  return q;
}
