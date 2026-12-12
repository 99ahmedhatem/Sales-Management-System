// عمر الدومين — تلات طرق حسب الامتداد (القياس الكامل في ميجريشن 108)
//
//   whois : .com / .net → TCP منفذ ٤٣ على whois.verisign-grs.com → Creation Date مضبوط
//   rdap  : باقي الامتدادات العامة → rdap.org (fetch بيتبع التحويلات، وpg_net لأ —
//           فعشان كدا القراءة هنا مش في SQL)
//   ssl   : .sa / .om → أول شهادة SSL من crt.sh — **تقديري**، لأن SaudiNIC مابينشرش
//           RDAP ولا بيقبل WHOIS على ٤٣ من بره المملكة
//
// ⚠⚠ المهلة القديمة (١٢ ثانية للاستعلام) كانت بترفض ٩٪ من الدومينات السعودية.
// القياس على ستة من الـ«فاشلين»: كلهم رجّعوا تواريخ، بمتوسط ٦.٩ ثانية وأبطأ
// واحد ١٤.٧ — يعني المهلة كانت بتقطع الذيل البطيء مش الفاشل. وواحد منهم
// (`zadalmstqbl.sa`) عمره **٥ شهور**، يعني المهلة كانت بترمي بالظبط العملاء
// اللي الفلتر متعمول عشانهم. بقت ٣٠ ثانية للاستعلام وميزانية ١٠٠ للدفعة.
//
// ⚠ وزمن crt.sh متغيّر جدًا: نفس الدفعة أبطأ استعلام فيها ١.٥ ثانية، وفي دفعة
// تانية ١٥.٤. فحجم الدفعة ١٠ (اتقاس إنها تخلص كاملة)؛ ٣٥ قرأت ١٠ وسابت ٢٥
// متعلّمين لحد ما الطابور يرجّعهم.
//
// ⚠ مفيش await مفتوح: كل نداء جوّه مهلة، والدفعة جوّه ميزانية وقت —
// درس analyze-lead: تجاوز الحد بيقتل العامل والصفوف تفضل مطالَبة للأبد.

const URL_ = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BUDGET_MS = 100000;
const QUERY_MS = 30000;

type Row = { lead_id: string; host: string; kind: string };
type Out = { lead_id: string; registered: string | null; source: string | null; note: string };

async function rpc(fn: string, body: unknown) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: KEY, Authorization: `Bearer ${KEY}` },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${fn}: ${r.status} ${await r.text()}`);
  return await r.json();
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`timeout ${what}`)), ms)),
  ]);
}

// WHOIS على منفذ ٤٣. fetch مابيعملهاش وDeno.connect أيوه — متختبر على فيريساين.
async function whoisTcp(server: string, query: string, ms = 7000): Promise<string> {
  const read = (async () => {
    const conn = await Deno.connect({ hostname: server, port: 43 });
    try {
      await conn.write(new TextEncoder().encode(query + "\r\n"));
      let text = "";
      const buf = new Uint8Array(8192);
      let total = 0;
      while (total < 60000) {
        const n = await conn.read(buf);
        if (n === null) break;
        text += new TextDecoder().decode(buf.slice(0, n));
        total += n;
      }
      return text;
    } finally { try { conn.close(); } catch { /* ignore */ } }
  })();
  return await withTimeout(read, ms, "whois " + server);
}

function isoDay(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = new Date(v);
  if (isNaN(d.getTime())) return null;
  // تاريخ في المستقبل أو قبل ١٩٨٥ = قراءة غلط، مش معلومة
  const y = d.getUTCFullYear();
  if (y < 1985 || d.getTime() > Date.now() + 86400000) return null;
  return d.toISOString().slice(0, 10);
}

async function byWhois(host: string) {
  const text = await whoisTcp("whois.verisign-grs.com", host);
  if (/No match for|NOT FOUND/i.test(text)) return "not_found" as const;
  const m = text.match(/Creation Date:\s*([^\r\n]+)/i) ?? text.match(/created:\s*([^\r\n]+)/i);
  return isoDay(m?.[1]?.trim());
}

async function byRdap(host: string) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await fetch(`https://rdap.org/domain/${host}`, {
      signal: ctl.signal, headers: { Accept: "application/rdap+json" },
    });
    if (r.status === 404) {
      // الفرق مهم: «مفيش خدمة للامتداد ده» مش زي «الدومين مش موجود»
      return /No RDAP service/i.test(await r.text()) ? "no_source" as const : "not_found" as const;
    }
    if (r.status === 429) return "blocked" as const;
    if (!r.ok) throw new Error("rdap " + r.status);
    const j = await r.json();
    const ev = (j.events ?? []) as { eventAction: string; eventDate: string }[];
    return isoDay(ev.find((e) => e.eventAction === "registration")?.eventDate);
  } finally { clearTimeout(t); }
}

async function bySsl(host: string) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(`https://crt.sh/?q=${encodeURIComponent(host)}&output=json`, {
      signal: ctl.signal, headers: { Accept: "application/json" },
    });
    if (r.status === 429 || r.status >= 500) return "blocked" as const;
    if (!r.ok) throw new Error("crt " + r.status);
    const j = await r.json() as { not_before?: string }[];
    if (!Array.isArray(j) || j.length === 0) return "not_found" as const;
    // أقدم شهادة، مش أول واحدة في الرد — crt.sh بيرجّع الأحدث الأول
    let best: string | null = null;
    for (const c of j) {
      const d = isoDay(c.not_before);
      if (d && (best === null || d < best)) best = d;
    }
    return best;
  } finally { clearTimeout(t); }
}

async function one(row: Row): Promise<Out> {
  const base = { lead_id: row.lead_id };
  try {
    const v = row.kind === "whois" ? await byWhois(row.host)
            : row.kind === "rdap"  ? await byRdap(row.host)
            :                        await bySsl(row.host);
    if (v === "not_found" || v === "no_source" || v === "blocked") {
      return { ...base, registered: null, source: null, note: v };
    }
    const src = row.kind === "whois" ? "whois" : row.kind === "rdap" ? "rdap" : "ssl_first_cert";
    return { ...base, registered: v, source: v ? src : null, note: v ? "ok" : "no_source" };
  } catch (_e) {
    // فشل القراءة مش حكم على الدومين — save_domain_ages بترجّعه الطابور
    return { ...base, registered: null, source: null, note: "failed" };
  }
}

Deno.serve(async (req) => {
  // السر مخزّن في Vault جوّه الداتابيز، والدالة بتسأل عليه — فمفيش سر مكتوب في
  // جسم دالة SQL (وده مقروء لأي حساب) ولا في متغير بيئة.
  const secret = req.headers.get("x-domain-secret") ?? "";
  let allowed = false;
  try { allowed = await rpc("domain_age_secret_ok", { p: secret }) === true; } catch { allowed = false; }
  if (!allowed) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });

  const body = await req.json().catch(() => ({}));
  const kind: string | null = body.kind ?? null;
  const batch: number = Math.min(Math.max(body.batch ?? 10, 1), 30);
  const started = Date.now();

  try {
    await rpc("domain_age_requeue_stale", {});
    const rows = await rpc("claim_domains_for_age", { p_batch: batch, p_kind: kind }) as Row[];
    if (!rows?.length) {
      return new Response(JSON.stringify({ claimed: 0, saved: 0 }), { headers: { "Content-Type": "application/json" } });
    }

    const out: Out[] = [];
    if (kind === "ssl") {
      // ⚠ crt.sh بيرجّع 429 وبيسقّط طلبات لو اتسرّعنا (٥ من ١١ ضاعو في القياس) —
      // واحد ورا التاني مع وقفة، مش على المتوازي.
      for (const r of rows) {
        if (Date.now() - started > BUDGET_MS) break;
        out.push(await one(r));
        await new Promise((res) => setTimeout(res, 1200));
      }
    } else {
      out.push(...await Promise.all(rows.map(one)));
    }

    const saved = out.length ? await rpc("save_domain_ages", { p_rows: out }) : 0;
    return new Response(
      JSON.stringify({ claimed: rows.length, saved, ms: Date.now() - started }),
      { headers: { "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
