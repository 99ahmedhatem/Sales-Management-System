// enrich-phones: يجيب أرقام الهواتف من مواقع العملاء اللي ملهمش رقم (tel / whatsapp / JSON-LD / نص الصفحة).
// POST مع header x-enrich-secret (بيتأكد منه من الـ Vault — ميجريشن 110). body اختياري: { batch, lead_id, dry_run }
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, x-enrich-secret', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } })

const TIMEOUT_MS = 5000
const SITE_BUDGET_MS = 11000
const CONCURRENCY = 12
const UA = 'Mozilla/5.0 (compatible; IntillaqContactFinder/1.0)'

function normPhone(raw: string): string | null {
  let d = raw.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  if (d.startsWith('966')) d = d.slice(3)
  else if (d.startsWith('0')) d = d.slice(1)
  if (/^5\d{8}$/.test(d)) return '+966' + d
  if (/^1[1-9]\d{7}$/.test(d)) return '+966' + d
  return null
}
const BLOCKED = new Set<string>(['+966920000000'])

function extract(html: string): string[] {
  const found: string[] = []
  const push = (raw: string) => { const p = normPhone(raw); if (p && !BLOCKED.has(p) && !found.includes(p)) found.push(p) }
  for (const m of html.matchAll(/href=["']tel:([^"']+)["']/gi)) push(decodeURIComponent(m[1]))
  for (const m of html.matchAll(/(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?[^"'<>]*?phone=|whatsapp:\/\/send\?[^"'<>]*?phone=)\+?(\d{9,15})/gi)) push(m[1])
  for (const m of html.matchAll(/"telephone"\s*:\s*"([^"]+)"/gi)) push(m[1])
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
  for (const m of text.matchAll(/(?:\+|00)?966[\s-]?5[\d\s-]{8,12}|(?<![\d])05[\d\s-]{8,11}(?![\d])/g)) push(m[0])
  return found
}

async function get(url: string): Promise<{ html: string; finalUrl: string } | null> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, { redirect: 'follow', signal: ctrl.signal, headers: { 'User-Agent': UA, 'Accept': 'text/html,*/*;q=0.8', 'Accept-Language': 'ar,en;q=0.8' } })
    if (!res.ok) { res.body?.cancel().catch(() => {}); return null }
    const reader = res.body?.getReader()
    let html = ''
    if (reader) {
      const dec = new TextDecoder()
      while (html.length < 300_000) { const { done, value } = await reader.read(); if (done) break; html += dec.decode(value, { stream: true }) }
      reader.cancel().catch(() => {})
    }
    return { html, finalUrl: res.url || url }
  } catch { return null } finally { clearTimeout(t) }
}

function contactLinks(html: string, base: string): string[] {
  const out: string[] = []
  for (const m of html.matchAll(/<a[^>]+href=["']([^"'#]+)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi)) {
    const href = m[1]; const label = m[2].replace(/<[^>]+>/g, ' ')
    if (/contact|اتصل|تواصل/i.test(href + ' ' + label)) {
      try { const u = new URL(href, base).toString(); if (u.startsWith('http') && !out.includes(u)) out.push(u) } catch { /* ignore */ }
    }
    if (out.length >= 1) break
  }
  return out
}

async function findPhones(raw: string): Promise<{ phones: string[]; note: string }> {
  const started = Date.now()
  let url = raw.trim()
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url
  const home = await get(url)
  if (!home) return { phones: [], note: 'site_unreachable' }
  let phones = extract(home.html)
  if (!phones.length && Date.now() - started < SITE_BUDGET_MS - TIMEOUT_MS) {
    for (const l of contactLinks(home.html, home.finalUrl)) {
      const p = await get(l)
      if (p) { phones = extract(p.html); if (phones.length) break }
    }
  }
  return { phones, note: phones.length ? 'found' : 'no_phone_on_site' }
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]) } }))
  return out
}

// ⚠ التحقق من السر بقى عن طريق الداتابيز (الـ Vault)، مش متغيّر بيئة:
// السر القديم كان مكتوب في جسم دالة SQL، و pg_proc مقروء لأي حساب مسجّل —
// يعني أي مندوب كان يقدر يقراه ويشغّل الدالة. شوف ميجريشن 110.
// وبيرفض أول حاجة لو مفيش سر (fail closed) — الشرط القديم كان بيتخطى
// التحقق كله لو متغيّر البيئة فاضي.
async function secretOk(req: Request): Promise<boolean> {
  const given = req.headers.get('x-enrich-secret') ?? ''
  if (!given) return false
  try {
    const r = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/rpc/enrich_secret_ok`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
        Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!}`,
      },
      body: JSON.stringify({ p: given }),
    })
    if (!r.ok) return false
    return (await r.json()) === true
  } catch { return false }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  if (!(await secretOk(req))) return json(401, { error: 'unauthorized' })

  const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  let body: { batch?: number; lead_id?: string; dry_run?: boolean } = {}
  try { body = await req.json() } catch { /* optional */ }
  const batch = Math.min(Math.max(Number(body.batch) || 24, 1), 60)

  let rows: { id: string; website: string }[] = []
  if (body.lead_id) {
    const { data } = await service.from('leads').select('id,website').eq('id', body.lead_id).not('website', 'is', null)
    rows = (data ?? []) as typeof rows
  } else {
    const { data, error } = await service.rpc('claim_leads_for_phone', { p_limit: batch })
    if (error) return json(500, { error: error.message })
    rows = (data ?? []) as typeof rows
  }
  if (!rows.length) return json(200, { processed: 0, message: 'nothing to do' })

  const results = await pool(rows, CONCURRENCY, async (r) => {
    const { phones, note } = await Promise.race([
      findPhones(r.website),
      new Promise<{ phones: string[]; note: string }>((res) => setTimeout(() => res({ phones: [], note: 'timeout' }), SITE_BUDGET_MS + 2000)),
    ])
    return { id: r.id, website: r.website, phone: phones[0] ?? null, extras: phones.slice(1, 3).join(' / '), note }
  })
  if (body.dry_run) return json(200, { dry_run: true, results })
  const { data: saved, error } = await service.rpc('save_enriched_phones', { p_results: results.map(({ id, phone, extras, note }) => ({ id, phone, extras, note })) })
  if (error) return json(500, { error: error.message })
  const summary: Record<string, number> = {}
  for (const r of results) summary[r.note] = (summary[r.note] ?? 0) + 1
  return json(200, { processed: results.length, saved, summary })
})
