// analyze-lead (073): تقرير تفصيلي عن العميل — يسحب الموقع، يستخرج الحقائق، ثم يحللها بـ Claude.
// ⚠ منشورة بـ verify_jwt: false عن قصد، زي check-websites: لو البوابة هي اللي بتتحقق من التوكن،
// بترفض الـ preflight (OPTIONS) اللي المتصفح بيبعتُه من غير Authorization، والنتيجة
// "Failed to send a request to the Edge Function" من غير ما الكود يشتغل أصلاً.
// التحقق بقى جوه الفنكشن (callerId + صاحب التقرير) — مفيش أي تنازل عن الأمان.
// الفلو: request_lead_report(p_lead) → invoke('analyze-lead', { report_id }) → get_lead_report(p_lead)
// محتاجة ANTHROPIC_API_KEY في أسرار Supabase (و CLAUDE_MODEL اختياري).
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? ''
const MODEL = Deno.env.get('CLAUDE_MODEL') ?? 'claude-sonnet-4-5'

const MAX_BYTES = 500_000

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

/** مين بيستدعي الفنكشن؟ بنسأل Auth بالتوكن بتاعه. null = توكن مش صالح. */
async function callerId(req: Request): Promise<string | null> {
  const auth = req.headers.get('Authorization') ?? ''
  if (!auth.toLowerCase().startsWith('bearer ')) return null
  try {
    const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SERVICE_KEY, Authorization: auth } })
    if (!r.ok) return null
    const u = await r.json()
    return typeof u?.id === 'string' ? u.id : null
  } catch { return null }
}

async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json', Prefer: 'return=representation',
      ...(init.headers ?? {}),
    },
  })
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
  return r.json()
}

async function fetchPage(url: string, ms = 9000): Promise<string | null> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  try {
    const r = await fetch(url, {
      signal: ctl.signal, redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SiteAnalysisBot/1.0)', Accept: 'text/html' },
    })
    if (!r.ok || !r.body) { try { await r.body?.cancel() } catch { /* ignore */ } return null }
    if (!(r.headers.get('content-type') ?? '').includes('html')) { try { await r.body.cancel() } catch { /* ignore */ } return null }
    const reader = r.body.getReader(); const dec = new TextDecoder('utf-8', { fatal: false })
    let text = '', total = 0
    while (total < MAX_BYTES) {
      const { done, value } = await reader.read(); if (done) break
      total += value.byteLength; text += dec.decode(value, { stream: true })
    }
    try { await reader.cancel() } catch { /* ignore */ }
    return text
  } catch { return null } finally { clearTimeout(t) }
}

function detectPlatform(html: string, host: string): string {
  const h = html.toLowerCase()
  if (host.includes('salla') || h.includes('salla.sa') || h.includes('cdn.salla')) return 'Salla'
  if (host.includes('zid.store') || h.includes('zid.store')) return 'Zid'
  if (h.includes('cdn.shopify') || h.includes('shopify.com')) return 'Shopify'
  if (h.includes('woocommerce')) return 'WooCommerce'
  if (h.includes('wp-content') || h.includes('wp-includes')) return 'WordPress'
  if (h.includes('wix.com') || h.includes('_wix')) return 'Wix'
  if (h.includes('squarespace')) return 'Squarespace'
  if (h.includes('__next_data__') || h.includes('/_next/')) return 'Next.js (custom)'
  return 'غير معروف'
}

function socialLinks(html: string): Record<string, string> {
  const out: Record<string, string> = {}
  const pats: [string, RegExp][] = [
    ['instagram', /https?:\/\/(?:www\.)?instagram\.com\/[A-Za-z0-9._-]{2,40}/i],
    ['tiktok', /https?:\/\/(?:www\.)?tiktok\.com\/@[A-Za-z0-9._-]{2,40}/i],
    ['twitter', /https?:\/\/(?:www\.)?(?:twitter|x)\.com\/[A-Za-z0-9_]{2,30}/i],
    ['snapchat', /https?:\/\/(?:www\.)?snapchat\.com\/add\/[A-Za-z0-9._-]{2,40}/i],
    ['facebook', /https?:\/\/(?:www\.)?facebook\.com\/[A-Za-z0-9._-]{2,60}/i],
    ['linkedin', /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:company|in)\/[A-Za-z0-9._-]{2,60}/i],
    ['youtube', /https?:\/\/(?:www\.)?youtube\.com\/(?:@|channel\/|c\/)[A-Za-z0-9._-]{2,60}/i],
    ['whatsapp', /https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/[^"'\s<>]{3,40}/i],
  ]
  for (const [k, re] of pats) { const m = html.match(re); if (m) out[k] = m[0] }
  return out
}

function marketingTags(html: string): string[] {
  const h = html.toLowerCase(); const tags: string[] = []
  if (h.includes('googletagmanager.com')) tags.push('Google Tag Manager')
  if (h.includes('google-analytics.com') || h.includes('gtag/js')) tags.push('Google Analytics')
  if (h.includes('connect.facebook.net') || h.includes('fbq(')) tags.push('Meta Pixel (إعلانات فيسبوك/انستغرام)')
  if (h.includes('snap.licdn.com')) tags.push('LinkedIn Insight')
  if (h.includes('sc-static.net') || h.includes('snaptr(')) tags.push('Snap Pixel')
  if (h.includes('analytics.tiktok.com') || h.includes('ttq.')) tags.push('TikTok Pixel')
  if (h.includes('googleadservices') || h.includes('google_conversion')) tags.push('Google Ads')
  if (h.includes('hotjar')) tags.push('Hotjar')
  if (h.includes('tawk.to') || h.includes('intercom')) tags.push('شات دعم')
  return tags
}

function meta(html: string) {
  const pick = (re: RegExp) => html.match(re)?.[1]?.trim().slice(0, 300)
  return {
    title: pick(/<title[^>]*>([\s\S]{1,300}?)<\/title>/i),
    description: pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{1,300})/i),
    lang: pick(/<html[^>]+lang=["']([a-zA-Z-]{2,10})/i),
    hasCart: /add[-_ ]?to[-_ ]?cart|أضف للسلة|اضافة للسلة|السلة/i.test(html),
    prices: [...html.matchAll(/(\d[\d,.]{1,9})\s*(?:ر\.س|ريال|SAR)/gi)].slice(0, 12).map(m => m[1]),
  }
}

// عمر الدومين من RDAP (مجاني، بدون مفتاح)
async function domainAge(host: string) {
  const base = host.replace(/^www\./, '')
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000)
  try {
    const r = await fetch(`https://rdap.org/domain/${base}`, { signal: ctl.signal, headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    const j = await r.json()
    const ev = (j.events ?? []) as { eventAction: string; eventDate: string }[]
    const reg = ev.find(e => e.eventAction === 'registration')?.eventDate
    const exp = ev.find(e => e.eventAction === 'expiration')?.eventDate
    if (!reg) return null
    const years = (Date.now() - new Date(reg).getTime()) / (365.25 * 24 * 3600 * 1000)
    return {
      registered: reg, expires: exp ?? null,
      age_years: Math.round(years * 10) / 10,
      registrar: j.entities?.[0]?.vcardArray?.[1]?.find?.((x: unknown[]) => x[0] === 'fn')?.[3] ?? null,
    }
  } catch { return null } finally { clearTimeout(t) }
}

Deno.serve(async (req) => {
  // الرد على الـ preflight قبل أي حاجة تانية، وإلا المتصفح بيقطع الطلب
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  let reportId = ''
  try {
    const uid = await callerId(req)
    if (!uid) return json(401, { error: 'unauthorized' })

    const { report_id } = await req.json()
    reportId = String(report_id ?? '')
    if (!reportId) return json(400, { error: 'report_id required' })

    const rows = await db(`lead_reports?id=eq.${reportId}&select=id,lead_id,status,requested_by`)
    if (!rows.length) return json(404, { error: 'report not found' })
    // التقرير لازم يكون بتاع اللي بيستدعي: request_lead_report هو اللي بيعمل السطر،
    // وهو أصلاً بيتحقق من can_view_lead قبل ما يعمله.
    if (rows[0].requested_by !== uid) return json(403, { error: 'not your report' })
    if (rows[0].status !== 'queued') return json(200, { skipped: rows[0].status })

    await db(`lead_reports?id=eq.${reportId}`, { method: 'PATCH', body: JSON.stringify({ status: 'running' }) })

    const leads = await db(`leads?id=eq.${rows[0].lead_id}&select=id,name,company,website,phone,email,region,lead_types,is_b2b,source,notes,client_code`)
    const lead = leads[0]

    let host = ''
    try { host = new URL(lead.website?.startsWith('http') ? lead.website : 'https://' + lead.website).host } catch { /* ignore */ }

    const facts: Record<string, unknown> = {
      client: { name: lead.name, company: lead.company, website: lead.website, phone: lead.phone, email: lead.email, region: lead.region, code: lead.client_code },
      site_reachable: false,
    }

    if (host) {
      const [html, age] = await Promise.all([fetchPage(`https://${host}/`), domainAge(host)])
      facts.domain = { host, ...(age ?? { age_years: null, note: 'مافيش بيانات RDAP للدومين ده' }) }
      if (html) {
        facts.site_reachable = true
        facts.platform = detectPlatform(html, host)
        facts.social = socialLinks(html)
        facts.marketing_tags = marketingTags(html)
        facts.meta = meta(html)
      } else {
        facts.site_note = 'الموقع مافتحش'
      }
    } else {
      facts.site_note = 'مافيش موقع مسجل'
    }

    let report = ''
    if (ANTHROPIC_KEY) {
      const prompt = `أنت محلل أعمال في وكالة تسويق سعودية. معاك بيانات اتجمعت آليًا من موقع عميل محتمل.
اكتب تقرير بالعربية بصيغة Markdown لموظف مبيعات هيكلمه بعد شوية، بالأقسام دي:

## نشاط العميل
## الموقع والمنصة
## السوشيال والإعلانات
## نقاط ضعف نقدر نساعده فيها
## زاوية البيع المقترحة
## أسئلة يسألها في المكالمة

قواعد مهمة:
- اعتمد على البيانات الموجودة بس. أي حاجة مش موجودة قول عنها «مافيش بيانات» صراحة.
- ممنوع تخمين أرقام (مبيعات، عدد متابعين، ميزانيات) مالهاش أصل في البيانات.
- وجود Pixel يعني إنه مركّب أداة تتبع بس — ما يثبتش إن فيه حملة شغالة دلوقتي.
- قصير وعملي. مفيش كلام إنشائي.

البيانات:
${JSON.stringify(facts, null, 2)}`

      const ar = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: MODEL, max_tokens: 2000, messages: [{ role: 'user', content: prompt }] }),
      })
      if (!ar.ok) throw new Error(`Claude: ${ar.status} ${(await ar.text()).slice(0, 300)}`)
      const j = await ar.json()
      report = (j.content ?? []).map((c: { text?: string }) => c.text ?? '').join('\n').trim()
    } else {
      report = '⚠ مفتاح Claude (ANTHROPIC_API_KEY) مش مضبوط في أسرار Supabase، فالتحليل مااتعملش. الحقائق المجمّعة محفوظة تحت.'
    }

    await db(`lead_reports?id=eq.${reportId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'done', facts, report_md: report, finished_at: new Date().toISOString() }),
    })
    return json(200, { ok: true, report_id: reportId })
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 500)
    if (reportId) {
      try {
        await db(`lead_reports?id=eq.${reportId}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'failed', error: msg, finished_at: new Date().toISOString() }),
        })
      } catch { /* ignore */ }
    }
    return json(500, { error: msg })
  }
})
