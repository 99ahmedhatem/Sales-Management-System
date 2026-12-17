import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { Button, Card, Modal, Toggle } from '../ui';
import type { QuoteService, QuoteServiceBlock } from '../../lib/quotePdf';

interface Row extends QuoteService {
  sort: number;
  is_active: boolean;
}

interface Form {
  code: string;
  title_ar: string;
  latin: string;
  tagline_ar: string;
  deliverable_ar: string;
  sort: string;
  is_active: boolean;
  /** النقاط كنص: سطر العنوان الفرعي يبدأ بـ #، والنقطة سطر عادي. */
  body: string;
}

/** blocks (jsonb) → نص يتعدّل بسهولة، والعكس. */
function blocksToText(blocks?: QuoteServiceBlock[] | null): string {
  return (blocks ?? [])
    .map(b => {
      const head = b.h ? '# ' + b.h : '';
      const items = (b.items ?? []).map(i => '- ' + i);
      return [head, ...items].filter(Boolean).join('\n');
    })
    .join('\n\n');
}

function textToBlocks(text: string): QuoteServiceBlock[] {
  const out: QuoteServiceBlock[] = [];
  let current: QuoteServiceBlock | null = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#')) {
      current = { h: line.replace(/^#+\s*/, ''), items: [] };
      out.push(current);
      continue;
    }
    const item = line.replace(/^[-•*]\s*/, '');
    if (!current) { current = { h: '', items: [] }; out.push(current); }
    current.items = [...(current.items ?? []), item];
  }
  return out.filter(b => b.h || (b.items ?? []).length);
}

/** «1 أقسام» بتقرا غلط — العربي بيعدّ بصيغ مختلفة حسب الرقم. */
function plural(n: number, one: string, two: string, few: string, many: string): string {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return n + ' ' + few;
  return n + ' ' + many;
}

function emptyForm(): Form {
  return { code: '', title_ar: '', latin: '', tagline_ar: '', deliverable_ar: '', sort: '100', is_active: true, body: '' };
}

/**
 * شاشة «خدمات عرض السعر» (أدمن بس).
 *
 * الخدمات اللي المندوب بيختار منها في عرض السعر بتتخزن في جدول، مش في الكود،
 * عشان أحمد يزوّد خدمة أو يغيّر نقطة من غير ما يستنى نشرة جديدة. النقاط
 * بتتكتب كنص بسيط: سطر بيبدأ بـ # = عنوان فرعي، وأي سطر تاني = نقطة.
 */
export default function AdminQuoteServices() {
  const { t } = useI18n();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Form | null>(null);
  const [isNew, setIsNew] = useState(false);

  const load = useCallback(async () => {
    setErr('');
    const { data, error } = await supabase.rpc('list_quote_services', { p_all: true });
    if (error) { setErr(error.message); setRows(null); return; }
    setRows((data ?? []) as Row[]);
  }, []);

  useEffect(() => { void load(); }, [load]);

  function openNew() { setForm(emptyForm()); setIsNew(true); }

  function openRow(r: Row) {
    setIsNew(false);
    setForm({
      code: r.code,
      title_ar: r.title_ar,
      latin: r.latin ?? '',
      tagline_ar: r.tagline_ar ?? '',
      deliverable_ar: r.deliverable_ar ?? '',
      sort: String(r.sort ?? 100),
      is_active: r.is_active,
      body: blocksToText(r.blocks),
    });
  }

  async function save() {
    if (!form) return;
    if (!form.code.trim()) { setErr(t('Code is required')); return; }
    if (!form.title_ar.trim()) { setErr(t('Name is required')); return; }
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('upsert_quote_service', {
      p_code: form.code.trim(),
      p_title_ar: form.title_ar.trim(),
      p_latin: form.latin.trim() || null,
      p_tagline_ar: form.tagline_ar.trim() || null,
      p_blocks: textToBlocks(form.body),
      p_deliverable_ar: form.deliverable_ar.trim() || null,
      p_sort: Number(form.sort) || 100,
      p_is_active: form.is_active,
    });
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setForm(null);
    await load();
  }

  async function toggleActive(r: Row) {
    setErr('');
    const { error } = await supabase.rpc('upsert_quote_service', {
      p_code: r.code,
      p_title_ar: r.title_ar,
      p_latin: r.latin ?? null,
      p_tagline_ar: r.tagline_ar ?? null,
      p_blocks: r.blocks ?? [],
      p_deliverable_ar: r.deliverable_ar ?? null,
      p_sort: r.sort,
      p_is_active: !r.is_active,
    });
    if (error) { setErr(error.message); return; }
    await load();
  }

  const field = 'w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white placeholder-[#4a4a4a] focus:outline-none focus:border-[#dfff03]/60 transition-colors';

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">{t('Quote services')}</h2>
          <p className="text-sm text-neutral-400">{t('What a rep can tick in a quote, and the wording that lands in the PDF.')}</p>
        </div>
        <Button onClick={openNew}>{t('New service')}</Button>
      </div>

      {err && <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">{err}</div>}

      {rows === null
        ? <Card><p className="text-sm text-neutral-400">{t('Loading…')}</p></Card>
        : (
          <div className="grid gap-3 md:grid-cols-2">
            {rows.map(r => (
              <Card key={r.code} className={'space-y-2 ' + (r.is_active ? '' : 'opacity-50')}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-bold">{r.title_ar}</h3>
                    {r.latin && <p className="text-xs text-neutral-500">{r.latin}</p>}
                  </div>
                  <Toggle checked={r.is_active} onChange={() => void toggleActive(r)} />
                </div>
                {r.tagline_ar && <p className="text-sm text-neutral-400">{r.tagline_ar}</p>}
                <p className="text-xs text-neutral-500">
                  {plural((r.blocks ?? []).length, 'قسم واحد', 'قسمين', 'أقسام', 'قسم')} ·{' '}
                  {plural(
                    (r.blocks ?? []).reduce((n, b) => n + (b.items ?? []).length, 0),
                    'نقطة واحدة', 'نقطتين', 'نقاط', 'نقطة',
                  )}
                </p>
                <div className="flex justify-end">
                  <Button variant="secondary" size="sm" onClick={() => openRow(r)}>{t('Edit')}</Button>
                </div>
              </Card>
            ))}
          </div>
        )}

      <Modal open={!!form} onClose={() => setForm(null)} title={isNew ? t('New service') : t('Edit service')}>
        {form && (
          <div className="space-y-3">
            <div className="grid gap-3 md:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-sm text-neutral-300">{t('Code')}</span>
                <input className={field} dir="ltr" value={form.code} disabled={!isNew}
                  onChange={e => setForm(f => f && ({ ...f, code: e.target.value }))} placeholder="social" />
              </label>
              <label className="block">
                <span className="mb-1 block text-sm text-neutral-300">{t('Order')}</span>
                <input className={field} type="number" value={form.sort}
                  onChange={e => setForm(f => f && ({ ...f, sort: e.target.value }))} />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-sm text-neutral-300">{t('Service name')}</span>
              <input className={field} value={form.title_ar}
                onChange={e => setForm(f => f && ({ ...f, title_ar: e.target.value }))} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-neutral-300">{t('Latin name (optional)')}</span>
              <input className={field} dir="ltr" value={form.latin} placeholder="Media Buying"
                onChange={e => setForm(f => f && ({ ...f, latin: e.target.value }))} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-neutral-300">{t('One-line description')}</span>
              <input className={field} value={form.tagline_ar}
                onChange={e => setForm(f => f && ({ ...f, tagline_ar: e.target.value }))} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-neutral-300">{t('Deliverable (summary table)')}</span>
              <input className={field} value={form.deliverable_ar}
                onChange={e => setForm(f => f && ({ ...f, deliverable_ar: e.target.value }))} />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm text-neutral-300">{t('Points')}</span>
              <p className="mb-1 text-xs text-neutral-500">{t('A line starting with # is a sub-heading; every other line is a bullet.')}</p>
              <textarea rows={12} className={field + ' font-mono text-xs leading-6'} value={form.body}
                onChange={e => setForm(f => f && ({ ...f, body: e.target.value }))} />
            </label>
            <div className="flex items-center justify-between pt-2">
              <label className="flex items-center gap-2 text-sm">
                <Toggle checked={form.is_active} onChange={v => setForm(f => f && ({ ...f, is_active: v }))} />
                {t('Active')}
              </label>
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setForm(null)}>{t('Cancel')}</Button>
                <Button onClick={() => void save()} disabled={busy}>{t('Save')}</Button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
