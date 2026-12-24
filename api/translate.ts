import type { IncomingMessage, ServerResponse } from 'node:http'

interface MyMemoryMatch {
  segment?: unknown
  translation?: unknown
  match?: unknown
}

interface MyMemoryPayload {
  responseStatus?: unknown
  quotaFinished?: unknown
  responseData?: {
    translatedText?: unknown
  } | null
  matches?: unknown
}

interface DictionaryCacheRow {
  word?: string
  word_root?: string | null
  part_of_speech?: string | null
  bangla_meaning?: string | null
  synonyms?: string[] | null
  antonyms?: string[] | null
  example_en?: string | null
}

interface GeminiTranslateResult {
  word_root?: unknown
  part_of_speech?: unknown
  bangla_meaning?: unknown
  synonyms?: unknown
  antonyms?: unknown
  example_en?: unknown
}

const MYMEMORY_CONTACT_EMAIL = 'translate@englipro.app'

function isValidBanglaOutput(meaning: unknown, sourceWord: string): meaning is string {
  if (typeof meaning !== 'string') return false
  const trimmed = meaning.trim()
  if (!trimmed || /MYMEMORY WARNING/i.test(trimmed)) return false
  if (!/[\u0980-\u09FF]/.test(trimmed)) return false

  const latinWords = trimmed.match(/[A-Za-z]{2,}/g) ?? []
  if (latinWords.length > 0 && !/[\u0980-\u09FF]/.test(trimmed.replace(/[A-Za-z0-9\s.,;:'"!?()-]/g, ''))) {
    return false
  }
  const cleanSource = sourceWord.trim().toLowerCase()
  if (trimmed.toLowerCase() === cleanSource) return false

  if (/[।.!?]$/.test(trimmed)) return false
  const tokens = trimmed.split(/\s+/).filter(Boolean)
  if (tokens.length > 5 && !/[,/]/.test(trimmed)) return false

  return true
}

const BN_CONSONANT_MAP: Record<string, string> = {
  'ক': 'k', 'খ': 'k',
  'গ': 'g', 'ঘ': 'g',
  'ঙ': 'n', 'ং': 'n',
  'চ': 'c', 'ছ': 'c',
  'জ': 'j', 'ঝ': 'j', 'য': 'j', 'য়': 'y', '\u09DF': 'y',
  'ট': 't', 'ঠ': 't', 'ত': 't', 'থ': 't', 'ৎ': 't',
  'ড': 'd', 'ঢ': 'd', 'দ': 'd', 'ধ': 'd', 'ড়': 'r', '\u09DC': 'r', 'ঢ়': 'r', '\u09DD': 'r',
  'ণ': 'n', 'ন': 'n',
  'প': 'p', 'ফ': 'p',
  'ব': 'b', 'ভ': 'b',
  'ম': 'm',
  'র': 'r',
  'ল': 'l',
  'শ': 's', 'ষ': 's', 'স': 's',
  'হ': 'h',
}

function normalizeBanglaSkeleton(text: string): string {
  const prepped = text.normalize('NFC').replace(/\u09CD\u09AF/g, '')
  let out = ''
  for (const ch of prepped) {
    const mapped = BN_CONSONANT_MAP[ch]
    if (mapped && out[out.length - 1] !== mapped) out += mapped
  }
  return out
}

function normalizeEnglishSkeleton(word: string): string {
  const cleaned = word
    .trim()
    .toLowerCase()
    .replace(/ph/g, 'p')
    .replace(/tch/g, 'c')
    .replace(/ch/g, 'c')
    .replace(/sh/g, 's')
    .replace(/th/g, 't')
    .replace(/qu/g, 'k')
    .replace(/ck/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/[fv]/g, m => (m === 'f' ? 'p' : 'b'))
    .replace(/z/g, 's')
    .replace(/[aeiouwy'-]/g, '')

  let out = ''
  for (const ch of cleaned) {
    if (/[a-z]/.test(ch) && out[out.length - 1] !== ch) out += ch
  }
  return out
}

function isLikelyEnglishTransliteration(banglaText: string, englishWord: string): boolean {
  const firstSegment = banglaText.split(/[,;/()]/)[0]?.trim() || ''
  if (!firstSegment || /\s/.test(firstSegment)) return false
  const bnSkel = normalizeBanglaSkeleton(firstSegment)
  const enBase = englishWord.trim().toLowerCase().replace(/s$/, '')
  const enSkel = normalizeEnglishSkeleton(enBase)
  const enFullSkel = normalizeEnglishSkeleton(englishWord)
  if (bnSkel.length < 2 || enSkel.length < 2) return false
  return bnSkel === enSkel || bnSkel === enFullSkel
}

function extractMyMemoryBangla(payload: MyMemoryPayload | null, queryWord: string, targetWord: string): string | null {
  if (!payload || payload.quotaFinished === true) return null
  const topText = typeof payload.responseData?.translatedText === 'string'
    ? payload.responseData.translatedText.trim()
    : ''
  const topValid = payload.responseStatus === 200 && isValidBanglaOutput(topText, targetWord)
  const topTranslit = topValid && isLikelyEnglishTransliteration(topText, targetWord)

  if (topValid && !topTranslit) {
    return topText
  }

  if (Array.isArray(payload.matches)) {
    const normalizedQuery = queryWord.trim().toLowerCase()
    for (const raw of payload.matches as MyMemoryMatch[]) {
      const seg = typeof raw?.segment === 'string' ? raw.segment.trim().toLowerCase() : ''
      const trans = typeof raw?.translation === 'string' ? raw.translation.trim() : ''
      const score = Number(raw?.match ?? 0)
      if (
        seg === normalizedQuery &&
        score >= 0.75 &&
        isValidBanglaOutput(trans, targetWord) &&
        !isLikelyEnglishTransliteration(trans, targetWord)
      ) {
        return trans
      }
    }
  }
  return topValid ? topText : null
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

function sendJson(res: ServerResponse, statusCode: number, body: Record<string, unknown>, cacheControl: string): void {
  res.statusCode = statusCode
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', cacheControl)
  res.end(JSON.stringify(body))
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer)
    total += buf.length
    if (total > 8_000) throw new Error('Body too large')
    chunks.push(buf)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  return raw ? JSON.parse(raw) : null
}

async function handleContextWordPost(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const geminiKey = process.env.GEMINI_API_KEY || ''
  if (!geminiKey) {
    sendJson(res, 503, { error: 'GEMINI_API_KEY not configured' }, 'no-store')
    return
  }
  const authHeader = req.headers.authorization || ''
  if (!/^Bearer\s+\S+$/.test(authHeader)) {
    sendJson(res, 401, { error: 'Missing bearer token' }, 'no-store')
    return
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
  if (!supabaseUrl || !anonKey) {
    sendJson(res, 500, { error: 'Supabase not configured' }, 'no-store')
    return
  }
  const userRes = await fetchWithTimeout(
    `${supabaseUrl}/auth/v1/user`,
    { headers: { apikey: anonKey, Authorization: authHeader } },
    3500,
  ).catch(() => null)
  if (!userRes?.ok) {
    sendJson(res, 401, { error: 'Unauthorized' }, 'no-store')
    return
  }

  let parsedBody: { word?: unknown; sentence?: unknown } | null = null
  try {
    parsedBody = (await readJsonBody(req)) as { word?: unknown; sentence?: unknown } | null
  } catch {
    parsedBody = null
  }
  const word = typeof parsedBody?.word === 'string' ? parsedBody.word.trim() : ''
  const sentence = typeof parsedBody?.sentence === 'string' ? parsedBody.sentence.trim().slice(0, 600) : ''
  if (!word || word.length > 60 || !sentence) {
    sendJson(res, 400, { error: 'Missing word or sentence' }, 'no-store')
    return
  }

  const ctxPrompt = `Analyze the English word "${word}" strictly as it is used in this exact sentence:
"${sentence}"

Rules:
- "lemma": base dictionary headword (e.g. "contain" for "contained").
- "form": the exact word form as tapped ("${word}").
- "pos": part of speech in THIS sentence ("noun" | "verb" | "adjective" | "adverb" | "preposition" | "conjunction" | "pronoun" | "determiner").
- "bangla_meaning_for_this_sentence": accurate, natural Bangla meaning for THIS sentence's specific sense ONLY (concise, e.g. for "Without, the night was cold" -> "বাইরে").
- "bangla_other_senses": 1-3 other common Bangla meanings of the lemma (e.g. ["ছাড়া"] if different, empty array if none).
- "english_definition": concise English definition for THIS sentence's sense.
- "synonyms": max 3 common, exam-relevant English synonyms strictly for THIS sentence's sense.
- "antonyms": max 2 clear English antonyms strictly for THIS sentence's sense ONLY if genuinely confident; otherwise [].
- "collocations": array starting with the exact 2-4 word phrase from this sentence containing "${word}", followed by up to 2 real common collocations of the lemma.

Return strictly valid JSON:
{"lemma":"...","form":"...","pos":"...","bangla_meaning_for_this_sentence":"...","bangla_other_senses":["..."],"english_definition":"...","synonyms":["..."],"antonyms":["..."],"collocations":["..."]}`

  for (const modelId of ['gemini-flash-latest', 'gemini-flash-lite-latest'] as const) {
    try {
      const gRes = await fetchWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: ctxPrompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
        },
        12_000,
      )
      if (!gRes.ok) continue
      const gJson = (await gRes.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
      }
      const txt = gJson?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || ''
      if (!txt) continue
      const parsed = JSON.parse(txt) as Record<string, unknown>
      sendJson(res, 200, parsed, 'no-store')
      return
    } catch {
      // Try next Gemini model
    }
  }
  sendJson(res, 502, { error: 'Gemini busy' }, 'no-store')
}

/**
 * Serverless public translation fallback for guest lookups when the client's
 * browser IP hits MyMemory quota or MyMemory returns an untranslated token.
 */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === 'POST') {
    await handleContextWordPost(req, res)
    return
  }
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' }, 'no-store')
    return
  }

  const reqUrl = new URL(req.url || '/', 'http://localhost')
  const rawWord = (reqUrl.searchParams.get('word') || '').trim().toLowerCase()
  const rawCandidates = (reqUrl.searchParams.get('candidates') || '').trim().toLowerCase()

  const validToken = /^[a-z][a-z'-]{0,48}$/
  if (!validToken.test(rawWord)) {
    sendJson(res, 400, { error: 'Invalid word parameter' }, 'no-store')
    return
  }

  const candidateList = Array.from(
    new Set(
      [rawWord, ...rawCandidates.split(',').map(c => c.trim())]
        .filter(c => validToken.test(c)),
    ),
  ).slice(0, 4)

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || ''
  const supabaseReadKey = serviceRoleKey || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''

  // 1. Check shared dictionary first
  if (supabaseUrl && supabaseReadKey) {
    try {
      const inList = candidateList.join(',')
      const dbRes = await fetchWithTimeout(
        `${supabaseUrl}/rest/v1/dictionary?select=word,word_root,part_of_speech,bangla_meaning,synonyms,antonyms,example_en&or=(word.in.(${inList}),word_root.in.(${inList}))&limit=5`,
        {
          headers: {
            apikey: supabaseReadKey,
            Authorization: `Bearer ${supabaseReadKey}`,
          },
        },
        2500,
      )
      if (dbRes.ok) {
        const rows = (await dbRes.json()) as DictionaryCacheRow[]
        const matched = candidateList
          .map(cand => rows.find(r => r.word?.toLowerCase() === cand || r.word_root?.toLowerCase() === cand))
          .find((r): r is DictionaryCacheRow => Boolean(r && isValidBanglaOutput(r.bangla_meaning, rawWord)))
        if (matched && isValidBanglaOutput(matched.bangla_meaning, rawWord)) {
          sendJson(
            res,
            200,
            {
              word: matched.word || rawWord,
              word_root: matched.word_root || matched.word || rawWord,
              part_of_speech: matched.part_of_speech || 'word',
              bangla_meaning: matched.bangla_meaning.trim(),
              synonyms: Array.isArray(matched.synonyms) ? matched.synonyms.slice(0, 4) : null,
              antonyms: Array.isArray(matched.antonyms) ? matched.antonyms.slice(0, 4) : null,
              example_en: matched.example_en || null,
              source: 'dictionary',
            },
            'public, s-maxage=86400, stale-while-revalidate=604800',
          )
          return
        }
      }
    } catch {
      // Non-fatal DB check failure; fall through to external fallback
    }
  }

  // 2. Try MyMemory from Vercel server IP across candidate lemmas
  let resolvedWord = rawWord
  let banglaMeaning: string | null = null
  let translitFallback: string | null = null
  let partOfSpeech: string | null = null
  let synonyms: string[] | null = null
  let antonyms: string[] | null = null
  let exampleEn: string | null = null
  let source = 'mymemory-server'

  for (const cand of candidateList) {
    try {
      const mmRes = await fetchWithTimeout(
        `https://api.mymemory.translated.net/get?q=${encodeURIComponent(cand)}&langpair=en|bn&de=${encodeURIComponent(MYMEMORY_CONTACT_EMAIL)}`,
        {},
        3200,
      )
      if (mmRes.ok) {
        const mmJson = (await mmRes.json()) as MyMemoryPayload
        const extracted = extractMyMemoryBangla(mmJson, cand, rawWord)
        if (extracted) {
          if (!isLikelyEnglishTransliteration(extracted, rawWord)) {
            resolvedWord = cand
            banglaMeaning = extracted
            break
          }
          if (!translitFallback) {
            resolvedWord = cand
            translitFallback = extracted
          }
        }
      }
    } catch {
      // Try next candidate
    }
  }

  // 3. Optional Gemini Flash fallback (gemini-flash-latest -> gemini-flash-lite-latest) when configured on Vercel
  const geminiKey = process.env.GEMINI_API_KEY || ''
  if (!banglaMeaning && geminiKey) {
    const prompt = `Give the concise dictionary entry in JSON for the English word "${rawWord}" for Bangladeshi learners:
{"word_root":"base lemma lowercase","part_of_speech":"noun|verb|adjective|adverb|preposition","bangla_meaning":"1-3 concise natural Bangla meanings separated by comma (avoid phonetic transliteration)","synonyms":["up to 3 common synonyms"],"antonyms":["up to 2 clear antonyms if any"],"example_en":"one short natural sentence"}`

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
          4000,
        )
        if (!gRes.ok) continue
        const gJson = (await gRes.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>
        }
        const txt = gJson?.candidates?.[0]?.content?.parts?.[0]?.text
        if (!txt) continue
        const parsed = JSON.parse(txt) as GeminiTranslateResult
        if (isValidBanglaOutput(parsed.bangla_meaning, rawWord)) {
          banglaMeaning = parsed.bangla_meaning.trim()
          if (typeof parsed.word_root === 'string' && validToken.test(parsed.word_root.trim().toLowerCase())) {
            resolvedWord = parsed.word_root.trim().toLowerCase()
          }
          if (typeof parsed.part_of_speech === 'string' && parsed.part_of_speech.trim()) {
            partOfSpeech = parsed.part_of_speech.trim().toLowerCase()
          }
          if (Array.isArray(parsed.synonyms)) {
            const syns = parsed.synonyms.filter((s): s is string => typeof s === 'string').slice(0, 4)
            if (syns.length > 0) synonyms = syns
          }
          if (Array.isArray(parsed.antonyms)) {
            const ants = parsed.antonyms.filter((s): s is string => typeof s === 'string').slice(0, 4)
            if (ants.length > 0) antonyms = ants
          }
          if (typeof parsed.example_en === 'string' && parsed.example_en.trim()) {
            exampleEn = parsed.example_en.trim()
          }
          source = modelId === 'gemini-flash-latest' ? 'gemini-flash' : 'gemini-lite'
          break
        }
      } catch {
        // Try next Gemini model
      }
    }
  }

  let isTransliteration = false
  if (!banglaMeaning && translitFallback) {
    banglaMeaning = translitFallback
    isTransliteration = true
  } else if (banglaMeaning && isLikelyEnglishTransliteration(banglaMeaning, rawWord)) {
    isTransliteration = true
  }

  if (!banglaMeaning) {
    sendJson(res, 404, { error: 'Translation unavailable', word: rawWord }, 'no-store')
    return
  }

  // 4. Auto-seed into shared Supabase dictionary when service role key is configured (skip pure transliterations)
  if (supabaseUrl && serviceRoleKey && !isTransliteration) {
    void fetchWithTimeout(
      `${supabaseUrl}/rest/v1/dictionary?on_conflict=word`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          Prefer: 'resolution=ignore-duplicates,return=minimal',
        },
        body: JSON.stringify({
          word: resolvedWord,
          word_root: resolvedWord,
          part_of_speech: partOfSpeech || 'word',
          difficulty: 'bcs',
          bangla_meaning: banglaMeaning,
          synonyms,
          antonyms,
          example_en: exampleEn,
          topic: 'general',
        }),
      },
      2500,
    ).catch(() => {
      // Non-blocking cache write
    })
  }

  sendJson(
    res,
    200,
    {
      word: resolvedWord,
      word_root: resolvedWord,
      part_of_speech: partOfSpeech || 'word',
      bangla_meaning: banglaMeaning,
      synonyms,
      antonyms,
      example_en: exampleEn,
      source,
      is_transliteration: isTransliteration,
    },
    'public, s-maxage=86400, stale-while-revalidate=604800',
  )
}
