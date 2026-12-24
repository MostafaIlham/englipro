import type { IncomingMessage, ServerResponse } from 'node:http'

/**
 * Admin-only serverless endpoint that turns a chunk of sentences into a
 * context-aware English -> Bangla glossary using Gemini.
 *
 * POST /api/glossary
 * Authorization: Bearer <supabase access token of an admin user>
 * Body: { sentences: [{ i: number, text: string, targets: string[] }] }
 * Returns: { items: GlossaryItem[] }
 *
 * The caller (admin browser session) writes the returned rows into
 * public.content_glossary under its own RLS-checked session.
 */

interface SentenceInput {
  i: number
  text: string
  targets: string[]
}

interface RawGlossaryItem {
  s?: unknown
  w?: unknown
  l?: unknown
  p?: unknown
  b?: unknown
  gb?: unknown
  d?: unknown
  syn?: unknown
  ant?: unknown
  ph?: unknown
  pb?: unknown
}

interface GlossaryItem {
  s: number
  w: string
  l: string
  p: string | null
  b: string
  gb: string | null
  d: string | null
  syn: string[] | null
  ant: string[] | null
  ph: string | null
  pb: string | null
}

const MAX_SENTENCES = 12
const MAX_TARGETS = 90
const MAX_BODY_BYTES = 60_000

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, unknown>): void {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer)
    total += buf.length
    if (total > MAX_BODY_BYTES) throw new Error('Body too large')
    chunks.push(buf)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? JSON.parse(raw) : null
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function isAdminRequest(authHeader: string): Promise<boolean> {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
  if (!supabaseUrl || !anonKey) return false

  const userRes = await fetchWithTimeout(
    `${supabaseUrl}/auth/v1/user`,
    { headers: { apikey: anonKey, Authorization: authHeader } },
    4000,
  )
  if (!userRes.ok) return false
  const user = (await userRes.json()) as { id?: string }
  if (!user?.id || !/^[0-9a-f-]{36}$/i.test(user.id)) return false

  // RLS on admin_users lets a user read only their own row
  const adminRes = await fetchWithTimeout(
    `${supabaseUrl}/rest/v1/admin_users?select=user_id&user_id=eq.${user.id}`,
    { headers: { apikey: anonKey, Authorization: authHeader } },
    4000,
  )
  if (!adminRes.ok) return false
  const rows = (await adminRes.json()) as unknown[]
  return Array.isArray(rows) && rows.length > 0
}

function parseSentences(body: unknown): SentenceInput[] | null {
  if (!body || typeof body !== 'object') return null
  const list = (body as { sentences?: unknown }).sentences
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_SENTENCES) return null

  const out: SentenceInput[] = []
  let targetCount = 0
  for (const item of list) {
    if (!item || typeof item !== 'object') return null
    const { i, text, targets } = item as { i?: unknown; text?: unknown; targets?: unknown }
    if (typeof i !== 'number' || typeof text !== 'string' || !Array.isArray(targets)) return null
    const cleanTargets = targets
      .filter((t): t is string => typeof t === 'string' && /^[a-z][a-z'-]{0,40}$/.test(t))
      .slice(0, 30)
    targetCount += cleanTargets.length
    out.push({ i, text: text.slice(0, 600), targets: cleanTargets })
  }
  if (targetCount === 0 || targetCount > MAX_TARGETS) return null
  return out
}

function buildPrompt(sentences: SentenceInput[]): string {
  const lines = sentences
    .map(s => `${s.i}. ${s.text}\n   targets: ${s.targets.join(', ')}`)
    .join('\n')

  return `You are building a context-aware English-to-Bangla reading glossary for Bangladeshi learners (BCS / IELTS level).
For EVERY numbered sentence, return one entry for EVERY listed target word, giving the meaning of that word EXACTLY AS IT IS USED IN THAT SENTENCE.

Rules:
- "s": the sentence number.
- "w": the target word exactly as listed (lowercase).
- "l": its dictionary lemma, lowercase (e.g. "clamps" -> "clamp", "betokened" -> "betoken").
- "p": part of speech in this sentence: noun | verb | adjective | adverb | preposition | conjunction | pronoun | determiner | interjection.
- "b": natural, concise Bangla meaning for THIS sentence's sense only (1-4 words; at most two options separated by ", "). Prefer the figurative/idiomatic sense when the sentence uses it (e.g. "a flood of videos" -> "ঢল", "frivolous remark" -> "হালকা, চপল", "grave voice" -> "গম্ভীর"). Never write English sounds in Bangla script (no transliteration like "ক্ল্যাম্প") unless the word is a proper noun or a loanword normally used in Bangla.
- "gb": general/primary Bangla meaning of the lemma ONLY when "b" is a context-specific or figurative sense that differs from its usual meaning (e.g. for "Without, the night was cold": b="বাইরে", gb="ছাড়া"; for "flood of": b="ঢল", gb="বন্যা"). Omit "gb" when "b" is already the usual meaning.
- "d": short English definition of this sense (max 12 words).
- "syn": array of 1-3 common, learner-friendly English synonyms strictly matching THIS sentence's sense and POS (use [] for function words like prepositions/pronouns/conjunctions if none fit cleanly).
- "ant": array of 0-2 clear English antonyms strictly matching THIS sentence's sense (empty array [] if no clear opposite).
- If the target is part of a phrasal verb, idiom or fixed collocation IN THIS SENTENCE (e.g. "clamp down on", "break into" money, "a flood of", "head out"), also add "ph": the base form of the whole phrase (lowercase, lemmatized verb) and "pb": the Bangla meaning of the whole phrase in this sentence. Otherwise omit "ph" and "pb".

Return strictly valid JSON: {"items":[{"s":1,"w":"...","l":"...","p":"...","b":"...","gb":"...","d":"...","syn":["..."],"ant":["..."],"ph":"...","pb":"..."}]}

Sentences:
${lines}`
}

function normalizeItems(raw: unknown, sentences: SentenceInput[]): GlossaryItem[] {
  const list = raw && typeof raw === 'object' ? (raw as { items?: unknown }).items : null
  if (!Array.isArray(list)) return []
  const allowed = new Map<number, Set<string>>(sentences.map(s => [s.i, new Set(s.targets)]))
  const seen = new Set<string>()
  const out: GlossaryItem[] = []

  for (const entry of list as RawGlossaryItem[]) {
    const s = typeof entry?.s === 'number' ? entry.s : Number(entry?.s)
    const w = typeof entry?.w === 'string' ? entry.w.trim().toLowerCase() : ''
    const b = typeof entry?.b === 'string' ? entry.b.trim() : ''
    if (!allowed.get(s)?.has(w) || !b || !/[\u0980-\u09FF]/.test(b)) continue
    const key = `${s}:${w}`
    if (seen.has(key)) continue
    seen.add(key)

    const l = typeof entry.l === 'string' && /^[a-z][a-z'-]{0,40}$/.test(entry.l.trim().toLowerCase())
      ? entry.l.trim().toLowerCase()
      : w
    const p = typeof entry.p === 'string' && entry.p.trim() ? entry.p.trim().toLowerCase().slice(0, 20) : null
    const gbRaw = typeof entry.gb === 'string' ? entry.gb.trim() : ''
    const gb = gbRaw && gbRaw !== b && /[\u0980-\u09FF]/.test(gbRaw) ? gbRaw.slice(0, 80) : null
    const d = typeof entry.d === 'string' && entry.d.trim() ? entry.d.trim().slice(0, 160) : null
    const cleanWordList = (val: unknown, max: number): string[] | null => {
      if (!Array.isArray(val)) return null
      const cleaned = val
        .filter((x): x is string => typeof x === 'string')
        .map(x => x.trim().toLowerCase())
        .filter(x => /^[a-z][a-z' -]{1,32}$/.test(x) && x !== w && x !== l)
      const unique = Array.from(new Set(cleaned)).slice(0, max)
      return unique.length > 0 ? unique : null
    }
    const syn = cleanWordList(entry.syn, 3)
    const ant = cleanWordList(entry.ant, 2)
    const ph = typeof entry.ph === 'string' && /^[a-z][a-z' -]{2,40}$/.test(entry.ph.trim().toLowerCase())
      ? entry.ph.trim().toLowerCase()
      : null
    const pbRaw = typeof entry.pb === 'string' ? entry.pb.trim() : ''
    const pb = ph && pbRaw && /[\u0980-\u09FF]/.test(pbRaw) ? pbRaw.slice(0, 80) : null

    out.push({ s, w, l, p, b: b.slice(0, 80), gb, d, syn, ant, ph: pb ? ph : null, pb })
  }
  return out
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' })
    return
  }

  const geminiKey = process.env.GEMINI_API_KEY || ''
  if (!geminiKey) {
    sendJson(res, 503, { error: 'GEMINI_API_KEY is not configured on the server' })
    return
  }

  const authHeader = req.headers.authorization || ''
  if (!/^Bearer\s+\S+$/.test(authHeader)) {
    sendJson(res, 401, { error: 'Missing bearer token' })
    return
  }

  try {
    if (!(await isAdminRequest(authHeader))) {
      sendJson(res, 403, { error: 'Admin access required' })
      return
    }
  } catch {
    sendJson(res, 403, { error: 'Admin verification failed' })
    return
  }

  let sentences: SentenceInput[] | null = null
  try {
    sentences = parseSentences(await readJsonBody(req))
  } catch {
    sentences = null
  }
  if (!sentences) {
    sendJson(res, 400, { error: 'Invalid sentences payload' })
    return
  }

  const prompt = buildPrompt(sentences)
  let lastStatus = 0

  for (const modelId of ['gemini-flash-latest', 'gemini-flash-lite-latest'] as const) {
    try {
      const gRes = await fetchWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
        },
        45_000,
      )
      lastStatus = gRes.status
      if (!gRes.ok) continue
      const gJson = (await gRes.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
      }
      const txt = gJson?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || ''
      if (!txt) continue
      const items = normalizeItems(JSON.parse(txt), sentences)
      if (items.length === 0) continue
      sendJson(res, 200, { items, model: modelId })
      return
    } catch {
      // Try the next model
    }
  }

  sendJson(res, lastStatus === 429 ? 429 : 502, { error: 'Gemini could not build the glossary', status: lastStatus })
}
