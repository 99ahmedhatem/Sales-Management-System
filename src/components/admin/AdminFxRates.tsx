import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../supabaseClient'
import { Button, Card, Input, Select, Table, Td, Tr, EmptyState } from '../ui'

// أسعار الصرف لكل مساحة عمل.
// ⚠ السستم مابيخترعش سعر صرف: صفقة بعملة ملهاش سعر مسجّل بتترفض من create_deal.
//   فالشاشة دي هي اللي بتفتح الصفقات بالعملات التانية، والجدول اللي فوق بيقول
//   بالظبط إيه الناقص وكام عميل مستني.

type FxRate = {
  id: string
  currency: string
  to_base: number
  effective_date: string
  created_at: string
}

type Missing = { currency: string; leads_count: number }

type SyncState = {
  sent_at: string | null
  collected_at: string | null
  last_result: string | null
  rows_written: number | null
}

type CountryCurrency = { country: string; currency: string; name_ar: string | null }

export default function AdminFxRates() {
  const [rates, setRates] = useState<FxRate[]>([])
  const [missing, setMissing] = useState<Missing[]>([])
  const [currencies, setCurrencies] = useState<CountryCurrency[]>([])
  const [sync, setSync] = useState<SyncState | null>(null)
  const [baseCurrency, setBaseCurrency] = useState('SAR')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [currency, setCurrency] = useState('')
  const [toBase, setToBase] = useState('')
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [saved, setSaved] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)

    const profile = await supabase.rpc('get_effective_profile')
    if (profile.data?.base_currency) setBaseCurrency(profile.data.base_currency as string)

    const [r, m, c, s] = await Promise.all([
      supabase.from('fx_rates').select('id, currency, to_base, effective_date, created_at')
        .order('currency').order('effective_date', { ascending: false }),
      supabase.rpc('missing_fx_rates'),
      supabase.from('country_currencies').select('country, currency, name_ar').order('name_ar'),
      // الأدمن الأساسي بس هو اللي بيقرا حالة التحديث التلقائي (RLS)
      supabase.from('fx_sync_state').select('sent_at, collected_at, last_result, rows_written').maybeSingle(),
    ])
    if (!s.error && s.data) setSync(s.data as SyncState)

    if (r.error) setError(r.error.message)
    else setRates((r.data ?? []) as FxRate[])
    if (!r.error && m.error) setError(m.error.message)
    else if (!m.error) setMissing((m.data ?? []) as Missing[])
    if (!c.error) setCurrencies((c.data ?? []) as CountryCurrency[])

    setLoading(false)
  }, [])

  useEffect(() => { void load() }, [load])

  async function save() {
    setSaving(true)
    setSaveError(null)
    setSaved(null)
    const { error: err } = await supabase.rpc('set_fx_rate', {
      p_currency: currency.trim().toUpperCase(),
      p_to_base: Number(toBase),
      p_date: date,
    })
    setSaving(false)
    if (err) { setSaveError(err.message); return }
    setSaved(`${currency.trim().toUpperCase()} اتسجّل`)
    setCurrency('')
    setToBase('')
    await load()
  }

  // عملة واحدة ممكن يكون ليها أكتر من سعر بتواريخ مختلفة؛ الصفقة بتاخد آخر
  // سعر قبل تاريخ بدايتها، فبنعلّم على اللي شغال دلوقتي.
  const latestPerCurrency = new Map<string, string>()
  for (const r of rates) if (!latestPerCurrency.has(r.currency)) latestPerCurrency.set(r.currency, r.id)

  const currencyOptions = Array.from(
    new Map(currencies.filter(c => c.currency !== baseCurrency)
      .map(c => [c.currency, `${c.currency} — ${c.name_ar ?? c.country}`])).entries(),
  ).map(([value, label]) => ({ value, label }))

  const canSave = currency.trim() !== '' && Number(toBase) > 0 && !saving

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white">أسعار الصرف</h1>
        <p className="text-sm text-[#a0a0a0] mt-1">
          عملة مساحتك الأساسية هي <span className="text-[#dfff03]">{baseCurrency}</span>.
          الصفقة بتتسجّل بعملة بلد العميل، والمبلغ بيتحوّل للعملة الأساسية بالسعر المسجّل هنا.
        </p>
      </div>

      {missing.length > 0 && (
        <Card className="border-[#ffb020]/30 bg-[#ffb020]/5">
          <h2 className="text-sm font-semibold text-[#ffb020]">عملات محتاجة سعر</h2>
          <p className="text-xs text-[#a0a0a0] mt-1">
            عندك عملاء بالعملات دي ومفيش سعر مسجّل ليها. أي صفقة مع عميل منهم هتترفض لحد ما تسجّل السعر.
          </p>
          <div className="flex flex-wrap gap-2 mt-3">
            {missing.map(m => (
              <button
                key={m.currency}
                onClick={() => { setCurrency(m.currency); setToBase('') }}
                className="px-3 py-1.5 rounded text-xs bg-[#1e1e1e] border border-[#ffb020]/30 text-white hover:border-[#ffb020] transition-colors cursor-pointer"
              >
                {m.currency}
                <span className="text-[#a0a0a0] mr-2">{m.leads_count.toLocaleString('ar-EG')} عميل</span>
              </button>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <h2 className="text-sm font-semibold text-white mb-3">تسجيل سعر</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label className="block text-xs text-[#a0a0a0] mb-1">العملة</label>
            <Select
              value={currency}
              onChange={setCurrency}
              options={[{ value: '', label: 'اختار العملة' }, ...currencyOptions]}
              className="w-full"
            />
          </div>
          <div>
            <label className="block text-xs text-[#a0a0a0] mb-1">
              كام {baseCurrency} للوحدة الواحدة؟
            </label>
            <Input value={toBase} onChange={setToBase} type="number" placeholder="مثال: 9.75" className="w-full" />
          </div>
          <div>
            <label className="block text-xs text-[#a0a0a0] mb-1">ساري من تاريخ</label>
            <Input value={date} onChange={setDate} type="date" className="w-full" />
          </div>
          <div className="flex items-end">
            <Button onClick={() => void save()} disabled={!canSave} className="w-full">
              {saving ? 'بيتسجّل…' : 'سجّل السعر'}
            </Button>
          </div>
        </div>
        {currency && Number(toBase) > 0 && (
          <p className="text-xs text-[#a0a0a0] mt-3">
            يعني صفقة بـ <span className="text-white">1,000 {currency}</span> هتتسجّل عندك
            بـ <span className="text-[#dfff03]">{(1000 * Number(toBase)).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} {baseCurrency}</span>.
          </p>
        )}
        {saveError && <p className="text-xs text-[#ff6464] mt-3">{saveError}</p>}
        {saved && <p className="text-xs text-[#4ade80] mt-3">{saved}</p>}
      </Card>

      {error && (
        <Card className="border-[#ff4444]/30">
          <p className="text-sm text-[#ff6464]">{error}</p>
        </Card>
      )}

      {loading ? (
        <Card><p className="text-sm text-[#a0a0a0]">بيحمّل…</p></Card>
      ) : rates.length === 0 ? (
        <EmptyState message="مفيش أي سعر صرف مسجّل لحد دلوقتي." />
      ) : (
        <Table headers={['العملة', `السعر بالـ ${baseCurrency}`, 'ساري من', '']}>
          {rates.map(r => (
            <Tr key={r.id}>
              <Td>{r.currency}</Td>
              <Td>{Number(r.to_base).toLocaleString('ar-EG', { maximumFractionDigits: 6 })}</Td>
              <Td>{new Date(r.effective_date).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' })}</Td>
              <Td>
                {latestPerCurrency.get(r.currency) === r.id
                  ? <span className="text-xs text-[#dfff03]">الساري دلوقتي</span>
                  : <span className="text-xs text-[#6a6a6a]">سعر قديم</span>}
              </Td>
            </Tr>
          ))}
        </Table>
      )}

      <p className="text-xs text-[#6a6a6a]">
        السعر القديم عمره ما بيتعدّل ولا بيتمسح — بنضيف سعر جديد بتاريخ جديد، والصفقة
        بتاخد السعر الساري وقت بدايتها. كده الصفقات القديمة بتفضل بأسعارها.
      </p>

      {/* الأسعار بتتحدّث لوحدها كل يوم. نسبة المصدر مطلوبة بشرط استخدام الـ API. */}
      <div className="border-t border-[#1f1f1f] pt-4 space-y-1">
        <p className="text-xs text-[#6a6a6a]">
          الأسعار بتتحدّث أوتوماتيك كل يوم الساعة 7:40 صباحاً بتوقيت القاهرة. أي سعر
          تكتبه بإيدك بيفضل مكانه — التحديث بيضيف سعر جديد بتاريخه، مابيمسحش حاجة.
        </p>
        {sync?.collected_at && (
          <p className="text-xs text-[#6a6a6a]">
            آخر تحديث:{' '}
            {new Date(sync.collected_at).toLocaleString('ar-EG', {
              day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit',
            })}
            {sync.rows_written != null && ` · ${sync.rows_written} سعر اتغيّر`}
            {sync.last_result && !sync.last_result.startsWith('تمام') && (
              <span className="text-[#ffb020]"> · {sync.last_result}</span>
            )}
          </p>
        )}
        <p className="text-xs text-[#4a4a4a]">
          مصدر الأسعار:{' '}
          <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer"
             className="text-[#6a6a6a] hover:text-[#a0a0a0] underline">
            Exchange Rate API
          </a>
        </p>
      </div>
    </div>
  )
}
