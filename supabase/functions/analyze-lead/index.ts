// analyze-lead (073): تقرير تفصيلي عن العميل — يسحب الموقع، يستخرج الحقائق، ثم يحللها بـ Claude.
// ⚠ منشورة بـ verify_jwt: false عن قصد، زي check-websites: لو البوابة هي اللي بتتحقق من التوكن،
// بترفض الـ preflight (OPTIONS) اللي المتصفح بيبعتُه من غير Authorization، والنتيجة
// "Failed to send a request to the Edge Function" من غير ما الكود يشتغل أصلاً.
// التحقق بقى جوه الفنكشن: claim_lead_report بتوكن المستخدم، والقاعدة نفسها (can_view_lead)
// في الداتابيز — مفيش أي تنازل عن الأمان.
// الفلو: request_lead_report(p_lead) → invoke('analyze-lead', { report_id }) → get_lead_report(p_lead)
// الصياغة: GEMINI_API_KEY (مجاني، الأول) أو ANTHROPIC_API_KEY (مدفوع). من غيرهم التقرير
// بيطلع بالحقائق المجمّعة بس — جمع الحقائق نفسه مابيحتاجش أي مفتاح.
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
// مزوّدين: Gemini (عنده free tier) أو Claude. اللي مفتاحه موجود هو اللي بيشتغل،
// و Gemini الأول عشان هو المجاني. من غير أي مفتاح، التقرير بيطلع بالحقائق بس.
const GEMINI_KEY = Deno.env.get('GEMINI_API_KEY') ?? ''
// ⚠ الافتراضي بقى lite عن قصد. القياس من تقارير حقيقية: gemini-3.8-flash رد 503 مرة
// وعلّق ٣٢ ثانية مرة، وفي الحالتين التقرير راح لـ gemini-flash-lite-latest اللي خلّص في
// ٥ ثواني. يعني الموديل «الأكبر» كان بياكل ١٩–٣٢ ثانية من مهلة الفنكشن قبل ما يبدأ،
// والنتيجة في الآخر كانت بتتكتب بالـ lite بردو. الباقة المجانية مزنوقة على الموديل
// الأحدث، فالأقدم/الأصغر أسرع وأثبت هنا.
const GEMINI_MODEL = Deno.env.get('GEMINI_MODEL') ?? 'gemini-flash-lite-latest'
const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? ''
// ⚠ claude-sonnet-4-5 كان متقاعد (retired) على الـ API المباشر، يعني البديل كان مكسور
// من ناحيتين مش واحدة: مفتاح غلط **واسم موديل مش موجود**. والفخ إن إضافة السر بتشتغل
// فورًا من غير نشر، فلو الاسم فضل غلط هنا، أول ما حد يحط مفتاح سليم البديل يفضل واقع
// برسالة تانية. haiku أرخص موديل وكفاية جدًا للمهمة: خد حقائق مجموعة واكتبها عربي مرتّب.
const MODEL = Deno.env.get('CLAUDE_MODEL') ?? 'claude-haiku-5-5'

/**
 * نداء واحد لموديل Gemini معيّن.
 *
 * ⚠ موديلات Gemini الجديدة بتشتغل بـ «تفكير» (thinking) افتراضيًا، وده بيخلّي برومبت
 * صغير ياخد دقيقة وأكتر — وهو سبب إن التقرير كان بيوصل لحد وقت الفنكشن ويتقتل (546).
 * التقرير ده مابيحتاجش تفكير طويل: الحقائق مجموعة وجاهزة والمطلوب صياغة.
 * لو الموديل مابيعرفش الحقل ده بيرد 400، فبنعيد النداء من غيره (شوف writeWithGemini).
 */
/**
 * شكل الرد كـ schema، مش بالكلام في البرومبت بس.
 *
 * ⚠ ده مش تحسين — ده إصلاح عطل. أول ما الـ JSON كبر (محاور ودرجات ومراحل)
 * الموديل الـ lite بدأ يطلّع JSON **مكسور**: في ردّين ورا بعض نسي علامة
 * التنصيص اللي قبل أول عنصر في "questions"، فـ JSON.parse فشلت، و
 * `parseReport` رجّعت null، والمستخدم شاف نص JSON خام مكان التقرير.
 * `responseMimeType` لوحده بيقول «رجّع JSON»، أما `responseSchema` فبتخلّي
 * الـ API نفسها تضمن الشكل. القاعدة: لو الشكل مهم، افرضه بالسكيما مش
 * بالتعليمات — نفس درس «البرومبت لوحده ما يثبت».
 */
const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    summary: { type: 'STRING' },
    works: { type: 'ARRAY', items: { type: 'STRING' } },
    fails: { type: 'ARRAY', items: { type: 'STRING' } },
    seo: { type: 'STRING' },
    site: { type: 'STRING' },
    speed: { type: 'STRING' },
    verdict: { type: 'STRING' },
    scores: {
      type: 'OBJECT',
      properties: {
        design: { type: 'INTEGER' }, content: { type: 'INTEGER' },
        seo: { type: 'INTEGER' }, performance: { type: 'INTEGER' },
      },
    },
    strengths: { type: 'ARRAY', items: { type: 'STRING' } },
    axes: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          subtitle: { type: 'STRING' },
          issues: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                problem: { type: 'STRING' },
                priority: { type: 'STRING', enum: ['critical', 'high', 'medium', 'low'] },
                fix: { type: 'STRING' },
              },
              required: ['problem', 'priority', 'fix'],
            },
          },
        },
        required: ['title', 'issues'],
      },
    },
    plan: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          phase: { type: 'STRING' }, when: { type: 'STRING' },
          items: { type: 'ARRAY', items: { type: 'STRING' } },
        },
        required: ['phase', 'items'],
      },
    },
    outcomes: { type: 'ARRAY', items: { type: 'STRING' } },
    issues: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { title: { type: 'STRING' }, detail: { type: 'STRING' }, fix: { type: 'STRING' } },
        required: ['title', 'detail'],
      },
    },
    recommendations: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { title: { type: 'STRING' }, detail: { type: 'STRING' } },
        required: ['title', 'detail'],
      },
    },
    questions: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['summary', 'verdict', 'axes', 'plan'],
}

async function callGemini(
  model: string, prompt: string, signal?: AbortSignal, thinking = false, withSchema = true,
): Promise<Response> {
  // deno-lint-ignore no-explicit-any
  const generationConfig: Record<string, any> = {
    maxOutputTokens: 5200, temperature: 0.3,
    // JSON mode: التقرير بيترسم من حقول ثابتة، فأي انحراف في تنسيق الموديل كان بيكسر الشكل.
    responseMimeType: 'application/json',
  }
  if (withSchema) generationConfig.responseSchema = RESPONSE_SCHEMA
  if (!thinking) generationConfig.thinkingConfig = { thinkingBudget: 0 }

  return await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    signal,
    headers: { 'x-goog-api-key': GEMINI_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
  })
}

/**
 * قياس نداء الموديل: الاسم، طول البرومبت، وقت كل محاولة وحالتها. بيتحفظ في
 * `facts.model_trace` مع كل تقرير — عشان لما التقرير يبقى بطيء نبص على رقم بدل ما نخمّن.
 */
export const modelTrace: Record<string, unknown> = {}

/**
 * موديلات بديلة لما الأساسي يكون مزنوق. الأحدث بيبقى الأكتر ازدحامًا على الباقة المجانية،
 * فبنرتّب الاحتياطي بالعكس: الـ lite الأول (أسرع وأقل زحمة) وبعدين الباقي.
 */
async function fallbackModels(exclude: string): Promise<string[]> {
  try {
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      headers: { 'x-goog-api-key': GEMINI_KEY },
    })
    if (!r.ok) return []
    const j = await r.json()
    const usable: string[] = (j?.models ?? [])
      .filter((m: { name?: string; supportedGenerationMethods?: string[] }) =>
        (m.supportedGenerationMethods ?? []).includes('generateContent')
        && /flash/i.test(m.name ?? '')
        && !/vision|embedding|live|image|tts|thinking|preview|exp/i.test(m.name ?? ''))
      .map((m: { name?: string }) => (m.name ?? '').replace(/^models\//, ''))
      .filter((n: string) => n !== exclude)

    const lite = usable.filter(n => /lite/i.test(n)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    const rest = usable.filter(n => !/lite/i.test(n)).sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))
    return [...lite, ...rest].slice(0, 2)
  } catch { return [] }
}

/** أقصى وقت لمحاولة واحدة. المهلة الكلية لوحدها ماكانتش بتكفي: نداء واحد معلّق كان بياكلها. */
const ATTEMPT_MS = 32_000

/** مهلة المحاولة الأولى — أقصر، عشان موديل مزنوق مايكلش المهلة كلها قبل ما نجرّب غيره. */
const FIRST_ATTEMPT_MS = 14_000

/**
 * يكتب التقرير بـ Gemini.
 *
 * ⚠ لما الموديل يبقى مزنوق، جوجل أحيانًا بترد 503 «high demand» على طول، وأحيانًا بتسيب
 * الاتصال مفتوح من غير رد خالص. القياس أثبت التانية: محاولة فضلت معلّقة لحد ما المهلة
 * الكلية خلصت من غير ما يتسجّل ولا status. فكل محاولة بقى ليها مهلتها، ولما تعلّق أو
 * تترفض بننتقل لموديل تاني أقل زحمة بدل ما نضيّع الوقت كله على واحد.
 */
async function writeWithGemini(prompt: string, signal?: AbortSignal): Promise<string> {
  const began = Date.now()
  modelTrace.provider = 'gemini'
  modelTrace.prompt_chars = prompt.length

  let candidates = [GEMINI_MODEL]
  // التفكير مقفول: الحقائق جاهزة والمطلوب صياغة. بس موديلات lite مابتعرفش الحقل ده
  // أصلاً وبترد 400.
  //
  // ⚠ القرار ده **لكل موديل على حدة**، مش مرة واحدة من GEMINI_MODEL. كان متحسب من
  // الموديل المضبوط في السر بس، فلما المحاولة الأولى بتفشل وبننتقل لـ lite بنروح
  // عليه بالحقل اللي مابيعرفوش وبناخد 400 — دورة ضايعة مسجّلة في كل تقرير فشل
  // (try_2 نتيجتها 400 دايمًا). واللي اتعلّم من موديل اتكسر بيفضل شغال على اللي بعده.
  let forceThinking = false
  let useSchema = true
  let lastNote = 'مافيش محاولة خلصت'
  let attempt = 0

  for (let i = 0; i < candidates.length && attempt < 3; i++) {
    const model = candidates[i]
    const thinking = forceThinking || /lite/i.test(model)
    attempt++

    // مهلة المحاولة دي لوحدها، جوه المهلة الكلية
    const attemptCtl = new AbortController()
    const onAbort = () => attemptCtl.abort()
    signal?.addEventListener('abort', onAbort, { once: true })
    // ⚠ المحاولة الأولى مهلتها أقصر. القياس من تقارير حقيقية: الموديل الكبير أكل
    // ١٩ و٣٢ ثانية قبل ما يرد 503 أو يعلّق، وفي الحالتين التقرير اتكتب في الآخر بالـ
    // lite في ٥ ثواني. يعني مفيش فايدة من الاستنى الطويل على أول موديل — لو ماردش
    // في ١٤ ثانية هو مزنوق، والانتقال أسرع من الصبر.
    const budget = attempt === 1 ? FIRST_ATTEMPT_MS : ATTEMPT_MS
    const timer = setTimeout(() => attemptCtl.abort(), budget)
    const callBegan = Date.now()

    let r: Response | null = null
    try {
      r = await callGemini(model, prompt, attemptCtl.signal, thinking, useSchema)
    } catch {
      // علّق أو اتقطع: مش غلط من الموديل، بس مش هنستناه
      modelTrace[`try_${attempt}`] = { model, ms: Date.now() - callBegan, result: signal?.aborted ? 'budget' : 'timeout' }
      lastNote = `${model}: معلّق أكتر من ${budget / 1000} ثانية`
      if (signal?.aborted) break
      if (candidates.length === 1) candidates = [...candidates, ...(await fallbackModels(model))]
      continue
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }

    modelTrace[`try_${attempt}`] = { model, ms: Date.now() - callBegan, result: r.status }

    if (r.ok) {
      modelTrace.model = model
      modelTrace.thinking = thinking
      modelTrace.attempts = attempt
      modelTrace.total_ms = Date.now() - began
      const j = await r.json()
      const parts = j?.candidates?.[0]?.content?.parts ?? []
      const text = parts.map((p: { text?: string }) => p.text ?? '').join('\n').trim()
      if (!text) throw new Error(`Gemini (${model}): رد فاضي ${JSON.stringify(j).slice(0, 300)}`)
      return text
    }

    const body = (await r.text()).slice(0, 200)
    lastNote = `${model}: ${r.status} ${body}`

    // 400 والتفكير مقفول: الموديل غالبًا مابيعرفش thinkingConfig. مانعتمدش على نص
    // الرسالة — gemini-3.5-flash-lite رد بـ «Request contains an invalid argument»
    // من غير ما يسمّي الحقل، فالتقرير فشل. أي 400 هنا = جرّب من غيره مرة واحدة.
    if (r.status === 400 && !thinking) {
      modelTrace.thinking_unsupported = true
      forceThinking = true
      i--
      continue
    }

    // 400 والسكيما شغّالة: يمكن الموديل مابيعرفش responseSchema. نجرّب من غيرها
    // مرة واحدة قبل ما نغيّر الموديل — تقرير بـ JSON متساهل أحسن من مفيش تقرير.
    if (r.status === 400 && useSchema) {
      modelTrace.schema_unsupported = true
      useSchema = false
      i--
      continue
    }

    // 404 الاسم اتشال · 429/5xx مزنوق → جرّب موديل تاني
    if (candidates.length === 1) candidates = [...candidates, ...(await fallbackModels(model))]
  }

  modelTrace.attempts = attempt
  modelTrace.total_ms = Date.now() - began
  modelTrace.tried = candidates
  throw new Error(`Gemini: ${lastNote}`)
}

/** يكتب التقرير بـ Claude (مدفوع). */
async function writeWithClaude(prompt: string, signal?: AbortSignal): Promise<string> {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal,
    headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 5200, messages: [{ role: 'user', content: prompt }] }),
  })
  if (!r.ok) throw new Error(`Claude: ${r.status} ${(await r.text()).slice(0, 300)}`)
  const j = await r.json()
  return (j.content ?? []).map((c: { text?: string }) => c.text ?? '').join('\n').trim()
}

/** حقل نصي من الموديل: لازم يكون string، وبنقصّه عشان ما يكبرش التقرير بلا داعي. */
function str(v: unknown, max = 1200): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : ''
}

/** قايمة سطور نصية. */
function strList(v: unknown, max = 8): string[] {
  return Array.isArray(v) ? v.map(x => str(x, 400)).filter(Boolean).slice(0, max) : []
}

/**
 * قايمة {عنوان، تفصيل، حل}. بنقبل برضه سطر نصي لوحده عشان ما نخسرش محتوى.
 *
 * `fix` اتضافت مع شكل التقرير الجديد (المشكلة وحلّها في بلوك واحد). لو
 * الموديل ما رجّعهاش، البلوك بيتعرض من غير سطر الحل — ما بنخترعش حل.
 */
function pairList(v: unknown, max = 8): { title: string; detail: string; fix: string }[] {
  if (!Array.isArray(v)) return []
  return v.map(item => {
    if (typeof item === 'string') return { title: '', detail: str(item, 500), fix: '' }
    const o = (item ?? {}) as Record<string, unknown>
    return { title: str(o.title, 120), detail: str(o.detail, 500), fix: str(o.fix, 400) }
  }).filter(x => x.title || x.detail).slice(0, max)
}

/**
 * رد الموديل → أقسام التقرير. بيرجّع null لو مش JSON أصلاً، ساعتها بنعرض النص زي ما هو.
 * كل حقل بيتنضّف بنفسه، فحتى لو الموديل زوّد أو نقّص حاجة التقرير بيفضل يترسم.
 */
/** درجة من ١٠. أي حاجة مش رقم بترجع null — ما بنحطّش صفر، صفر دي درجة. */
function score10(v: unknown): number | null {
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  return Math.max(0, Math.min(10, Math.round(n)))
}

const PRIORITIES = new Set(['critical', 'high', 'medium', 'low'])

/**
 * المحاور: كل محور عنوان ووصف وقايمة مشاكل، وكل مشكلة معاها أولويتها وحلّها.
 *
 * ⚠ الأولوية بتتقفل على أربع قيم معروفة، وأي حاجة تانية بتبقى medium. الورقة
 * بترسم شارة بلون لكل قيمة، فقيمة مش في القايمة كانت هتطلع شارة بلا لون.
 */
function axisList(v: unknown, maxAxes = 5, maxIssues = 12) {
  if (!Array.isArray(v)) return []
  return v.map(a => {
    const o = (a ?? {}) as Record<string, unknown>
    const issues = Array.isArray(o.issues)
      ? o.issues.map(i => {
        const it = (i ?? {}) as Record<string, unknown>
        const p = str(it.priority, 12).toLowerCase()
        return {
          problem: str(it.problem ?? it.title, 400),
          priority: PRIORITIES.has(p) ? p : 'medium',
          fix: str(it.fix, 400),
        }
      }).filter(i => i.problem || i.fix).slice(0, maxIssues)
      : []
    return { title: str(o.title, 120), subtitle: str(o.subtitle, 300), issues }
  }).filter(a => a.issues.length).slice(0, maxAxes)
}

/** مراحل الخطة: عنوان المرحلة ومداها الزمني ونقاطها. */
function phaseList(v: unknown, max = 5) {
  if (!Array.isArray(v)) return []
  return v.map(p => {
    const o = (p ?? {}) as Record<string, unknown>
    return {
      phase: str(o.phase ?? o.title, 140),
      when: str(o.when, 40),
      items: strList(o.items, 8),
    }
  }).filter(p => p.phase || p.items.length).slice(0, max)
}

/**
 * قراءتنا الناقصة مشكلتنا إحنا، مو مشكلة عند العميل.
 *
 * ⚠ البرومبت بيمنعها، والمنع لوحده ما يكفي: أول تقرير اتولّد بالشكل الجديد
 * طلع فيه «الموقع يعتمد على الجافاسكربت» كمشكلة **حرجة** على عميل سلة —
 * والعميل فاتح متجره قدامه وشايفه شغّال. فالحارس هنا بيشيلها من المحاور
 * والقوايم بعد ما الموديل يرجّعها، ويسيبها في الملخص بس.
 */
const OUR_BLIND_SPOT = /جافاسكربت|جافا سكربت|javascript|قراءتنا|قراءة الكود|نسخة ناقصة|ما قدرنا نقرا/i

function parseReport(raw: string, renderLimited = false): Record<string, unknown> | null {
  const text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start === -1 || end <= start) return null

  let obj: Record<string, unknown>
  try { obj = JSON.parse(text.slice(start, end + 1)) } catch { return null }

  const out = {
    summary: str(obj.summary, 1500),
    works: strList(obj.works),
    fails: strList(obj.fails),
    seo: str(obj.seo, 1500),
    site: str(obj.site, 1800),
    speed: str(obj.speed, 1500),
    verdict: str(obj.verdict, 1200),
    issues: pairList(obj.issues),
    recommendations: pairList(obj.recommendations),
    questions: strList(obj.questions, 6),
    scores: (() => {
      const s = (obj.scores ?? {}) as Record<string, unknown>
      const o: Record<string, number> = {}
      for (const k of ['design', 'content', 'seo', 'performance']) {
        const n = score10(s[k])
        if (n !== null) o[k] = n
      }
      return Object.keys(o).length ? o : null
    })(),
    strengths: strList(obj.strengths, 6),
    axes: axisList(obj.axes),
    plan: phaseList(obj.plan),
    outcomes: strList(obj.outcomes, 6),
  }
  if (renderLimited) {
    out.axes = out.axes
      .map(a => ({ ...a, issues: a.issues.filter(i => !OUR_BLIND_SPOT.test(i.problem + ' ' + i.fix)) }))
      .filter(a => a.issues.length)
    out.issues = out.issues.filter(i => !OUR_BLIND_SPOT.test(i.title + ' ' + i.detail + ' ' + i.fix))
    out.fails = out.fails.filter(f => !OUR_BLIND_SPOT.test(f))
  }
  // فاضي خالص = الموديل مارجّعش حاجة مفيدة
  const empty = !out.summary && !out.works.length && !out.fails.length && !out.verdict
    && !out.seo && !out.site && !out.speed && !out.issues.length && !out.recommendations.length
    && !out.axes.length && !out.strengths.length && !out.plan.length
  return empty ? null : out
}

/** نفس التقرير كنص مقروء: ده اللي بيتحفظ في report_md للتقارير القديمة وللعرض البسيط. */
function renderMarkdown(r: Record<string, unknown>): string {
  const works = r.works as string[]
  const fails = r.fails as string[]
  const issues = r.issues as { title: string; detail: string; fix: string }[]
  const recs = r.recommendations as { title: string; detail: string; fix: string }[]
  const questions = r.questions as string[]
  const parts: string[] = []

  if (r.summary) parts.push(`## الملخص التنفيذي\n${r.summary}`)
  if (works.length) parts.push(`## يعمل جيدًا\n${works.map(w => `- ${w}`).join('\n')}`)
  if (fails.length) parts.push(`## لا يعمل\n${fails.map(f => `- ${f}`).join('\n')}`)
  if (r.seo) parts.push(`## تحليل السيو\n${r.seo}`)
  if (r.site) parts.push(`## تحليل الموقع ككل\n${r.site}`)
  if (r.speed) parts.push(`## سرعة الموقع\n${r.speed}`)
  if (r.verdict) parts.push(`## الخلاصة\n${r.verdict}`)
  if (issues.length) {
    parts.push(`## المشاكل اللي لقيناها\n${issues
      .map(i => `- ${i.title ? `**${i.title}:** ` : ''}${i.detail}${i.fix ? `\n  **الحل:** ${i.fix}` : ''}`).join('\n')}`)
  }
  const axes = (r.axes ?? []) as { title: string; subtitle: string; issues: { problem: string; priority: string; fix: string }[] }[]
  const plan = (r.plan ?? []) as { phase: string; when: string; items: string[] }[]
  const strengths = (r.strengths ?? []) as string[]
  const outcomes = (r.outcomes ?? []) as string[]
  if (strengths.length) parts.push(`## نقاط القوة الحالية\n${strengths.map(s => `- ${s}`).join('\n')}`)
  for (const a of axes) {
    parts.push(`## ${a.title}\n${a.subtitle ? a.subtitle + '\n' : ''}${a.issues
      .map(i => `- **[${i.priority}]** ${i.problem}${i.fix ? `\n  **الحل المقترح:** ${i.fix}` : ''}`).join('\n')}`)
  }
  if (plan.length) {
    parts.push(`## خطة العمل\n${plan
      .map(p => `### ${p.phase}${p.when ? ` (${p.when})` : ''}\n${p.items.map(i => `- ${i}`).join('\n')}`).join('\n\n')}`)
  }
  if (outcomes.length) parts.push(`## النتائج التي نعمل عليها\n${outcomes.map(o => `- ${o}`).join('\n')}`)
  if (recs.length) {
    parts.push(`## التوصيات — بالأولوية\n${recs
      .map((i, n) => `${n + 1}. ${i.title ? `**${i.title}.** ` : ''}${i.detail}`).join('\n')}`)
  }
  if (questions.length) parts.push(`## أسئلة يسألها السيلز\n${questions.map(q => `- ${q}`).join('\n')}`)

  return parts.join('\n\n')
}

const MAX_BYTES = 500_000

/** أقصى وقت نستناه الموديل. أقل من حد الفنكشن بفارق كبير عشان نضمن إننا نكتب النتيجة. */
const MODEL_BUDGET_MS = 100_000

/** نصيب Gemini من المهلة. الباقي محجوز لـ Claude لو جوجل زنقت — من غير الحجز ده، جوجل
 *  بتاكل الوقت كله والبديل مابيتندهلوش أصلاً. */
const GEMINI_BUDGET_MS = 68_000

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

/**
 * نداء RPC بتوكن المستخدم اللي بيستدعي الفنكشن (مش بالـ service key)، عشان الصلاحيات
 * تتحسب في الداتابيز بنفس الشكل اللي بيحصل في المتصفح — بما فيها تقمّص الأدمن لموظف.
 */
// deno-lint-ignore no-explicit-any
async function rpc(name: string, body: unknown, auth: string): Promise<any> {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: SERVICE_KEY, Authorization: auth, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!r.ok) throw new Error(`rpc ${name}: ${r.status} ${(await r.text()).slice(0, 200)}`)
  return r.json()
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

/** صفحة اتسحبت + قياسات السحب نفسه (TTFB والحجم والضغط) — دي أساس تحليل السرعة. */
interface FetchedPage {
  html: string
  ttfb_ms: number
  total_ms: number
  bytes: number
  encoding: string | null
  declaredLength: number | null
  server: string | null
  status: number
}

async function fetchPage(url: string, ms = 7000): Promise<FetchedPage | null> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  const began = Date.now()
  try {
    const r = await fetch(url, {
      signal: ctl.signal, redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; SiteAnalysisBot/1.0)',
        Accept: 'text/html', 'Accept-Encoding': 'gzip, br',
      },
    })
    // أول بايت: الرد وصل بالهيدرز — ده اللي بيقيس سرعة السيرفر نفسه بعيدًا عن حجم الصفحة
    const ttfb = Date.now() - began
    if (!r.ok || !r.body) { try { await r.body?.cancel() } catch { /* ignore */ } return null }
    if (!(r.headers.get('content-type') ?? '').includes('html')) { try { await r.body.cancel() } catch { /* ignore */ } return null }

    const reader = r.body.getReader(); const dec = new TextDecoder('utf-8', { fatal: false })
    let text = '', total = 0
    while (total < MAX_BYTES) {
      const { done, value } = await reader.read(); if (done) break
      total += value.byteLength; text += dec.decode(value, { stream: true })
    }
    try { await reader.cancel() } catch { /* ignore */ }

    return {
      html: text,
      ttfb_ms: ttfb,
      total_ms: Date.now() - began,
      bytes: total,
      encoding: r.headers.get('content-encoding'),
      // الطول المعلن من السيرفر: لو أقل من البايتات اللي قريناها، يبقى الرد وصل مضغوط.
      declaredLength: Number(r.headers.get('content-length') ?? '') || null,
      server: r.headers.get('server'),
      status: r.status,
    }
  } catch { return null } finally { clearTimeout(t) }
}

function detectPlatform(html: string, host: string): string {
  const h = html.toLowerCase()
  if (host.includes('salla') || h.includes('salla.sa') || h.includes('cdn.salla')) return 'سلة (Salla)'
  if (host.includes('zid.store') || h.includes('zid.store')) return 'زد (Zid)'
  if (h.includes('cdn.shopify') || h.includes('shopify.com')) return 'Shopify'
  // ⚠ ووكوميرس إضافة جوة ووردبرس، مش منصة لوحدها. موقع تطوير عقاري بيطلع له
  // تقرير يقول «منصتكم WooCommerce» وهو مابيبيعش أونلاين — صح تقنيًا وغريب للعميل.
  if (h.includes('woocommerce')) return 'WordPress + WooCommerce'
  if (h.includes('wp-content') || h.includes('wp-includes')) return 'WordPress'
  if (h.includes('wix.com') || h.includes('_wix')) return 'Wix'
  if (h.includes('squarespace')) return 'Squarespace'
  if (h.includes('__next_data__') || h.includes('/_next/')) return 'Next.js (custom)'
  return 'غير معروف'
}

/**
 * حسابات السوشيال اللي موجودة في الصفحة.
 *
 * ⚠ الغلط هنا بيتكلف عميل، في الاتجاهين:
 * ١) **حساب موجود وماشفناه**، فالتقرير يقول «ناقص» وهو موجود. اتقاس على raf-advanced.sa:
 *    سناب شات الموقع مكتوب `snapchat.com/@rafgrope`، والنمط كان بيدوّر على
 *    `/add/` بس، فالسستم قرا ٣ حسابات والموقع فيه ٤. نفس نوع الغلط اللي
 *    خلّى عميلة ترد «عندنا سوشل ميديا موجودة بالموقع» (ديسمبر ٢٠٢٦).
 * ٢) **زرار مشاركة اتحسب حساب**، فالتقرير ينسب للعميل حاجة مش عنده.
 *    `facebook.com/sharer/sharer.php` و `twitter.com/intent/tweet` كانوا بيطابقوا الأنماط.
 * فكل نمط بقى يرفض مسارات المشاركة والـ SDK صراحة.
 */
function socialLinks(html: string): Record<string, string> {
  const out: Record<string, string> = {}
  // مسارات ماهيش حساب: أزرار مشاركة، نوافذ مشاركة، بكسلز، صفحات المنصة نفسها
  const notAnAccount = /^(?:sharer|share|share\.php|intent|dialog|plugins|tr|v\d|ajax|home|privacy|policies|legal|about|help|login|signin|hashtag|search|explore|embed|oembed|watch|results)$/i
  const pats: [string, RegExp][] = [
    ['instagram', /https?:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9._-]{2,40})/i],
    ['tiktok', /https?:\/\/(?:www\.)?tiktok\.com\/@([A-Za-z0-9._-]{2,40})/i],
    ['twitter', /https?:\/\/(?:www\.)?(?:twitter|x)\.com\/([A-Za-z0-9_]{2,30})/i],
    // سناب: الشكل القديم /add/<user> والشكل الحالي /@<user>، وكمان /u/<user>
    ['snapchat', /https?:\/\/(?:www\.)?snapchat\.com\/(?:add\/|@|u\/)([A-Za-z0-9._-]{2,40})/i],
    ['facebook', /https?:\/\/(?:[a-z-]{2,8}\.)?facebook\.com\/([A-Za-z0-9._-]{2,60})/i],
    ['linkedin', /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/(?:company|in)\/([A-Za-z0-9._-]{2,60})/i],
    ['youtube', /https?:\/\/(?:www\.)?youtube\.com\/(?:@|channel\/|c\/)([A-Za-z0-9._-]{2,60})/i],
    ['whatsapp', /https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/([^"'\s<>]{3,40})/i],
  ]
  for (const [k, re] of pats) {
    // أول مطابقة ممكن تكون زرار مشاركة، والحساب الحقيقي بعدها — فبنلف على كل المطابقات
    const all = html.matchAll(new RegExp(re.source, 'gi'))
    for (const m of all) {
      if (notAnAccount.test(m[1] ?? '')) continue
      out[k] = m[0]
      break
    }
  }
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

/**
 * تحليل سرعة من الصفحة نفسها — من غير أي API مدفوع ومن غير متصفح.
 * مش بديل عن Lighthouse، لكنه بيجاوب على الأسئلة اللي بتوقع المواقع فعلًا:
 * السيرفر بطيء؟ الصفحة تقيلة؟ فيه سكربتات بتقفل الرسم؟ الصور مترتبة صح؟
 * كل رقم هنا متعدود من الـ HTML، فالسيلز يقدر يقوله بثقة.
 */
function speedSignals(page: FetchedPage) {
  const html = page.html
  const head = html.slice(0, html.search(/<\/head>/i) + 1 || 40000)

  const scripts = [...html.matchAll(/<script\b[^>]*>/gi)].map(m => m[0])
  const externalScripts = scripts.filter(t => /\bsrc\s*=/i.test(t))
  // سكربت في الـ head من غير async/defer بيوقّف رسم الصفحة لحد ما يتحمّل
  const blockingScripts = [...head.matchAll(/<script\b[^>]*\bsrc\s*=[^>]*>/gi)]
    .map(m => m[0]).filter(t => !/\basync\b|\bdefer\b|type\s*=\s*["']module["']/i.test(t)).length
  const blockingStyles = [...head.matchAll(/<link\b[^>]*rel\s*=\s*["']stylesheet["'][^>]*>/gi)]
    .map(m => m[0]).filter(t => !/\bmedia\s*=\s*["'](?:print|\(max)/i.test(t)).length

  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map(m => m[0])
  const lazyImgs = imgs.filter(t => /loading\s*=\s*["']lazy["']/i.test(t)).length
  // صورة من غير width/height بتخلّي الصفحة ترقص وهي بتتحمّل (CLS)
  const sizedImgs = imgs.filter(t => /\bwidth\s*=/i.test(t) && /\bheight\s*=/i.test(t)).length
  const modernImgs = imgs.filter(t => /\.(?:webp|avif)/i.test(t)).length

  const hosts = new Set<string>()
  for (const m of html.matchAll(/(?:src|href)\s*=\s*["']https?:\/\/([^/"'?]+)/gi)) hosts.add(m[1].toLowerCase())
  const own = (page.html.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']https?:\/\/([^/"']+)/i) ?? [])[1]
  const thirdParty = [...hosts].filter(h => !own || !h.endsWith(own.replace(/^www\./, '')))

  const fonts = new Set<string>()
  for (const m of html.matchAll(/https?:\/\/[^"'\s>]+\.(?:woff2?|ttf|otf)/gi)) fonts.add(m[0])
  const googleFonts = /fonts\.googleapis\.com|fonts\.gstatic\.com/i.test(html)

  const inlineStyleBytes = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)]
    .reduce((n, m) => n + m[1].length, 0)

  return {
    ttfb_ms: page.ttfb_ms,
    total_ms: page.total_ms,
    page_kb: Math.round(page.bytes / 1024),
    // ⚠ ماينفعش نقول «الضغط مو مفعّل» من غياب هيدر content-encoding.
    // Deno بيفك الضغط لوحده وبيشيل الهيدر، فالنتيجة كانت false لكل المواقع.
    // اتقاس على bikes-hobbies.com (ديسمبر ٢٠٢٦): التقرير قال «الضغط غير مفعل»
    // والمتصفح قاس ٩٢ كيلوبايت على الشبكة مقابل ٤٢٧ بعد الفك — ضغط ٤.٦ مرات.
    // ونفس الجملة كانت في كل تقرير اتبعت لعميل. نقول ما نعرف أحسن من إننا نتهم العميل.
    compressed: page.encoding
      ? true
      : (page.declaredLength != null && page.bytes > 0 && page.declaredLength < page.bytes * 0.9
        ? true
        : null),
    compression: page.encoding,
    // الحجم اللي بينزل فعلًا على الشبكة لما يكون معروف — غير الحجم بعد الفك.
    transfer_kb: page.declaredLength != null ? Math.round(page.declaredLength / 1024) : null,
    server: page.server,
    scripts_total: scripts.length,
    scripts_external: externalScripts.length,
    scripts_blocking_render: blockingScripts,
    stylesheets_blocking_render: blockingStyles,
    inline_css_kb: Math.round(inlineStyleBytes / 1024),
    images_total: imgs.length,
    images_lazy: lazyImgs,
    images_with_dimensions: sizedImgs,
    images_modern_format: modernImgs,
    third_party_hosts: thirdParty.length,
    third_party_examples: thirdParty.slice(0, 6),
    font_files: fonts.size,
    uses_google_fonts: googleFonts,
  }
}

/**
 * إشارات السيو اللي نقدر نقيسها من صفحة واحدة من غير أي API مدفوع.
 * دي اللي بتخلّي التقرير مقنع: أرقام محدّدة («١٨ صورة من ٢٤ من غير نص بديل»)
 * بدل كلام عام. كل رقم هنا مقروء من الـ HTML، مفيش ولا تخمين.
 */
function seoSignals(html: string, pageHost = '') {
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map(m => m[0])
  const withoutAlt = imgs.filter(tag => !/\balt\s*=\s*["'][^"']+["']/i.test(tag)).length
  const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]{0,200}?)<\/h1>/gi)].map(m => m[1].replace(/<[^>]+>/g, '').trim())
  const schemaTypes = [...html.matchAll(/"@type"\s*:\s*"([A-Za-z]+)"/g)].map(m => m[1])
  const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
  const title = html.match(/<title[^>]*>([\s\S]{1,300}?)<\/title>/i)?.[1]?.trim() ?? ''
  const desc = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{1,400})/i)?.[1]?.trim() ?? ''

  // روابط داخلية مقابل خارجية: الربط الداخلي هو اللي بيوزّع قوة الصفحات على بعضها
  // ⚠ كان أي رابط مكتوب كامل يتحسب **خارجي**، حتى لو على نفس الموقع.
  // ووردبرس وسلة وأغلب المنصات تكتب روابطها كاملة، فالنتيجة كانت internal_links = 0
  // لمواقع عندها عشرات الروابط. اتقاس على raf-advanced.sa (ديسمبر ٢٠٢٦):
  // السستم قرا صفر والمتصفح قرا ٣٨.
  // وأخطر من كده: حارس render_limited يشتغل لما الروابط الداخلية <= 3،
  // فكل موقع يكتب روابطه كاملة كان يتسجّل «قراءة ناقصة» غلط والتقرير يسكت عن نص محتواه.
  const bare = pageHost.replace(/^www\./, '').toLowerCase()
  let internal = 0, external = 0
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["']/gi)) {
    const href = m[1]
    if (/^(?:#|mailto:|tel:|javascript:|data:)/i.test(href)) continue
    const abs = href.match(/^https?:\/\/([^/?#]+)/i)
    if (!abs) { internal++; continue }
    const linkHost = abs[1].replace(/^www\./, '').toLowerCase()
    if (bare && (linkHost === bare || linkHost.endsWith('.' + bare))) internal++
    else external++
  }

  return {
    title_length: title.length,
    description_length: desc.length,
    has_description: desc.length > 0,
    h1_count: h1.length,
    h1_text: h1[0] ?? null,
    h2_count: (html.match(/<h2\b/gi) ?? []).length,
    images_total: imgs.length,
    images_without_alt: withoutAlt,
    has_schema: schemaTypes.length > 0,
    schema_types: [...new Set(schemaTypes)].slice(0, 8),
    has_open_graph: /property=["']og:/i.test(html),
    has_twitter_card: /name=["']twitter:card["']/i.test(html),
    has_canonical: /rel=["']canonical["']/i.test(html),
    has_hreflang: /rel=["']alternate["'][^>]+hreflang/i.test(html),
    words_on_page: text.split(/\s+/).filter(w => w.length > 1).length,
    // موبايل: من غير viewport الموقع بيتعرض مصغّر على الموبايل، وده بيضرب الترتيب
    has_viewport: /name=["']viewport["']/i.test(html),
    has_favicon: /rel=["'][^"']*icon["']/i.test(html),
    // noindex بيمنع جوجل من فهرسة الصفحة أصلاً — أخطر حاجة ممكن تلاقيها
    blocks_indexing: /<meta[^>]+name=["']robots["'][^>]+content=["'][^"']*noindex/i.test(html),
    internal_links: internal,
    external_links: external,
  }
}

/**
 * إشارات الثقة: الإثبات الاجتماعي اللي بيحوّل الزائر من «مهتم» لـ «مشترك».
 * غيابه هو أكتر فجوة بتتكرر في مواقع العملاء، ولازم التقرير يسمّيها بالاسم.
 */
function trustSignals(html: string) {
  const h = html.toLowerCase()
  const any = (...needles: string[]) => needles.some(n => h.includes(n))
  return {
    has_testimonials: any('testimonial', 'آراء العملاء', 'اراء العملاء', 'ماذا قالوا', 'عملاؤنا يقولون', 'review-card'),
    has_reviews_widget: any('trustpilot', 'judge.me', 'yotpo', 'stamped.io', 'loox', 'تقييمات العملاء'),
    has_client_logos: any('عملاؤنا', 'عملائنا', 'our-clients', 'clients-logo', 'partners'),
    has_case_studies: any('دراسة حالة', 'قصص نجاح', 'case-stud', 'success-stor'),
    has_blog: any('/blog', '/مدونة', 'مدونة'),
    has_faq: any('faq', 'الأسئلة الشائعة', 'اسئلة شائعة'),
    has_about: any('/about', 'من نحن', 'عن المتجر', 'عن الشركة'),
    has_whatsapp_contact: any('wa.me', 'api.whatsapp.com', 'whatsapp'),
    has_live_chat: any('tawk.to', 'intercom', 'crisp.chat', 'zendesk', 'salesiq'),
  }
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

/** حالة رد مجرّدة لرابط واحد — بنستخدمها في فحص 404 والتحويل لـ https. */
async function statusOf(url: string, ms = 5000, redirect: RequestRedirect = 'follow') {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), ms)
  try {
    const r = await fetch(url, { signal: ctl.signal, redirect, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SiteAnalysisBot/1.0)' } })
    let body = ''
    if (redirect === 'follow') {
      try { body = (await r.text()).slice(0, 4000) } catch { /* ignore */ }
    } else {
      try { await r.body?.cancel() } catch { /* ignore */ }
    }
    return { status: r.status, final: r.url, location: r.headers.get('location'), body }
  } catch { return null } finally { clearTimeout(t) }
}

/** عدد الروابط اللي في الـ sitemap — وجوده وحده مابيقولش إنه فيه حاجة. */
async function sitemapUrls(host: string): Promise<number | null> {
  const r = await statusOf(`https://${host}/sitemap.xml`, 5000)
  if (!r || r.status >= 400) return null
  const locs = (r.body.match(/<loc>/gi) ?? []).length
  const nested = (r.body.match(/<sitemap>/gi) ?? []).length
  // sitemap فهرس: الأرقام الحقيقية في الملفات اللي جوه، فبنرجّع عدد الملفات بالسالب كإشارة
  return nested ? -nested : locs
}

/**
 * روابط داخلية من الصفحة الرئيسية → أهم الصفحات. بنختار مسارات **مختلفة الجذر**
 * (قسم، منتج، من نحن، تواصل) عشان القراءة تمثّل الموقع مش نفس القالب ١٠ مرات.
 * بنكتفي بتلاتة: كل صفحة زيادة وقت، والفنكشن عندها حد وقت صارم.
 */
function pickInternalPages(html: string, target: string, max = 3): string[] {
  let base: URL
  try { base = new URL(target) } catch { return [] }
  const seenRoot = new Set<string>()
  const out: string[] = []

  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["']/gi)) {
    const href = m[1]
    if (/^(?:#|mailto:|tel:|javascript:|data:)/i.test(href)) continue
    let u: URL
    try { u = new URL(href, base) } catch { continue }
    if (u.host !== base.host) continue
    if (!/^https?:$/.test(u.protocol)) continue
    if (/\.(?:jpg|jpeg|png|webp|gif|svg|pdf|zip|css|js|xml|ico)$/i.test(u.pathname)) continue
    u.hash = ''
    if (u.toString() === base.toString()) continue
    // أول جزء من المسار بعد مسار الصفحة اللي بنقرأها — ده «القسم»
    const rel = u.pathname.replace(base.pathname, '').replace(/^\/+/, '')
    const root = rel.split('/')[0] || u.pathname
    if (!root || seenRoot.has(root)) continue
    seenRoot.add(root)
    out.push(u.toString())
    if (out.length >= max) break
  }
  return out
}

/** قراءة سريعة لصفحة داخلية: الحد الأدنى اللي يقول إن الصفحة دي مظبوطة ولا لأ. */
function pageSummary(url: string, page: FetchedPage) {
  let h = ''
  try { h = new URL(url).host } catch { /* ignore */ }
  const s = seoSignals(page.html, h)
  return {
    url,
    status: page.status,
    ttfb_ms: page.ttfb_ms,
    page_kb: Math.round(page.bytes / 1024),
    title_length: s.title_length,
    has_description: s.has_description,
    h1_count: s.h1_count,
    words_on_page: s.words_on_page,
    images_without_alt: s.images_without_alt,
    images_total: s.images_total,
    blocks_indexing: s.blocks_indexing,
    has_schema: s.has_schema,
  }
}

// عمر الدومين من RDAP (مجاني، بدون مفتاح)
async function domainAge(host: string) {
  const base = host.replace(/^www\./, '')
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 5000)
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
    const auth = req.headers.get('Authorization') ?? ''
    if (!auth.toLowerCase().startsWith('bearer ')) return json(401, { error: 'unauthorized' })

    const { report_id } = await req.json()
    reportId = String(report_id ?? '')
    if (!reportId) return json(400, { error: 'report_id required' })

    // مين مسموح له؟ القاعدة في الداتابيز (can_view_lead)، مش هنا. بننادي الـ RPC بتوكن
    // المستخدم نفسه، فـ auth.uid()/acting_uid() بيتصرّفوا زي ما بيتصرّفوا في المتصفح —
    // ودي اللي كانت بايظة: الأدمن وهو متقمّص موظف كان السطر بيتكتب باسم الموظف،
    // و /auth/v1/user بيرجّع الأدمن، فالمقارنة بين الاتنين كانت بترد 403 على طلبه هو.
    // قبل الـ claim الصف لسه queued ومش بتاعنا نعلّمه failed، فبنمسك غلط التوكن لوحده.
    // deno-lint-ignore no-explicit-any
    let claim: any
    try {
      claim = await rpc('claim_lead_report', { p_report: reportId }, auth)
    } catch (e) {
      const msg = String((e as Error)?.message ?? e)
      if (msg.includes(' 401 ') || msg.includes(' 403 ')) return json(401, { error: 'unauthorized' })
      throw e
    }
    if (!claim?.ok) {
      if (claim?.reason === 'not_found') return json(404, { error: 'report not found' })
      if (claim?.reason === 'forbidden') return json(403, { error: 'not allowed on this client' })
      return json(200, { skipped: claim?.status ?? claim?.reason ?? 'not queued' })
    }

    const lead = claim.lead

    // ⚠ الصفحة اللي بنحللها هي اللي مسجّلة على العميل بمسارها، مش جذر الدومين.
    // متجر سلة بيبقى https://salla.sa/<اسم المتجر>/ — لو شلنا المسار بنحلل موقع سلة
    // نفسه وبنطلع تقرير عن موقع تاني خالص، وده اللي حصل فعلًا في تقرير «زد ستايل».
    let host = '', target = ''
    try {
      const u = new URL(lead.website?.startsWith('http') ? lead.website : 'https://' + lead.website)
      host = u.host
      target = u.toString()
    } catch { /* ignore */ }

    const facts: Record<string, unknown> = {
      client: { name: lead.name, company: lead.company, website: lead.website, phone: lead.phone, email: lead.email, region: lead.region, code: lead.client_code },
      site_reachable: false,
    }

    if (host) {
      const started = Date.now()
      // ⚠ robots.txt و sitemap.xml مايتجلبوش هنا. كانوا بيتجلبوا **مرتين** كل واحد
      // في نفس التقرير: مرة بـ headOk هنا عشان «موجود ولا لأ» ومرة كاملين تحت
      // (statusOf للـ robots و sitemapUrls للخريطة). الجلبة التانية بتقول نفس
      // الإجابة وزيادة، فالأولانين اتشالو — طلبين أقل على موقع العميل في كل تقرير.
      const [page, age] = await Promise.all([
        fetchPage(target),
        domainAge(host),
      ])
      facts.load_ms = Date.now() - started
      facts.domain = { host, page: target, ...(age ?? { age_years: null, note: 'ما فيه بيانات RDAP للدومين هذا' }) }
      if (page) {
        const html = page.html
        facts.site_reachable = true
        facts.platform = detectPlatform(html, host)
        const social = socialLinks(html)
        facts.social = social
        facts.social_count = Object.keys(social).length
        facts.marketing_tags = marketingTags(html)
        facts.meta = meta(html)
        facts.seo = { ...seoSignals(html, host) }
        facts.speed = speedSignals(page)
        facts.trust = trustSignals(html)
        facts.html_bytes = html.length

        // صفحة من غير عنوان ولا كلام = غالبًا قشرة JavaScript بتتبني في المتصفح،
        // أو صفحة حماية. ساعتها القراءات مش ناقصة عند العميل — إحنا اللي ماقريناش.
        const seo = facts.seo as Record<string, unknown>
        if (!seo.title_length && (seo.words_on_page as number) < 60) {
          facts.page_unreadable = true
          facts.site_note = 'الصفحة رجعت شبه فاضية (غالبًا تنبني بالجافاسكربت أو فيها حماية) — القراءات التقنية تحتها مو دليل على نقص عند العميل'
        }

        // ⚠ أخطر من الصفحة الفاضية: الصفحة اللي بتيجي **نص مبنية**. سلة وزد بيرجّعوا
        // قشرة فيها عنوان وكلام كفاية إنها تعدّي من الفحص اللي فوق، بس الفوتر والروابط
        // الداخلية وأيقونات السوشيال والتقييمات كلها بتتركّب في المتصفح. ساعتها بنقرا
        // صفر لينكات سوشيال وصفر روابط داخلية ونقولها للعميل كـ«غياب» — وهو فاتح موقعه
        // قدامه وشايفهم. حصلت فعليًا مع تلات تقارير اتبعتت لعملاء (ديسمبر ٢٠٢٦):
        // متجر عنده إنستقرام وسناب وتيك توك والتقرير قال «واتساب بس»، وتاني التقرير
        // قال عنه «الروابط الداخلية = 0» وهو عنده ١٨٧.
        const noJsMarker = /enable-javascript\.com|enable JavaScript|تفعيل الجافا|يرجى تفعيل/i.test(html)
        const internalLinks = Number(seo.internal_links ?? 0)
        if (noJsMarker || internalLinks <= 3) {
          facts.render_limited = true
          facts.render_limited_why = noJsMarker
            ? 'الصفحة تطلب جافاسكربت عشان تنبني (رسالة «فعّل الجافاسكربت» موجودة في الكود)'
            : `الصفحة رجعت ${internalLinks} رابط داخلي بس — متجر حقيقي ما يصير كذا، معناه باقي الصفحة ينبني في المتصفح`
          facts.site_note = (facts.site_note ? facts.site_note + ' · ' : '')
            + 'قرينا نسخة ناقصة من الصفحة: أي شي يُقرأ من جسم الصفحة (حسابات السوشيال، آراء العملاء، المدونة، الروابط الداخلية، الصور ونصوصها البديلة، العناوين) مو موثوق هنا، وما ينفع نقول إنه ناقص'
        }

        // الموقع كله، مش الصفحة الرئيسية بس: أهم تلات صفحات داخلية + فحوصات على
        // مستوى الموقع (التحويل لـ https، صفحة 404، حجم الـ sitemap، robots).
        // كل ده متوازي وبمهل قصيرة — الفنكشن عندها حد وقت صارم.
        // لو القراءة ناقصة (قشرة جافاسكربت) مانجلبش الصفحات الداخلية خالص: هي
        // هتيجي قشرة بردو، والبرومبت بيرمي قراءتها والتقرير بيسكت عنها،
        // فكنا بندفع تلات طلبات ووقت في حاجة ماحد بيقراها.
        const inner = facts.render_limited === true ? [] : pickInternalPages(html, target)
        const [innerPages, probe, insecure, smUrls, robotsBody] = await Promise.all([
          Promise.all(inner.map(u => fetchPage(u, 6000).then(p => (p ? pageSummary(u, p) : { url: u, status: 0 })))),
          statusOf(`https://${host}/intillaq-404-probe-${Date.now()}`, 5000),
          statusOf(`http://${host}/`, 5000, 'manual'),
          sitemapUrls(host),
          statusOf(`https://${host}/robots.txt`, 4000),
        ])

        facts.pages = innerPages
        facts.site_checks = {
          pages_read: innerPages.length + 1,
          // الصفحة الرئيسية تمشي على https أصلاً (إحنا طلبناها كده)، والسؤال هو:
          // اللي بيكتب الدومين من غير https بيتحوّل ولا بيقعد على اتصال مكشوف؟
          http_redirects_to_https: insecure
            ? (insecure.status >= 300 && insecure.status < 400
              && /^https:/i.test(insecure.location ?? ''))
            : null,
          // رابط مش موجود لازم يرجّع 404. لو رجّع 200 يبقى جوجل بيفهرس صفحات وهمية.
          missing_page_returns_404: probe ? probe.status === 404 : null,
          missing_page_status: probe?.status ?? null,
          sitemap_url_count: smUrls != null && smUrls >= 0 ? smUrls : null,
          sitemap_is_index: smUrls != null && smUrls < 0 ? -smUrls : null,
          robots_blocks_everything: robotsBody
            ? /^\s*disallow:\s*\/\s*$/im.test(robotsBody.body) && !/^\s*allow:/im.test(robotsBody.body)
            : null,
          robots_names_sitemap: robotsBody ? /^\s*sitemap:/im.test(robotsBody.body) : null,
        }

        // تناقض كان بيطلع في التقارير: robots.txt بيدلّ على خريطة الموقع، وفي نفس
        // الوقت has_sitemap_xml = false لأن /sitemap.xml بالظبط مش موجود (الخريطة
        // باسم تاني). النتيجة: «مافيش خريطة موقع» وهي موجودة. لو robots دالّ عليها،
        // الخريطة موجودة والسؤال يتقفل.
        // وجود الملفين اتحسب من نفس الطلبات اللي فوق، مش من طلبات زيادة.
        seo.has_robots_txt = robotsBody ? robotsBody.status < 400 : false
        seo.has_sitemap_xml = smUrls != null

        const checks = facts.site_checks as Record<string, unknown>
        if (checks?.robots_names_sitemap === true && seo.has_sitemap_xml === false) {
          seo.has_sitemap_xml = true
          seo.sitemap_note = 'مو على /sitemap.xml بالضبط، لكن robots.txt يدلّ عليها'
        }
      } else {
        facts.site_note = 'الصفحة ما فتحت من السيرفر حقنا — يمكن تحجب الزيارات الآلية'
      }
    } else {
      facts.site_note = 'ما فيه موقع مسجّل'
    }

    // التقرير بيترجع كأقسام ثابتة، مش ماركداون حر: الـ PDF بيرسم كل قسم بشكله (ملخص،
    // جدول أرقام، تشخيص في عمودين، خلاصة، مشاكل تقنية، توصيات مرقّمة)، وده مستحيل
    // يطلع مظبوط لو الشكل متوقّف على إن الموديل يكتب العناوين بنفس الطريقة كل مرة.
    // اللي بيتبعت للموديل أصغر من اللي بيتحفظ: بايتات الصفحة وأنواع الـ Schema والأسعار
    // ما بتضيفش حاجة للتحليل، والتليفون والإيميل مالهمش لازمة أصلاً — والبرومبت الأقصر أسرع.
    // ⚠ المنع بالبرومبت وحده **ماشتغلش**. اتقاس على برو لوت: البرومبت كان بيقول
    // حرفيًا «ممنوع تتكلم عن الصور» والموديل كتب «وجود ٥ صور بدون نص بديل» وٰ«٧ ملفات
    // تنسيق تحجب العرض». طالما الرقم قدامه هيستخدمه عاجلًا أو آجلًا.
    // فالحل مش إننا نطلب منه يسكت — الحل إننا **مانديهوش الأرقام**.
    // مكسب جانبي: البرومبت بيبقى أقصر، يعني أسرع وأرخص.
    const limited = facts.render_limited === true
    const pick = (o: unknown, keys: string[]) => {
      const src = (o ?? {}) as Record<string, unknown>
      const out: Record<string, unknown> = {}
      for (const k of keys) if (src[k] !== undefined) out[k] = src[k]
      return out
    }
    // اللي بيفضل موثوق مع القشرة: اللي جاي من هيدرز الرد أو من <head>،
    // مش اللي متعدود من جسم الصفحة.
    const safeSeo = ['title_length', 'description_length', 'has_description', 'has_schema',
      'has_open_graph', 'has_twitter_card', 'has_canonical', 'has_hreflang', 'has_viewport',
      'has_favicon', 'blocks_indexing', 'has_robots_txt', 'has_sitemap_xml', 'sitemap_note']
    const safeSpeed = ['ttfb_ms', 'total_ms', 'page_kb', 'transfer_kb', 'compressed', 'compression', 'server']

    const promptFacts = {
      ...facts,
      html_bytes: undefined,
      client: { ...(facts.client as Record<string, unknown>), phone: undefined, email: undefined },
      seo: limited
        ? pick(facts.seo, safeSeo)
        : { ...(facts.seo as Record<string, unknown>), schema_types: undefined },
      // مع القشرة دي كلها متعدودة من جسم الصفحة، فمابتتبعتش خالص.
      speed: limited ? pick(facts.speed, safeSpeed) : facts.speed,
      trust: limited ? undefined : facts.trust,
      social: limited ? undefined : facts.social,
      social_count: limited ? undefined : facts.social_count,
      pages: limited
        ? (facts.pages as Record<string, unknown>[] ?? []).map(p => pick(p, ['url', 'status']))
        : facts.pages,
      meta: {
        ...(facts.meta as Record<string, unknown>),
        prices: undefined,
        description: String((facts.meta as Record<string, unknown>)?.description ?? '').slice(0, 200),
      },
    }

    // ⚠ البرومبت كله باللهجة السعودية عن قصد. كان مكتوب بالمصري وفي آخره سطر يقول
    // «اكتب سعودي» — والموديل يقلّد اللي حوالينه أكثر من اللي يُطلب منه صراحة.
    const prompt = `أنت محلل في وكالة تسويق رقمي سعودية اسمها «انطلاق». معاك بيانات اتجمعت آليًا من موقع عميل محتمل سعودي.

اكتب تقرير مبدئي **باللهجة السعودية**، زي ما مستشار سعودي يكتب لعميله — لهجة مهنية محترمة، مو عامية مبالغ فيها ولا فصحى جافة، هدفه إن العميل يقتنع يدخل معانا في خدمات السيو والسوشيال والمحتوى. مو تحليل محايد — هذا تقرير بيع محترم، يبني ثقة بالصدق مو بالمبالغة.

رجّع **JSON بس** (من غير أي نص قبله أو بعده، ومن غير علامات code fence) بالشكل هذا بالضبط:

{
  "summary": "فقرة الملخص التنفيذي باللهجة السعودية. ابدأ باللي شغّال زين عندهم، واقفل بجملة إن المشكلة مو في المنتج ولا في المتجر. حط **نجمتين** حول الكلمة المهمة بس.",
  "works": ["٣ لـ ٥ أشياء شغّالة فعلًا، كل وحدة سطر قصير"],
  "fails": ["٣ لـ ٥ أشياء ناقصة أو ما تشتغل، كل وحدة سطر قصير"],
  "seo": "فقرة تحليل السيو بالأرقام اللي في البيانات.",
  "site": "فقرة تحليل الموقع ككل ومشاكله.",
  "speed": "فقرة تحليل سرعة الموقع بالأرقام اللي في البيانات.",
  "verdict": "فقرة الخلاصة: وش السقف الحالي للنمو، ووش اللي لو انعمل بيفكّه.",
  "scores": { "design": 5, "content": 4, "seo": 3, "performance": 6 },
  "strengths": ["٤ لـ ٦ نقاط قوة موجودة فعلًا، كل وحدة سطر، وحط **نجمتين** حول الكلمة المهمة"],
  "axes": [
    {
      "title": "المحور الأول: التصميم وتجربة المستخدم",
      "subtitle": "سطر واحد يقول وش يغطّيه المحور هذا",
      "issues": [{ "problem": "المشكلة بالأرقام اللي في البيانات", "priority": "critical", "fix": "وش بنسوي إحنا عشان نحلّها" }]
    }
  ],
  "plan": [{ "phase": "المرحلة الأولى: ...", "when": "الأسبوع 1–3", "items": ["نقطة تنفيذ", "نقطة تنفيذ"] }],
  "outcomes": ["٣ لـ ٥ نتايج الشغل يستهدفها، من غير أي رقم موعود"],
  "issues": [{ "title": "اسم المشكلة", "detail": "شرح بالأرقام اللي في البيانات", "fix": "وش بنسوي إحنا عشان نحلّها — جملة أو جملتين" }],
  "recommendations": [{ "title": "التوصية في كلمتين أو ثلاث", "detail": "ليش، في سطر أو سطرين" }],
  "questions": ["٣ لـ ٤ أسئلة يسألها السيلز في المكالمة، مبنية على البيانات هذي بالذات"]
}

شروط المحتوى:
- "seo": فهرسة (robots/sitemap/noindex/canonical)، العناوين، وصف الصفحة، Schema، وجاهزية الجوال. قول الزين والناقص بالأرقام.
- "speed": زمن أول بايت، حجم الصفحة، الضغط، واللي موجود في البيانات بس. اربط كل رقم بأثره على الزائر.
- "site": الصفحات الداخلية في pages، التحويل من http لـ https، هل الرابط الغلط يرجّع 404 ولا 200، حجم الـ sitemap، وrobots.
- "scores": درجة من ١٠ لكل محور، مبنية على البيانات اللي تحت بس. الدرجة تقدير مهني، فلا تنزل تحت ٢ ولا تطلع فوق ٩ إلا لو البيانات تستاهل. ممنوع تحط درجة لمحور ما عندك عنه بيانات — شيله من الكائن خالص.
- "axes": تلاتة لأربع محاور، **بالترتيب هذا**: التصميم وتجربة المستخدم · المحتوى والنصوص · محركات البحث (SEO) · الأداء والتقنية. كل محور من ٣ لـ ٦ مشاكل.
- "priority": وحدة من الأربعة هذي بالضبط ومكتوبة إنجليزي: critical · high · medium · low. حرجة = توقف البيع أو تضرّ الثقة الحين. ممنوع تخلّي كل المشاكل عالية.
- "plan": تلات مراحل، وكل مرحلة "when" قصيرة (مثال: الأسبوع 1–3 · 3 أشهر). ممنوع تحط فيها سعر.
- "outcomes": نتايج نشتغل عليها، **من غير أي رقم موعود** — لا نسبة زيادة ولا ترتيب في جوجل ولا عدد زيارات.
- "issues": ٤ لـ ٦ مشاكل محدّدة **بأرقام من البيانات**، وكل وحدة **لازم** معاها "fix".
- "fix": مكتوبة بصيغة «إحنا بنسوي كذا» — شغل انطلاق هتعمله، مو نصيحة عامة للعميل.
  مثال صح: «نكتب عنوان ووصف لكل صفحة مهمة بالكلمات اللي الزبون يبحث فيها». مثال غلط: «يجب تحسين العناوين».
  ممنوع تحط في "fix" سعر، ولا مدة بالأيام أو الشهور، ولا اسم باقة — الأسعار والمدد شغل المندوب في المكالمة.
- "recommendations": ٤ لـ ٦ خطوات تنفيذ مرتّبة بالأولوية، الأهم أول — دي خطة الشغل، مو تكرار للمشاكل.

قواعد مهمة جدًا:
- اعتمد على البيانات الموجودة تحت **بس**. أي شي مو موجود في البيانات **ما تتكلم عنه خالص** — لا بالإيجاب ولا بالسلب.
- لو site_reachable = false أو page_unreadable = true: **ما تقول إن الموقع ناقصه شي تقني**. قول بصراحة إن الصفحة ما فتحت عندنا.
- لو render_limited = true: المتجر ينبني بالجافاسكربت وإحنا قرينا نسخة ناقصة. قول في الملخص سطر واحد إن القراءة من برّا ناقصة.
  ⚠ و**قراءتنا الناقصة مشكلتنا إحنا، مو مشكلة عند العميل**: ممنوع تحطها في "axes" ولا في "issues" ولا في "fails"، وممنوع تعطيها أولوية. العميل فاتح متجره قدامه وشايفه شغّال تمام، فجملة زي «موقعكم يعتمد على الجافاسكربت» تتقرا كإننا بنعيب على شغل سلة نفسها. اكتب بس المشاكل اللي شفتها بأرقام حقيقية في البيانات.
- "axes" و "issues" يتكلموا عن **المتجر**، مو عن أدواتنا ولا عن طريقة فحصنا.
- **ممنوع تمامًا تخترع أرقام**: عدد متابعين، مبيعات، ترتيب في جوجل، ميزانية إعلانات، عدد زوار.
- وجود Pixel معناه إن أداة تتبع مركّبة بس.
- compressed = null يعني **ما قدرنا نتأكد** من الضغط، مو إنه مطفي. ممنوع تقول إن الضغط مو مفعّل إلا لو compressed = false بالضبط؛ ولو كان null ما تذكر الضغط خالص.
- page_kb هو حجم الصفحة **بعد فك الضغط**، مو اللي ينزل على شبكة الزائر. لو transfer_kb موجود فهو اللي ينزل فعلًا — اذكره هو، وما تخلي الرقم الكبير يبان مشكلة وهو مضغوط.
- أرقام الصور والكلمات والعناوين مقروءة من كود الصفحة الأصلي، والموقع ممكن يضيف زيادة بالجافاسكربت. فقول «في قراءتنا لكود الصفحة»، وما تقدّمها كعدد نهائي مقفول.
- ttfb_ms مقيس من سيرفرنا مو من جهاز الزائر السعودي، فهو مؤشر مو حكم نهائي.
- غياب الدليل مو دليل الغياب. العميل فاتح موقعه قدامه وهو يقرا التقرير — أي جملة تقول إن شي ناقص وهو موجود تحرق التقرير كله واللي كتبه.
- اسم المنصة اكتبه زي ما هو في platform بالضبط، ما تترجمه وما تغيّر فيه حرف.
- اللهجة **سعودية من أول كلمة لآخر كلمة**. خاطب العميل بـ«كم»: متجركم، موقعكم، عندكم.
  استخدم: وش · ليش · مو · الحين · عشان · ترى · يبيّن · زين · ينقصكم · الجوال · كذا.
  ممنوع المصري، وممنوع بـ قبل الفعل، وممنوع الفصحى الجافة (ليس · سوف · ذلك · التي · الذي).
- نبرة محترمة وواثقة، من غير مبالغة ولا وعود بأرقام. كل سطر قصير وعملي.
- المصطلحات التقنية (SEO، Schema، sitemap، robots، TTFB) تنكتب زي ما هي.

البيانات:
${JSON.stringify(promptFacts, null, 2)}`

    let report = ''
    let structured: Record<string, unknown> | null = null

    // لو الموديل وقع (مفتاح غلط، الحد المجاني خلص، خدمة واقعة) ما بنرميش التقرير كله:
    // الحقائق هي الجزء اللي فيه المعلومة، والصياغة تحسين عليها. بنسجّل الخطأ جوه التقرير
    // ونكمل، فالمستخدم يفضل شايف الموقع والمنصة والبكسلز بدل ما يشوف شاشة فشل فاضية.
    // الفنكشن عنده حد وقت صارم؛ لما بيتعداه بيتقتل وبيرجّع 546 من غير ما السطر يتكتب،
    // فالتقرير بيفضل «بيشتغل» لحد ما 079 يقفله. فبنحط مهلة بتاعتنا أقصر: لو الموديل
    // اتأخر بنكتب الحقائق ونقول إن الصياغة اتأخرت، بدل ما نضيّع الشغل كله.
    //
    // ⚠ والترتيب سلسلة مش اختيار: قبل كده كان `if (GEMINI_KEY) ... else if (ANTHROPIC_KEY)`،
    // يعني وجود مفتاح جوجل كان بيلغي Claude خالص — فلما جوجل تزنق، التقرير بيطلع حقائق
    // من غير صياغة وClaude قاعد مستني مايتندهلوش. دلوقتي: Gemini الأول (مجاني) بمهلة
    // أقصر، ولو وقع ولسه فيه وقت، Claude بياخد اللي فاضل، وبعدين الحقائق لوحدها.
    const modelCtl = new AbortController()
    const modelTimer = setTimeout(() => modelCtl.abort(), MODEL_BUDGET_MS)
    const modelBegan = Date.now()
    try {
      let raw = ''
      if (GEMINI_KEY) {
        // مهلة جوجل لوحدها، عشان يفضل وقت لـ Claude لو جوجل خذلتنا
        const geminiCtl = new AbortController()
        const onStop = () => geminiCtl.abort()
        modelCtl.signal.addEventListener('abort', onStop, { once: true })
        const geminiTimer = setTimeout(() => geminiCtl.abort(), GEMINI_BUDGET_MS)
        try {
          raw = await writeWithGemini(prompt, geminiCtl.signal)
        } catch (geminiError) {
          modelTrace.gemini_failed = String((geminiError as Error)?.message ?? geminiError).slice(0, 200)
          // المهلة الكلية خلصت فعلاً؟ خلاص، مفيش وقت لحد تاني
          if (modelCtl.signal.aborted) throw geminiError
          if (!ANTHROPIC_KEY) throw geminiError
        } finally {
          clearTimeout(geminiTimer)
          modelCtl.signal.removeEventListener('abort', onStop)
        }
      }

      if (!raw && ANTHROPIC_KEY && !modelCtl.signal.aborted) {
        modelTrace.fallback = 'claude'
        const began = Date.now()
        try {
          raw = await writeWithClaude(prompt, modelCtl.signal)
          modelTrace.provider = 'claude'
          modelTrace.model = MODEL
          modelTrace.claude_ms = Date.now() - began
        } catch (claudeError) {
          modelTrace.claude_failed = String((claudeError as Error)?.message ?? claudeError).slice(0, 200)
          modelTrace.claude_ms = Date.now() - began
          throw claudeError
        }
      }

      modelTrace.stage_ms = Date.now() - modelBegan

      if (!raw) {
        report = '⚠ مفيش مفتاح موديل (GEMINI_API_KEY أو ANTHROPIC_API_KEY) في أسرار Supabase، فالصياغة مااتعملتش. الحقائق المجمّعة من الموقع محفوظة تحت وهي الأهم.'
      } else {
        structured = parseReport(raw, facts.render_limited === true)
        // الموديل رجّع حاجة مش JSON: بنسيبها كنص زي ما هي بدل ما نضيّع التقرير.
        report = structured ? renderMarkdown(structured) : raw
      }
    } catch (modelError) {
      const aborted = modelCtl.signal.aborted
      report = aborted
        ? '⚠ الحقائق اتجمعت تمام، بس الموديل اتأخر أكتر من المهلة فالصياغة مااتعملتش. اضغط «تقرير جديد» وهي غالبًا هتعدي — الحقائق تحت زي ما هي.'
        // لما الاتنين يقعوا، السطر لازم يقول الاتنين: رسالة Claude لوحدها بتخلّي اللي
        // بيقرا يفتكر إن المشكلة في Claude، وهو أصلاً كان البديل بعد ما جوجل وقعت.
        : `⚠ الحقائق اتجمعت تمام، بس الصياغة فشلت:\n\n${
          modelTrace.gemini_failed ? `· Gemini: ${String(modelTrace.gemini_failed).slice(0, 200)}\n` : ''
        }· ${String((modelError as Error)?.message ?? modelError).slice(0, 250)}\n\nالحقائق المجمّعة من الموقع تحت.`
    } finally {
      clearTimeout(modelTimer)
    }

    facts.model_trace = modelTrace

    await db(`lead_reports?id=eq.${reportId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: 'done', facts, report_md: report, report_json: structured,
        finished_at: new Date().toISOString(),
      }),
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
