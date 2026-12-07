import { supabase } from './supabase'
import {
  CONTRACTION_ENTRIES,
  getLemmaCandidates,
  isValidBanglaMeaning,
  normalizeWordToken,
  shouldSkipLookupToken,
} from './lemmatize'

const STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'with', 'this', 'from', 'are', 'was', 'were',
  'been', 'being', 'have', 'has', 'had', 'not', 'but', 'his', 'her', 'she',
  'they', 'them', 'their', 'you', 'your', 'its', 'can', 'will', 'would',
  'could', 'should', 'into', 'onto', 'about', 'more', 'than', 'then', 'also',
  'only', 'very', 'some', 'such', 'what', 'when', 'where', 'which', 'who',
  'whom', 'whose', 'how', 'all', 'any', 'one', 'two', 'out', 'off', 'over',
  'under', 'after', 'before', 'between', 'through', 'during', 'while',
  'because', 'though', 'although', 'however', 'since', 'until', 'there',
  'here', 'these', 'those', 'other', 'each', 'many', 'most', 'much',
])

interface AiVocabWord {
  word?: string
  word_root?: string
  phonetic?: string | null
  part_of_speech?: string | null
  bangla_meaning?: string | null
  synonyms?: string[] | null
  antonyms?: string[] | null
  example_en?: string | null
  example_bn?: string | null
}

/**
 * Extracts unique candidate words/lemmas from an English article or book chapter.
 */
export function extractUniqueContentWords(text: string): string[] {
  const cleaned = text
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[\/?BOX[^\]]*\]/gi, ' ')
    .replace(/[*=]/g, ' ')

  const rawTokens = cleaned.match(/[a-zA-Z'\u2018\u2019-]+/g) || []
  const unique = new Set<string>()

  for (const raw of rawTokens) {
    if (shouldSkipLookupToken(raw)) continue
    const norm = normalizeWordToken(raw)
    if (norm.length < 3) continue
    if (STOPWORDS.has(norm) || CONTRACTION_ENTRIES[norm]) continue
    if (norm.includes('-')) continue

    const candidates = getLemmaCandidates(norm)
    const primary = candidates[1] || candidates[0] || norm
    if (primary.length >= 3 && !STOPWORDS.has(primary)) {
      unique.add(primary)
    } else {
      unique.add(norm)
    }
  }

  return Array.from(unique)
}

/**
 * Finds words in `text` that are missing from Supabase `dictionary`,
 * translates them in 40-word batches via `ai-import-article` (mode: ielts_vocab),
 * validates Bengali output, and saves them into `dictionary`.
 */
export async function prewarmArticleVocabulary(
  text: string,
  onProgress?: (processed: number, totalMissing: number, added: number) => void,
): Promise<{ totalMissing: number; addedCount: number }> {
  const words = extractUniqueContentWords(text)
  if (words.length === 0) return { totalMissing: 0, addedCount: 0 }

  // 1. Check which words already exist in Supabase dictionary
  const existingSet = new Set<string>()
  const CHECK_CHUNK = 120
  for (let i = 0; i < words.length; i += CHECK_CHUNK) {
    const chunk = words.slice(i, i + CHECK_CHUNK)
    const { data } = await supabase
      .from('dictionary')
      .select('word, word_root')
      .or(`word.in.(${chunk.join(',')}),word_root.in.(${chunk.join(',')})`)
    for (const row of (data ?? []) as Array<{ word?: string; word_root?: string }>) {
      if (row.word) existingSet.add(row.word.toLowerCase())
      if (row.word_root) existingSet.add(row.word_root.toLowerCase())
    }
  }

  const missing = words.filter(w => !existingSet.has(w))
  if (missing.length === 0) {
    onProgress?.(0, 0, 0)
    return { totalMissing: 0, addedCount: 0 }
  }

  // 2. Batch-translate missing words via existing admin edge function (40 words/batch)
  const BATCH_SIZE = 40
  let processed = 0
  let addedCount = 0

  for (let i = 0; i < missing.length; i += BATCH_SIZE) {
    const batch = missing.slice(i, i + BATCH_SIZE)
    try {
      const { data, error } = await supabase.functions.invoke('ai-import-article', {
        body: {
          mode: 'ielts_vocab',
          filterMode: 'all',
          rawText: batch.join(', '),
        },
      })
      if (!error && data && Array.isArray((data as { words?: AiVocabWord[] }).words)) {
        const aiWords = (data as { words: AiVocabWord[] }).words
        const validRows = aiWords
          .filter(
            item =>
              item.word &&
              isValidBanglaMeaning(item.bangla_meaning, item.word),
          )
          .map(item => {
            const w = item.word!.trim().toLowerCase()
            const root = (item.word_root || w).trim().toLowerCase()
            return {
              word: w,
              word_root: root,
              phonetic: item.phonetic?.trim() || null,
              part_of_speech: item.part_of_speech?.trim().toLowerCase() || 'word',
              difficulty: 'bcs',
              bangla_meaning: item.bangla_meaning!.trim(),
              synonyms: Array.isArray(item.synonyms) ? item.synonyms.slice(0, 4) : null,
              antonyms: Array.isArray(item.antonyms) ? item.antonyms.slice(0, 4) : null,
              example_en: item.example_en?.trim() || null,
              example_bn: item.example_bn?.trim() || null,
              topic: 'general',
            }
          })

        if (validRows.length > 0) {
          const { error: upsertErr } = await supabase
            .from('dictionary')
            .upsert(validRows, { onConflict: 'word', ignoreDuplicates: true })
          if (!upsertErr) {
            addedCount += validRows.length
          }
        }
      }
    } catch {
      // Continue with remaining batches even if one batch times out
    }
    processed += batch.length
    onProgress?.(processed, missing.length, addedCount)
  }

  return { totalMissing: missing.length, addedCount }
}
