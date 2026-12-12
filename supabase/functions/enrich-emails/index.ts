// enrich-emails (071): يدخل على مواقع العملاء ويستخرج إيميل التواصل (info@ وغيره).
// منشورة بـ --no-verify-jwt وبتتأكد من x-enrich-secret بنفسها.
// بتتنده من pg_cron عن طريق enrich_emails_tick(p_batch, p_only_b2b) — دفعات صغيرة بس:
// الصفحات الضخمة بتوقّع الـ worker بـ WORKER_RESOURCE_LIMIT لو الدفعة كبيرة.
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

const MAX_BYTES = 600_000   // سقف صارم لحجم الصفحة عشان الذاكرة

async function rpc(fn: string, body: unknown) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${await r.text()}`)
  return r.json()
}

const BAD = /(\.(png|jpe?g|gif|webp|svg|css|js|woff2?|ttf)$)|(^[0-9a-f]{20,}@)|(@(example|sentry|wixpress|domain|email|yourdomain|test)\.)|(@2x)|(u002F)/i
const GENERIC_GOOD = /^(info|contact|sales|hello|support|admin|office|mail|inquiry|enquiries|business|marketing)@/i
const EMAIL_RE = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,80}\.[A-Za-z]{2,12}/g

function extractEmails(html: string, host: string): string[] {
  const out = new Set<string>()
  let guard = 0
  for (const m of html.matchAll(/mailto:([^"'?>\s]{1,120})/gi)) {
    if (++guard > 300) break
    let e = m[1]
    try { e = decodeURIComponent(e) } catch { /* ignore */ }
    e = e.trim().toLowerCase()
    if (e.includes('@') && !BAD.test(e)) out.add(e)
  }
  guard = 0
  for (const m of html.matchAll(EMAIL_RE)) {
    if (++guard > 500) break
    const e = m[0].trim().toLowerCase()
    if (!BAD.test(e)) out.add(e)
  }
  const base = host.replace(/^www\./, '')
  // الأفضل: إيميل عام على نفس الدومين (info@site) > نفس الدومين > عام > أي حاجة
  const score = (e: string) => {
    const same = e.endsWith('@' + base) || e.endsWith('.' + base)
    const gen = GENERIC_GOOD.test(e)
    if (same && gen) return 0
    if (same) return 1
    if (gen) return 2
    return 3
  }
  return [...out].filter(e => e.length < 80).sort((a, b) => score(a) - score(b))
}

// يقرأ بحد أقصى للبايتات ويقفل الاتصال — يمنع استهلاك الذاكرة
async function fetchPage(url: string, ms: number): Promise<string | null> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  try {
    const r = await fetch(url, {
      signal: ctl.signal,
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SiteContactBot/1.0)', 'Accept': 'text/html' },
    })
    if (!r.ok || !r.body) { try { await r.body?.cancel() } catch { /* ignore */ } return null }
    const ct = r.headers.get('content-type') ?? ''
    if (!ct.includes('html')) { try { await r.body.cancel() } catch { /* ignore */ } return null }
    const len = Number(r.headers.get('content-length') ?? '0')
    if (len > 5_000_000) { try { await r.body.cancel() } catch { /* ignore */ } return null }

    const reader = r.body.getReader()
    const dec = new TextDecoder('utf-8', { fatal: false })
    let text = ''
    let total = 0
    while (total < MAX_BYTES) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      text += dec.decode(value, { stream: true })
    }
    try { await reader.cancel() } catch { /* ignore */ }
    return text.slice(0, MAX_BYTES)
  } catch { return null } finally { clearTimeout(t) }
}

// ⚠ التحقق من السر بقى عن طريق الداتابيز (الـ Vault)، مش متغيّر بيئة:
// السر القديم كان مكتوب في جسم دالة SQL، و pg_proc مقروء لأي حساب مسجّل —
// يعني أي مندوب كان يقدر يقراه ويشغّل الدالة. شوف ميجريشن 110.
// وبيرفض أول حاجة لو مفيش سر (fail closed) — الشرط القديم `if (SECRET && ...)`
// كان بيتخطى التحقق كله لو متغيّر البيئة فاضي، فالدالة تبقى مفتوحة لأي حد.
async function secretOk(req: Request): Promise<boolean> {
  const given = req.headers.get('x-enrich-secret') ?? ''
  if (!given) return false
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/enrich_secret_ok`, {
      method: 'POST',
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p: given }),
    })
    if (!r.ok) return false
    return (await r.json()) === true
  } catch { return false }
}

Deno.serve(async (req) => {
  if (!(await secretOk(req))) return new Response('forbidden', { status: 403 })
  const url = new URL(req.url)
  const batch = Math.min(Number(url.searchParams.get('batch') ?? '10'), 20)
  const onlyB2b = url.searchParams.get('all') !== '1'

  const leads: { id: string; website: string }[] =
    await rpc('claim_leads_for_email', { p_limit: batch, p_only_b2b: onlyB2b })
  if (!leads.length) return Response.json({ done: true, processed: 0 })

  const results: { id: string; email: string | null; note: string }[] = []

  // على دفعات صغيرة بدل كلهم مع بعض — أخف على الذاكرة
  const CHUNK = 4
  for (let i = 0; i < leads.length; i += CHUNK) {
    const part = await Promise.all(leads.slice(i, i + CHUNK).map(async (l) => {
      let host = ''
      try { host = new URL(l.website.startsWith('http') ? l.website : 'https://' + l.website).host } catch { /* ignore */ }
      if (!host) return { id: l.id, email: null, note: 'bad_url' }

      let html = await fetchPage(`https://${host}/`, 8000)
      if (html === null) html = await fetchPage(`http://${host}/`, 6000)
      if (html === null) return { id: l.id, email: null, note: 'site_unreachable' }

      let found = extractEmails(html, host)
      if (!found.length) {
        const link = [...html.matchAll(/href=["']([^"']{1,200})["']/gi)]
          .map(m => m[1])
          .find(h => /contact|اتصل|تواصل|about|من-نحن/i.test(h))
        if (link) {
          let next = link
          if (next.startsWith('/')) next = `https://${host}${next}`
          else if (!next.startsWith('http')) next = `https://${host}/${next}`
          const html2 = await fetchPage(next, 7000)
          if (html2) found = extractEmails(html2, host)
        }
      }
      return found.length
        ? { id: l.id, email: found[0], note: 'found' }
        : { id: l.id, email: null, note: 'no_email_on_site' }
    }))
    results.push(...part)
  }

  const saved = await rpc('save_enriched_emails', { p_rows: results })
  return Response.json({ processed: results.length, saved })
})
