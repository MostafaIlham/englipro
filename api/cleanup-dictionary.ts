import type { IncomingMessage, ServerResponse } from 'node:http'

/**
 * Admin-only serverless endpoint to audit and repair batches of existing
 * `public.dictionary` rows using Gemini.
 *
 * POST /api/cleanup-dictionary
 * Authorization: Bearer <admin supabase access token>
 * Body: { rows: [{ id, word, word_root, part_of_speech, bangla_meaning, synonyms, antonyms }] }
 * Returns: { fixes: CleanupFix[] }
 */

interface DictionaryAuditInput {
  id: string
  word: string
  word_root: string | null
  part_of_speech: string | null
  bangla_meaning: string
  synonyms: string[] | null
  antonyms: string[] | null
}

interface RawCleanupFix {
  word?: unknown
  word_root?: unknown
  part_of_speech?: unknown
  bangla_meaning?: unknown
  synonyms?: unknown
  antonyms?: unknown
}

export interface CleanupFix {
  id: string
  word: string
  word_root: string
  part_of_speech: string
  bangla_meaning: string
  synonyms: string[] | null
  antonyms: string[] | null
}

const MAX_ROWS_PER_BATCH = 25
const MAX_BODY_BYTES = 45_000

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

  const adminRes = await fetchWithTimeout(
    `${supabaseUrl}/rest/v1/admin_users?select=user_id&user_id=eq.${user.id}`,
    { headers: { apikey: anonKey, Authorization: authHeader } },
    4000,
  )
  if (!adminRes.ok) return false
  const rows = (await adminRes.json()) as unknown[]
  return Array.isArray(rows) && rows.length > 0
}

function parseRows(body: unknown): DictionaryAuditInput[] | null {
  if (!body || typeof body !== 'object') return null
  const list = (body as { rows?: unknown }).rows
  if (!Array.isArray(list) || list.length === 0 || list.length > MAX_ROWS_PER_BATCH) return null

  const out: DictionaryAuditInput[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') return null
    const r = item as Record<string, unknown>
    if (typeof r.id !== 'string' || typeof r.word !== 'string' || typeof r.bangla_meaning !== 'string') {
      return null
    }
    out.push({
      id: r.id,
      word: r.word.trim().toLowerCase(),
      word_root: typeof r.word_root === 'string' ? r.word_root.trim().toLowerCase() : null,
      part_of_speech: typeof r.part_of_speech === 'string' ? r.part_of_speech.trim().toLowerCase() : null,
      bangla_meaning: r.bangla_meaning.trim().slice(0, 140),
      synonyms: Array.isArray(r.synonyms)
        ? r.synonyms.filter((s): s is string => typeof s === 'string').slice(0, 4)
        : null,
      antonyms: Array.isArray(r.antonyms)
        ? r.antonyms.filter((s): s is string => typeof s === 'string').slice(0, 4)
        : null,
    })
  }
  return out
}

function buildAuditPrompt(rows: DictionaryAuditInput[]): string {
  const formatted = rows
    .map(
      r =>
        `- word="${r.word}" | root="${r.word_root || ''}" | pos="${r.part_of_speech || ''}" | bn="${r.bangla_meaning}" | syn=${JSON.stringify(r.synonyms || [])}`,
    )
    .join('\n')

  return `Audit these English-to-Bangla dictionary rows for Bangladeshi learners.
Fix ONLY rows that have any error:
1. Wrong or polluted Bangla meaning (e.g. meaning belongs to a completely different word like "too" -> "নেওয়া হয়েছে", typos like "পরিিত্যক্ত", or pure English transliteration like "ক্ল্যাম্প" when real Bangla exists).
2. Wrong part_of_speech (e.g. "the" marked "adjective", "brightly" marked "adjective", "was"/"were" marked "word"). Use one of: noun, verb, adjective, adverb, preposition, conjunction, pronoun, determiner, interjection.
3. Wrong word_root (e.g. "passages" having root "pass" instead of "passage"; keep true base lemma lowercase).
4. Polluted or nonsense synonyms (e.g. "who" having "World Health Organization", chemistry fragments, multi-word definitions, or rare archaic words). Replace with 1-3 simple common English synonyms, or [] for function words (pronouns, prepositions, determiners, auxiliary verbs).

If a row is ALREADY accurate and clean, DO NOT include it in "fixes".
Return strictly valid JSON:
{"fixes":[{"word":"...","word_root":"...","part_of_speech":"...","bangla_meaning":"...","synonyms":["..."],"antonyms":["..."]}]}

Rows:
${formatted}`
}

function normalizeFixes(raw: unknown, inputs: DictionaryAuditInput[]): CleanupFix[] {
  const list = raw && typeof raw === 'object' ? (raw as { fixes?: unknown }).fixes : null
  if (!Array.isArray(list)) return []
  const byWord = new Map(inputs.map(r => [r.word, r]))
  const out: CleanupFix[] = []
  const seen = new Set<string>()

  const cleanWordList = (val: unknown, word: string, root: string, max: number): string[] | null => {
    if (!Array.isArray(val)) return null
    const cleaned = val
      .filter((x): x is string => typeof x === 'string')
      .map(x => x.trim().toLowerCase())
      .filter(x => /^[a-z][a-z' -]{1,28}$/.test(x) && x !== word && x !== root)
    const unique = Array.from(new Set(cleaned)).slice(0, max)
    return unique.length > 0 ? unique : null
  }

  for (const item of list as RawCleanupFix[]) {
    const w = typeof item?.word === 'string' ? item.word.trim().toLowerCase() : ''
    const orig = byWord.get(w)
    if (!orig || seen.has(w)) continue

    const bn = typeof item.bangla_meaning === 'string' ? item.bangla_meaning.trim() : ''
    if (!bn || !/[\u0980-\u09FF]/.test(bn)) continue

    const root =
      typeof item.word_root === 'string' && /^[a-z][a-z'-]{0,40}$/.test(item.word_root.trim().toLowerCase())
        ? item.word_root.trim().toLowerCase()
        : orig.word_root || w
    const pos =
      typeof item.part_of_speech === 'string' && item.part_of_speech.trim()
        ? item.part_of_speech.trim().toLowerCase().slice(0, 20)
        : orig.part_of_speech || 'word'

    seen.add(w)
    out.push({
      id: orig.id,
      word: w,
      word_root: root,
      part_of_speech: pos,
      bangla_meaning: bn.slice(0, 120),
      synonyms: cleanWordList(item.synonyms, w, root, 3),
      antonyms: cleanWordList(item.antonyms, w, root, 2),
    })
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

  let rows: DictionaryAuditInput[] | null = null
  try {
    rows = parseRows(await readJsonBody(req))
  } catch {
    rows = null
  }
  if (!rows) {
    sendJson(res, 400, { error: 'Invalid rows payload' })
    return
  }

  const prompt = buildAuditPrompt(rows)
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
      const fixes = normalizeFixes(JSON.parse(txt), rows)
      sendJson(res, 200, { fixes, model: modelId })
      return
    } catch {
      // Try next Gemini model
    }
  }

  sendJson(res, lastStatus === 429 ? 429 : 502, { error: 'Gemini dictionary audit failed', status: lastStatus })
}
