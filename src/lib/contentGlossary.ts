import { supabase } from './supabase'
import {
  CONTRACTION_ENTRIES,
  isLikelyEnglishTransliteration,
  isValidBanglaMeaning,
  normalizeWordToken,
} from './lemmatize'
import type { PublishedContentBlock } from '../types/bookBlocks'

/**
 * Context-aware reading glossary: one Bangla meaning per (content, word, sentence).
 * Generated once per article/chapter by an admin, then read by every reader
 * (guests included) with zero external API calls per tap.
 */

export interface ContentGlossaryRow {
  content_key: string
  word: string
  lemma: string | null
  sentence_key: string
  sentence: string
  part_of_speech: string | null
  bangla_meaning: string
  general_bangla: string | null
  english_definition: string | null
  synonyms: string[] | null
  antonyms: string[] | null
  phrase: string | null
  phrase_bangla: string | null
}

interface SentenceUnit {
  i: number
  text: string
  key: string
  targets: string[]
}

interface ApiGlossaryItem {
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

export interface GlossaryPrewarmResult {
  totalSentences: number
  processedSentences: number
  savedRows: number
  failedChunks: number
  error: string | null
}

/** Function words whose meaning rarely depends on context; they stay on the shared dictionary. */
const GLOSSARY_SKIP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'nor', 'if', 'of', 'in', 'on', 'at', 'for',
  'with', 'from', 'as', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'it', 'its',
  'he', 'him', 'his', 'she', 'her', 'hers', 'they', 'them', 'their', 'theirs', 'we', 'us',
  'our', 'ours', 'you', 'your', 'yours', 'i', 'me', 'my', 'mine', 'this', 'that', 'these',
  'those', 'there', 'here', 'has', 'have', 'had', 'do', 'does', 'did', 'not', 'no', 'so',
  'than', 'then', 'which', 'who', 'whom', 'whose', 'what', 'when', 'where', 'why', 'how',
  'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might', 'must', 'into', 'onto',
  'up', 'down', 'out', 'off', 'very', 'just', 'also', 'too', 'to',
])

const MAX_SENTENCES_PER_CHUNK = 8
const MAX_TARGETS_PER_CHUNK = 70

/** Normalized, punctuation-free sentence prefix used as a stable matching key. */
export function normalizeSentenceKey(sentence: string): string {
  return sentence
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160)
}

function sentenceTokens(sentence: string): Set<string> {
  return new Set(normalizeSentenceKey(sentence).split(' ').filter(t => t.length > 1))
}

function stripInlineMarkup(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[\/?BOX[^\]]*\]/gi, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/==([^=]+)==/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
}

function splitSentences(paragraph: string): string[] {
  const clean = paragraph.replace(/\s+/g, ' ').trim()
  if (!clean) return []
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })
      return Array.from(segmenter.segment(clean), s => s.segment.trim()).filter(Boolean)
    } catch {
      // fall through to regex split
    }
  }
  return clean.split(/(?<=[.!?])\s+(?=[A-Z"'\u201C])/).map(s => s.trim()).filter(Boolean)
}

function extractTargets(sentence: string): string[] {
  const targets = new Set<string>()
  const re = /[A-Za-z][A-Za-z'\u2019-]*/g
  let m: RegExpExecArray | null
  let index = 0
  while ((m = re.exec(sentence)) !== null) {
    const raw = m[0]
    const isFirst = index === 0
    index += 1
    // Skip likely proper nouns (capitalized mid-sentence) — they stay on the dictionary path
    if (!isFirst && /^[A-Z]/.test(raw) && raw.slice(1) !== raw.slice(1).toUpperCase()) continue
    const norm = normalizeWordToken(raw)
    if (norm.length < 3 || GLOSSARY_SKIP_WORDS.has(norm) || CONTRACTION_ENTRIES[norm]) continue
    if (!/^[a-z][a-z'-]{0,40}$/.test(norm)) continue
    targets.add(norm)
  }
  return Array.from(targets).slice(0, 30)
}

/** Breaks content text (paragraphs separated by blank lines) into tappable sentence units. */
export function buildSentenceUnits(text: string): SentenceUnit[] {
  const paragraphs = stripInlineMarkup(text)
    .split(/\n\s*\n|\n/)
    .map(p => p.trim())
    .filter(Boolean)

  const seenKeys = new Set<string>()
  const units: SentenceUnit[] = []
  for (const para of paragraphs) {
    for (const sentence of splitSentences(para)) {
      const key = normalizeSentenceKey(sentence)
      if (!key || seenKeys.has(key)) continue
      const targets = extractTargets(sentence)
      if (targets.length === 0) continue
      seenKeys.add(key)
      units.push({ i: units.length + 1, text: sentence.slice(0, 600), key, targets })
    }
  }
  return units
}

function chunkUnits(units: SentenceUnit[]): SentenceUnit[][] {
  const chunks: SentenceUnit[][] = []
  let current: SentenceUnit[] = []
  let targetCount = 0
  for (const unit of units) {
    if (
      current.length > 0 &&
      (current.length >= MAX_SENTENCES_PER_CHUNK || targetCount + unit.targets.length > MAX_TARGETS_PER_CHUNK)
    ) {
      chunks.push(current)
      current = []
      targetCount = 0
    }
    current.push(unit)
    targetCount += unit.targets.length
  }
  if (current.length > 0) chunks.push(current)
  return chunks
}

async function requestGlossaryChunk(
  chunk: SentenceUnit[],
  accessToken: string,
  signal?: AbortSignal,
): Promise<{ items: ApiGlossaryItem[]; status: number; error: string | null }> {
  const res = await fetch('/api/glossary', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      sentences: chunk.map(u => ({ i: u.i, text: u.text, targets: u.targets })),
    }),
    signal,
  })
  const contentType = res.headers.get('content-type') || ''
  if (!contentType.includes('application/json')) {
    return { items: [], status: res.status, error: 'Glossary API unavailable (deploy to Vercel to use it)' }
  }
  const json = (await res.json()) as { items?: ApiGlossaryItem[]; error?: string }
  if (!res.ok) {
    return { items: [], status: res.status, error: json.error || `HTTP ${res.status}` }
  }
  return { items: Array.isArray(json.items) ? json.items : [], status: res.status, error: null }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** Extracts readable English text from compiled Book Studio blocks for glossary pre-warming. */
export function extractTextFromBookBlocks(
  chapterTitle: string,
  blocks: PublishedContentBlock[],
): string {
  const parts: string[] = chapterTitle ? [chapterTitle] : []
  for (const blk of blocks) {
    if (blk.type === 'heading' || blk.type === 'paragraph' || blk.type === 'quote') {
      parts.push(blk.text)
    } else if (blk.type === 'list') {
      parts.push(...blk.items)
    } else if (blk.type === 'box') {
      if (blk.title) parts.push(blk.title)
      parts.push(...blk.paragraphs)
    } else if (blk.type === 'figure' && blk.caption) {
      parts.push(blk.caption)
    } else if (blk.type === 'table') {
      if (blk.header) parts.push(...blk.header)
      for (const row of blk.rows) parts.push(...row)
    } else if (blk.type === 'visual') {
      if (blk.caption) parts.push(blk.caption)
      if (blk.keyTerms) parts.push(...blk.keyTerms)
    }
  }
  return parts.join('\n')
}

/**
 * Admin-only: generates the context glossary for one article/chapter via /api/glossary
 * (Gemini) and stores it in public.content_glossary. Already-processed sentences are
 * skipped unless `options.forceRefresh` is true.
 */
export async function prewarmContentGlossary(
  contentKey: string,
  text: string,
  onProgress?: (processedSentences: number, totalSentences: number, savedRows: number) => void,
  options?: { forceRefresh?: boolean; shouldAbort?: () => boolean; signal?: AbortSignal },
): Promise<GlossaryPrewarmResult> {
  const result: GlossaryPrewarmResult = {
    totalSentences: 0,
    processedSentences: 0,
    savedRows: 0,
    failedChunks: 0,
    error: null,
  }

  const { data: sessionData } = await supabase.auth.getSession()
  const accessToken = sessionData.session?.access_token
  if (!accessToken) {
    result.error = 'Admin login required'
    return result
  }

  const allUnits = buildSentenceUnits(text)
  let doneKeys = new Set<string>()
  if (!options?.forceRefresh) {
    const { data: existing } = await supabase
      .from('content_glossary')
      .select('sentence_key')
      .eq('content_key', contentKey)
      .limit(5000)
    doneKeys = new Set(
      ((existing ?? []) as Array<{ sentence_key: string }>).map(r => r.sentence_key),
    )
  }
  const units = allUnits.filter(u => !doneKeys.has(u.key))
  result.totalSentences = units.length
  onProgress?.(0, units.length, 0)
  if (units.length === 0) return result

  for (const chunk of chunkUnits(units)) {
    if (options?.shouldAbort?.() || options?.signal?.aborted) break

    let response = await requestGlossaryChunk(chunk, accessToken, options?.signal).catch(() => ({
      items: [] as ApiGlossaryItem[],
      status: 0,
      error: options?.signal?.aborted ? 'Aborted' : 'Network error',
    }))
    if (options?.shouldAbort?.() || options?.signal?.aborted) break
    if ((response.status === 429 || response.status === 502 || response.status === 503 || response.status === 504 || (response.status === 0 && response.error !== 'Aborted')) && !options?.shouldAbort?.() && !options?.signal?.aborted) {
      await sleep(response.status === 429 ? 8000 : 3500)
      if (options?.shouldAbort?.() || options?.signal?.aborted) break
      response = await requestGlossaryChunk(chunk, accessToken, options?.signal).catch(() => ({
        items: [] as ApiGlossaryItem[],
        status: 0,
        error: options?.signal?.aborted ? 'Aborted' : 'Network error',
      }))
    }
    if (options?.shouldAbort?.() || options?.signal?.aborted) break

    if (response.error) {
      result.failedChunks += 1
      result.error = response.error
      if (response.status === 401 || response.status === 403 || response.status === 404 || (response.status === 503 && /configured/i.test(response.error))) {
        break
      }
    } else {
      const byIndex = new Map(chunk.map(u => [u.i, u]))
      const rows: ContentGlossaryRow[] = []
      for (const item of response.items) {
        const unit = byIndex.get(item.s)
        if (!unit || !isValidBanglaMeaning(item.b, item.w)) continue
        if (isLikelyEnglishTransliteration(item.b, item.w)) continue
        const gb =
          item.gb && isValidBanglaMeaning(item.gb, item.w) && item.gb.trim() !== item.b.trim()
            ? item.gb.trim()
            : null
        rows.push({
          content_key: contentKey,
          word: item.w,
          lemma: item.l || item.w,
          sentence_key: unit.key,
          sentence: unit.text,
          part_of_speech: item.p,
          bangla_meaning: item.b,
          general_bangla: gb,
          english_definition: item.d,
          synonyms: Array.isArray(item.syn) && item.syn.length > 0 ? item.syn.slice(0, 3) : null,
          antonyms: Array.isArray(item.ant) && item.ant.length > 0 ? item.ant.slice(0, 2) : null,
          phrase: item.ph,
          phrase_bangla: item.pb,
        })
      }
      if (rows.length > 0) {
        const { error } = await supabase
          .from('content_glossary')
          .upsert(rows, { onConflict: 'content_key,word,sentence_key' })
        if (error) {
          result.failedChunks += 1
          result.error = error.message
        } else {
          result.savedRows += rows.length
        }
      }
    }

    result.processedSentences += chunk.length
    onProgress?.(result.processedSentences, result.totalSentences, result.savedRows)
    await sleep(1500)
  }

  return result
}

/**
 * Finds the glossary entry for a tapped word, choosing the row whose sentence
 * best matches the tapped sentence when the word occurs more than once.
 */
export async function lookupContentGlossary(
  contentKey: string,
  word: string,
  contextSentence?: string | null,
): Promise<ContentGlossaryRow | null> {
  const { data, error } = await supabase
    .from('content_glossary')
    .select(
      'content_key, word, lemma, sentence_key, sentence, part_of_speech, bangla_meaning, general_bangla, english_definition, synonyms, antonyms, phrase, phrase_bangla',
    )
    .eq('content_key', contentKey)
    .eq('word', word)
    .limit(20)
  if (error || !data || data.length === 0) return null
  const rows = data as ContentGlossaryRow[]
  if (rows.length === 1 || !contextSentence) return rows[0]

  const ctxKey = normalizeSentenceKey(contextSentence.replace(/\u2026/g, ' '))
  const exact = rows.find(r => ctxKey.includes(r.sentence_key.slice(0, 60)) || r.sentence_key.includes(ctxKey.slice(0, 60)))
  if (exact) return exact

  const ctxTokens = sentenceTokens(contextSentence)
  let best = rows[0]
  let bestScore = -1
  for (const row of rows) {
    const rowTokens = sentenceTokens(row.sentence)
    let overlap = 0
    for (const t of ctxTokens) if (rowTokens.has(t)) overlap += 1
    const score = overlap / Math.max(1, Math.min(ctxTokens.size, rowTokens.size))
    if (score > bestScore) {
      bestScore = score
      best = row
    }
  }
  return best
}
