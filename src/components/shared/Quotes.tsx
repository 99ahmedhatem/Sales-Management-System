import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabaseClient';
import { useI18n } from '../../i18n/I18nProvider';
import { Button, Card, EmptyState, Input, Select, Table, Td, Tr } from '../ui';
import {
  CURRENCY_OPTIONS, currencyLabel, printQuotePdf,
  type QuoteItem, type QuoteService,
} from '../../lib/quotePdf';

interface QuoteRow {
  id: string;
  quote_code: string | null;
  client_name: string;
  client_phone: string | null;
  client_website: string | null;
  headline: string;
  duration_label: string | null;
  currency: string;
  total_amount: number | null;
  status: string;
  created_at: string;
  owner_name: string | null;
  services: string[] | null;
}

interface Draft {
  id?: string;
  lead_id?: string | null;
  client_name: string;
  client_phone: string;
  client_website: string;
  headline: string;
  intro: string;
  duration_label: string;
  duration_months: string;
  validity_days: string;
  currency: string;
  services: string[];
  items: QuoteItem[];
  notes: string;
  payment_terms: string;
  status: string;
}

interface LeadHit {
  id: string;
  client_code: string | null;
  name: string | null;
  phone: string | null;
  company: string | null;
  website: string | null;
}

// الافتراضيات دي منقولة من عروض انطلاق نفسها، مش مخترعة — المندوب يقدر يغيّرها.
const DEFAULT_TERMS = 'تحويل بنكي قبل بداية العمل';
const DEFAULT_NOTES = [
  'الميزانية الإعلانية المدفوعة للمنصات غير شاملة في قيمة الباقة',
  'اشتراك منصة المتجر والدومين والتطبيقات المدفوعة على العميل',
  'يعتمد العميل خطة المحتوى الشهرية والتصاميم قبل النشر',
].join('\n');

const STATUS_LABELS: Record<string, string> = {
  draft: 'مسودة',
  sent: 'اتبعت للعميل',
  accepted: 'اتقبل',
  rejected: 'اترفض',
};


/** حقل بعنوان — ui.Input ما بياخدش label ولا dir، وهنا محتاجينهم. */
function Fld({ label, value, onChange, placeholder, type = 'text', dir, onEnter }: {
  label?: string; value: string; onChange: (v: string) => void;
  placeholder?: string; type?: string; dir?: 'ltr' | 'rtl'; onEnter?: () => void;
}) {
  return (
    <label className="block">
      {label ? <span className="mb-1 block text-sm text-neutral-300">{label}</span> : null}
      <input
        type={type} value={value} dir={dir} placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => { if (onEnter && e.key === 'Enter') { e.preventDefault(); onEnter(); } }}
        className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white placeholder-[#4a4a4a] focus:outline-none focus:border-[#dfff03]/60 transition-colors"
      />
    </label>
  );
}

/** نفس الحكاية للـ textarea. */
function Area({ label, value, onChange, rows = 3 }: {
  label: string; value: string; onChange: (v: string) => void; rows?: number;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm text-neutral-300">{label}</span>
      <textarea rows={rows} value={value} onChange={e => onChange(e.target.value)}
        className="w-full bg-[#1a1a1a] border border-[#2a2a2a] rounded px-3 py-2 text-sm text-white focus:outline-none focus:border-[#dfff03]/60 transition-colors" />
    </label>
  );
}

function emptyDraft(): Draft {
  return {
    client_name: '', client_phone: '', client_website: '',
    headline: '', intro: '',
    duration_label: '', duration_months: '', validity_days: '15',
    currency: 'SAR', services: [], items: [{ label: '', detail: '', amount: '' }],
    notes: DEFAULT_NOTES, payment_terms: DEFAULT_TERMS, status: 'draft',
  };
}

function money(value: number | null | undefined, currency: string): string {
  if (value == null) return '—';
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' ' + currencyLabel(currency);
}

/**
 * شاشة «عرض السعر» — متاحة لكل الموظفين (القرار ده بتاع أحمد، ديسمبر ٢٠٢٦).
 *
 * المندوب بيختار العميل، يعلّم الخدمات اللي محتاجها، يكتب بنود السعر والمدة،
 * ويطلع PDF بالهوية. وصف كل خدمة جاي من جدول quote_services في الداتابيز،
 * فالأدمن يقدر يعدّله من شاشة «خدمات عرض السعر» من غير ما حد يلمس الكود.
 *
 * ⚠ الإجمالي بيتحسب في الداتابيز جوه save_quote، مش هنا — الرقم اللي بيروح
 * للعميل ما ينفعش يعتمد على حساب في المتصفح.
 */
export default function Quotes() {
  const { t } = useI18n();
  const [rows, setRows] = useState<QuoteRow[] | null>(null);
  const [services, setServices] = useState<QuoteService[]>([]);
  const [search, setSearch] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [leadQuery, setLeadQuery] = useState('');
  const [leadHits, setLeadHits] = useState<LeadHit[] | null>(null);

  const load = useCallback(async () => {
    setErr('');
    const [list, cat] = await Promise.all([
      supabase.rpc('list_quotes', { p_q: search || null, p_limit: 100 }),
      supabase.rpc('list_quote_services'),
    ]);
    if (list.error) { setErr(list.error.message); setRows(null); }
    else setRows((list.data ?? []) as QuoteRow[]);
    if (!cat.error) setServices((cat.data ?? []) as QuoteService[]);
  }, [search]);

  useEffect(() => { void load(); }, [load]);

  async function findLead() {
    if (!leadQuery.trim()) { setLeadHits(null); return; }
    const { data, error } = await supabase.rpc('search_my_leads', { p_q: leadQuery.trim(), p_limit: 8 });
    if (error) { setErr(error.message); return; }
    setLeadHits((data ?? []) as LeadHit[]);
  }

  function pickLead(hit: LeadHit) {
    setEditing(d => d && ({
      ...d,
      lead_id: hit.id,
      client_name: hit.name || hit.company || d.client_name,
      client_phone: hit.phone || d.client_phone,
      client_website: hit.website || d.client_website,
    }));
    setLeadHits(null);
    setLeadQuery('');
  }

  function openNew() { setEditing(emptyDraft()); setLeadHits(null); setLeadQuery(''); }

  async function openExisting(id: string) {
    setErr('');
    const { data, error } = await supabase.rpc('get_quote', { p_id: id });
    if (error) { setErr(error.message); return; }
    const q = data as Record<string, unknown>;
    setEditing({
      id: String(q.id),
      lead_id: (q.lead_id as string) ?? null,
      client_name: String(q.client_name ?? ''),
      client_phone: String(q.client_phone ?? ''),
      client_website: String(q.client_website ?? ''),
      headline: String(q.headline ?? ''),
      intro: String(q.intro ?? ''),
      duration_label: String(q.duration_label ?? ''),
      duration_months: q.duration_months == null ? '' : String(q.duration_months),
      validity_days: String(q.validity_days ?? 15),
      currency: String(q.currency ?? 'SAR'),
      services: (q.services as string[]) ?? [],
      items: ((q.items as QuoteItem[]) ?? []).length ? (q.items as QuoteItem[]) : [{ label: '', detail: '', amount: '' }],
      notes: ((q.notes as string[]) ?? []).join('\n'),
      payment_terms: String(q.payment_terms ?? ''),
      status: String(q.status ?? 'draft'),
    });
  }

  function toggleService(code: string) {
    setEditing(d => {
      if (!d) return d;
      const on = d.services.includes(code);
      return { ...d, services: on ? d.services.filter(c => c !== code) : [...d.services, code] };
    });
  }

  function setItem(index: number, patch: Partial<QuoteItem>) {
    setEditing(d => d && ({ ...d, items: d.items.map((it, i) => (i === index ? { ...it, ...patch } : it)) }));
  }

  function addItem() {
    setEditing(d => d && ({ ...d, items: [...d.items, { label: '', detail: '', amount: '' }] }));
  }

  function removeItem(index: number) {
    setEditing(d => d && ({ ...d, items: d.items.filter((_, i) => i !== index) }));
  }

  function draftToInput(d: Draft) {
    // الترتيب بترتيب الكتالوج نفسه، مش بترتيب ما المندوب علّم — عشان العرض
    // يطلع دايماً بنفس تسلسل الخدمات (الموقع، بعده السيو، بعده السوشيال…).
    const chosen = services.filter(s => d.services.includes(s.code));
    return {
      quoteCode: null,
      clientName: d.client_name,
      clientPhone: d.client_phone || null,
      clientWebsite: d.client_website || null,
      headline: d.headline,
      intro: d.intro || null,
      durationLabel: d.duration_label || null,
      validityDays: Number(d.validity_days) || 15,
      currency: d.currency,
      services: chosen,
      items: d.items.filter(i => String(i.label ?? '').trim()),
      notes: d.notes.split('\n').map(s => s.trim()).filter(Boolean),
      paymentTerms: d.payment_terms || null,
      createdAt: new Date().toISOString(),
    };
  }

  async function save(): Promise<string | null> {
    if (!editing) return null;
    if (!editing.client_name.trim()) { setErr('اكتب اسم العميل'); return null; }
    if (!editing.headline.trim()) { setErr('اكتب عنوان العرض'); return null; }
    setBusy(true); setErr('');
    const payload = {
      id: editing.id ?? null,
      lead_id: editing.lead_id ?? null,
      client_name: editing.client_name.trim(),
      client_phone: editing.client_phone.trim(),
      client_website: editing.client_website.trim(),
      headline: editing.headline.trim(),
      intro: editing.intro.trim(),
      duration_label: editing.duration_label.trim(),
      duration_months: editing.duration_months,
      validity_days: editing.validity_days,
      currency: editing.currency,
      services: editing.services,
      items: editing.items
        .filter(i => String(i.label ?? '').trim())
        .map(i => ({ label: String(i.label).trim(), detail: String(i.detail ?? '').trim(), amount: Number(i.amount) || 0 })),
      notes: editing.notes.split('\n').map(s => s.trim()).filter(Boolean),
      payment_terms: editing.payment_terms.trim(),
      status: editing.status,
    };
    const { data, error } = await supabase.rpc('save_quote', { p_quote: payload });
    setBusy(false);
    if (error) { setErr(error.message); return null; }
    const saved = data as Record<string, unknown>;
    setEditing(d => d && ({ ...d, id: String(saved.id) }));
    await load();
    return String(saved.quote_code ?? '');
  }

  async function saveAndPrint() {
    if (!editing) return;
    const code = await save();
    if (code === null) return;
    const ok = printQuotePdf({ ...draftToInput(editing), quoteCode: code });
    if (!ok) setErr('المتصفح منع نافذة الطباعة — اسمح بالنوافذ المنبثقة وجرّب تاني');
  }

  async function printRow(row: QuoteRow) {
    setErr('');
    const { data, error } = await supabase.rpc('get_quote', { p_id: row.id });
    if (error) { setErr(error.message); return; }
    const q = data as Record<string, unknown>;
    const codes = ((q.services as string[]) ?? []);
    const chosen = services.filter(s => codes.includes(s.code));
    const ok = printQuotePdf({
      quoteCode: String(q.quote_code ?? ''),
      clientName: String(q.client_name ?? ''),
      clientPhone: (q.client_phone as string) ?? null,
      clientWebsite: (q.client_website as string) ?? null,
      headline: String(q.headline ?? ''),
      intro: (q.intro as string) ?? null,
      durationLabel: (q.duration_label as string) ?? null,
      validityDays: Number(q.validity_days ?? 15),
      currency: String(q.currency ?? 'SAR'),
      services: chosen,
      items: (q.items as QuoteItem[]) ?? [],
      notes: (q.notes as string[]) ?? [],
      paymentTerms: (q.payment_terms as string) ?? null,
      createdAt: String(q.created_at ?? new Date().toISOString()),
    });
    if (!ok) setErr('المتصفح منع نافذة الطباعة — اسمح بالنوافذ المنبثقة وجرّب تاني');
  }

  async function setStatus(id: string, status: string) {
    setErr('');
    const { error } = await supabase.rpc('set_quote_status', { p_id: id, p_status: status });
    if (error) { setErr(error.message); return; }
    await load();
  }

  const liveTotal = editing
    ? editing.items.reduce((sum, i) => sum + (Number(i.amount) || 0), 0)
    : 0;

  // ───────────────────────── المحرّر ─────────────────────────
  if (editing) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-bold">{editing.id ? t('Edit quote') : t('New quote')}</h2>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => { setEditing(null); void load(); }}>{t('Back')}</Button>
            <Button variant="secondary" onClick={() => void save()} disabled={busy}>{t('Save')}</Button>
            <Button onClick={() => void saveAndPrint()} disabled={busy}>{t('Save and export PDF')}</Button>
          </div>
        </div>

        {err && <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">{err}</div>}

        <Card className="space-y-3">
          <h3 className="font-bold">{t('Client')}</h3>
          <div className="flex gap-2 items-end flex-wrap">
            <div className="flex-1 min-w-[220px]">
              <Fld label={t('Find a client in the system')} value={leadQuery}
                onChange={setLeadQuery} onEnter={() => void findLead()}
                placeholder={t('Name, phone or client code')} />
            </div>
            <Button variant="secondary" onClick={() => void findLead()}>{t('Search')}</Button>
          </div>
          {leadHits && (
            leadHits.length === 0
              ? <p className="text-sm text-neutral-400">{t('No matching client')}</p>
              : (
                <div className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
                  {leadHits.map(h => (
                    <button key={h.id} type="button" onClick={() => pickLead(h)}
                      className="w-full text-start px-3 py-2 hover:bg-neutral-800/60 text-sm">
                      <span className="font-semibold">{h.name || h.company || '—'}</span>
                      <span className="text-neutral-400"> · {h.phone || '—'} · {h.client_code || ''}</span>
                    </button>
                  ))}
                </div>
              )
          )}
          <div className="grid gap-3 md:grid-cols-3">
            <Fld label={t('Client name')} value={editing.client_name}
              onChange={v => setEditing(d => d && ({ ...d, client_name: v }))} />
            <Fld label={t('Phone')} value={editing.client_phone} dir="ltr"
              onChange={v => setEditing(d => d && ({ ...d, client_phone: v }))} />
            <Fld label={t('Website')} value={editing.client_website} dir="ltr"
              onChange={v => setEditing(d => d && ({ ...d, client_website: v }))} />
          </div>
        </Card>

        <Card className="space-y-3">
          <h3 className="font-bold">{t('The offer')}</h3>
          <Fld label={t('Headline')} value={editing.headline}
            placeholder="باقة متكاملة لمدة 3 أشهر — السوق السعودي"
            onChange={v => setEditing(d => d && ({ ...d, headline: v }))} />
          <Area label={t('Intro paragraph')} value={editing.intro}
            onChange={v => setEditing(d => d && ({ ...d, intro: v }))} />
          <div className="grid gap-3 md:grid-cols-4">
            <Fld label={t('Contract duration')} value={editing.duration_label} placeholder="3 أشهر"
              onChange={v => setEditing(d => d && ({ ...d, duration_label: v }))} />
            <Fld label={t('Months')} type="number" value={editing.duration_months}
              onChange={v => setEditing(d => d && ({ ...d, duration_months: v }))} />
            <Fld label={t('Valid for (days)')} type="number" value={editing.validity_days}
              onChange={v => setEditing(d => d && ({ ...d, validity_days: v }))} />
            <label className="block">
              <span className="mb-1 block text-sm text-neutral-300">{t('Currency')}</span>
              <Select value={editing.currency} className="w-full"
                onChange={v => setEditing(d => d && ({ ...d, currency: v }))}
                options={CURRENCY_OPTIONS} />
            </label>
          </div>
        </Card>

        <Card className="space-y-3">
          <h3 className="font-bold">{t('Services in this quote')}</h3>
          {services.length === 0
            ? <p className="text-sm text-neutral-400">{t('No services yet')}</p>
            : (
              <div className="grid gap-2 md:grid-cols-2">
                {services.map(s => {
                  const on = editing.services.includes(s.code);
                  return (
                    <button key={s.code} type="button" onClick={() => toggleService(s.code)}
                      className={'text-start rounded-lg border px-3 py-2.5 transition ' +
                        (on ? 'border-[#dfff03] bg-[#dfff03]/10' : 'border-neutral-800 hover:border-neutral-600')}>
                      <span className="flex items-center gap-2">
                        <span className={'inline-block h-4 w-4 rounded border ' +
                          (on ? 'bg-[#dfff03] border-[#dfff03]' : 'border-neutral-600')} />
                        <span className="font-semibold text-sm">{s.title_ar}</span>
                        {s.latin && <span className="text-xs text-neutral-500">{s.latin}</span>}
                      </span>
                      {s.tagline_ar && <span className="mt-1 block text-xs text-neutral-400">{s.tagline_ar}</span>}
                    </button>
                  );
                })}
              </div>
            )}
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-bold">{t('Price lines')}</h3>
            <Button variant="secondary" size="sm" onClick={addItem}>{t('Add line')}</Button>
          </div>
          <div className="space-y-2">
            {editing.items.map((it, i) => (
              <div key={i} className="grid gap-2 md:grid-cols-[2fr_1.4fr_1fr_auto] items-end">
                <Fld label={i === 0 ? t('Line') : undefined} value={String(it.label ?? '')}
                  placeholder="تصميم وبرمجة المتجر الإلكتروني"
                  onChange={v => setItem(i, { label: v })} />
                <Fld label={i === 0 ? t('Detail') : undefined} value={String(it.detail ?? '')}
                  placeholder="مرة واحدة / 3 أشهر"
                  onChange={v => setItem(i, { detail: v })} />
                <Fld label={i === 0 ? t('Amount') : undefined} type="number" dir="ltr" value={String(it.amount ?? '')}
                  onChange={v => setItem(i, { amount: v })} />
                <Button variant="secondary" size="sm" onClick={() => removeItem(i)}>{t('Remove')}</Button>
              </div>
            ))}
          </div>
          <p className="text-sm text-neutral-300">
            {t('Total')}: <b className="text-[#dfff03]">{money(liveTotal, editing.currency)}</b>
            <span className="text-neutral-500"> — {t('recomputed in the database on save')}</span>
          </p>
        </Card>

        <Card className="space-y-3">
          <h3 className="font-bold">{t('Terms')}</h3>
          <Fld label={t('Payment terms')} value={editing.payment_terms}
            onChange={v => setEditing(d => d && ({ ...d, payment_terms: v }))} />
          <Area label={t('Notes (one per line)')} rows={5} value={editing.notes}
            onChange={v => setEditing(d => d && ({ ...d, notes: v }))} />
        </Card>

        <div className="flex justify-end gap-2 pb-8">
          <Button variant="secondary" onClick={() => { setEditing(null); void load(); }}>{t('Back')}</Button>
          <Button onClick={() => void saveAndPrint()} disabled={busy}>{t('Save and export PDF')}</Button>
        </div>
      </div>
    );
  }

  // ───────────────────────── القايمة ─────────────────────────
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className="text-xl font-bold">{t('Quotes')}</h2>
        <div className="flex gap-2 items-center">
          <Input value={search} onChange={setSearch}
            placeholder={t('Search by client, code or headline')} />
          <Button onClick={openNew}>{t('New quote')}</Button>
        </div>
      </div>

      {err && <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300">{err}</div>}

      {rows === null
        ? <Card><p className="text-sm text-neutral-400">{t('Loading…')}</p></Card>
        : rows.length === 0
          ? <EmptyState message={t('No quotes yet')} actionLabel={t('New quote')} onAction={openNew} />
          : (
            <Table headers={[t('Code'), t('Client'), t('Headline'), t('Duration'), t('Value'), t('Status'), t('By'), '']}>
              {rows.map(r => (
                <Tr key={r.id}>
                  <Td className="font-mono text-xs">{r.quote_code}</Td>
                  <Td>
                    <span className="font-semibold">{r.client_name}</span>
                    {r.client_phone && <span className="block text-xs text-neutral-500" dir="ltr">{r.client_phone}</span>}
                  </Td>
                  <Td className="max-w-[22rem] truncate">{r.headline}</Td>
                  <Td>{r.duration_label || '—'}</Td>
                  <Td className="text-[#dfff03] font-semibold">{money(r.total_amount, r.currency)}</Td>
                  <Td>
                    <select value={r.status} onChange={e => void setStatus(r.id, e.target.value)}
                      className="rounded border border-neutral-700 bg-neutral-900 px-2 py-1 text-xs">
                      {Object.entries(STATUS_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </Td>
                  <Td className="text-xs text-neutral-400">{r.owner_name || '—'}</Td>
                  <Td>
                    <div className="flex gap-1.5 justify-end">
                      <Button variant="secondary" size="sm" onClick={() => void openExisting(r.id)}>{t('Open')}</Button>
                      <Button variant="secondary" size="sm" onClick={() => void printRow(r)}>PDF</Button>
                    </div>
                  </Td>
                </Tr>
              ))}
            </Table>
          )}
    </div>
  );
}
