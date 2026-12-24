import { supabase } from './supabase'
import { isLikelyEnglishTransliteration, isValidMachineBanglaMeaning } from './lemmatize'

export interface DictionaryCleanupRow {
  id: string
  word: string
  word_root: string | null
  part_of_speech: string | null
  bangla_meaning: string
  synonyms: string[] | null
  antonyms: string[] | null
}

interface CleanupFixItem {
  id: string
  word: string
  word_root: string
  part_of_speech: string
  bangla_meaning: string
  synonyms: string[] | null
  antonyms: string[] | null
}

export interface DictionaryCleanupProgress {
  scannedRows: number
  flaggedRows: number
  processedRows: number
  fixedRows: number
}

export interface DictionaryCleanupResult extends DictionaryCleanupProgress {
  error: string | null
}

function hasSuspiciousSynList(list: string[] | null | undefined): boolean {
  if (!Array.isArray(list) || list.length === 0) return false
  return list.some(
    s =>
      typeof s !== 'string' ||
      s.trim().length === 0 ||
      s.trim().length > 22 ||
      /[A-Z]/.test(s) ||
      /\d/.test(s) ||
      s.trim().split(/\s+/).length > 2,
  )
}

/** Fast client-side heuristic to spot likely polluted, misaligned, or mis-tagged rows. */
export function isSuspiciousDictionaryRow(row: DictionaryCleanupRow): boolean {
  const word = (row.word || '').trim().toLowerCase()
  const root = (row.word_root || '').trim().toLowerCase()
  const pos = (row.part_of_speech || '').trim().toLowerCase()
  const bn = (row.bangla_meaning || '').trim()

  if (!word || !bn) return true
  if (!isValidMachineBanglaMeaning(bn, word)) return true
  if (isLikelyEnglishTransliteration(bn, word)) return true
  if (!pos || pos === 'word') return true
  if (word.endsWith('ly') && pos === 'adjective') return true
  if (root && root !== word) return true
  if (hasSuspiciousSynList(row.synonyms) || hasSuspiciousSynList(row.antonyms)) return true
  return false
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

async function requestCleanupBatch(
  rows: DictionaryCleanupRow[],
  accessToken: string,
  signal?: AbortSignal,
): Promise<{ fixes: CleanupFixItem[]; status: number; error: string | null }> {
  const res = await fetch('/api/cleanup-dictionary', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ rows }),
    signal,
  })
  const ct = res.headers.get('content-type') || ''
  if (!ct.includes('application/json')) {
    return { fixes: [], status: res.status, error: 'Cleanup API unavailable (deploy to Vercel)' }
  }
  const json = (await res.json()) as { fixes?: CleanupFixItem[]; error?: string }
  if (!res.ok) {
    return { fixes: [], status: res.status, error: json.error || `HTTP ${res.status}` }
  }
  return { fixes: Array.isArray(json.fixes) ? json.fixes : [], status: res.status, error: null }
}

/**
 * Audits `public.dictionary` rows via `/api/cleanup-dictionary` (Gemini) and
 * updates broken meanings, POS tags, word_root, and synonyms in place.
 */
export async function runDictionaryCleanup(
  options: {
    mode: 'suspicious' | 'all'
    onProgress?: (p: DictionaryCleanupProgress) => void
    signal?: AbortSignal
  },
): Promise<DictionaryCleanupResult> {
  const progress: DictionaryCleanupProgress = {
    scannedRows: 0,
    flaggedRows: 0,
    processedRows: 0,
    fixedRows: 0,
  }

  const { data: sessionData } = await supabase.auth.getSession()
  const accessToken = sessionData.session?.access_token
  if (!accessToken) return { ...progress, error: 'Admin login required' }

  // 1. Load all dictionary rows (1,000 per page)
  const allRows: DictionaryCleanupRow[] = []
  for (let offset = 0; offset < 20_000; offset += 1000) {
    if (options.signal?.aborted) break
    const { data, error } = await supabase
      .from('dictionary')
      .select('id, word, word_root, part_of_speech, bangla_meaning, synonyms, antonyms')
      .order('word', { ascending: true })
      .range(offset, offset + 999)
    if (error) return { ...progress, error: error.message }
    const page = (data ?? []) as DictionaryCleanupRow[]
    allRows.push(...page)
    progress.scannedRows = allRows.length
    options.onProgress?.({ ...progress })
    if (page.length < 1000) break
  }

  const targetRows =
    options.mode === 'all' ? allRows : allRows.filter(isSuspiciousDictionaryRow)
  progress.flaggedRows = targetRows.length
  options.onProgress?.({ ...progress })
  if (targetRows.length === 0) return { ...progress, error: null }

  // 2. Audit in 25-row batches
  const BATCH_SIZE = 25
  let lastError: string | null = null

  for (let i = 0; i < targetRows.length; i += BATCH_SIZE) {
    if (options.signal?.aborted) break
    const batch = targetRows.slice(i, i + BATCH_SIZE)

    let resp = await requestCleanupBatch(batch, accessToken, options.signal).catch(() => ({
      fixes: [] as CleanupFixItem[],
      status: 0,
      error: options.signal?.aborted ? 'Aborted' : 'Network error',
    }))
    if (options.signal?.aborted) break

    if (
      resp.status === 429 ||
      resp.status === 502 ||
      resp.status === 503 ||
      resp.status === 504 ||
      (resp.status === 0 && resp.error !== 'Aborted')
    ) {
      await sleep(resp.status === 429 ? 8000 : 3500)
      if (options.signal?.aborted) break
      resp = await requestCleanupBatch(batch, accessToken, options.signal).catch(() => ({
        fixes: [] as CleanupFixItem[],
        status: 0,
        error: options.signal?.aborted ? 'Aborted' : 'Network error',
      }))
    }
    if (options.signal?.aborted) break

    if (resp.error) {
      lastError = resp.error
      if (resp.status === 401 || resp.status === 403 || resp.status === 404 || (resp.status === 503 && /configured/i.test(resp.error))) {
        return { ...progress, error: resp.error }
      }
    } else if (resp.fixes.length > 0) {
      const { error: updateErr } = await supabase
        .from('dictionary')
        .upsert(
          resp.fixes.map(f => ({
            id: f.id,
            word: f.word,
            word_root: f.word_root,
            part_of_speech: f.part_of_speech,
            bangla_meaning: f.bangla_meaning,
            synonyms: f.synonyms,
            antonyms: f.antonyms,
          })),
          { onConflict: 'id' },
        )
      if (updateErr) {
        lastError = updateErr.message
      } else {
        progress.fixedRows += resp.fixes.length
      }
    }

    progress.processedRows += batch.length
    options.onProgress?.({ ...progress })
    await sleep(1200)
  }

  return { ...progress, error: lastError }
}
