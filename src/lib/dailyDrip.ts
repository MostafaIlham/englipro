import { supabase } from './supabase'
import type { DictionaryWord, UserWord } from '../types'

export const LEITNER_INTERVAL_DAYS: Record<number, number> = {
  1: 1,
  2: 2,
  3: 4,
  4: 8,
  5: 16,
}

const DIFFICULTY_RANK: Record<string, number> = {
  basic: 1,
  bcs: 2,
  advanced: 3,
}

export function addDaysISO(baseDateStr: string, days: number): string {
  const d = new Date(baseDateStr + 'T00:00:00')
  d.setDate(d.getDate() + days)
  return d.toISOString().split('T')[0]
}

export function todayISO(): string {
  return new Date().toISOString().split('T')[0]
}

export interface JoinedDailyWord extends Omit<UserWord, 'word'> {
  word: DictionaryWord | null
}

/**
 * Fetches all dictionary words ordered strictly:
 * basic -> bcs -> advanced, then oldest created_at, then alphabetical.
 */
async function fetchOrderedWordBank(): Promise<DictionaryWord[]> {
  const { data, error } = await supabase
    .from('dictionary')
    .select('*')
    .order('created_at', { ascending: true })
    .order('word', { ascending: true })

  if (error || !data) return []

  return [...(data as DictionaryWord[])].sort((a, b) => {
    const rankA = DIFFICULTY_RANK[a.difficulty] || 99
    const rankB = DIFFICULTY_RANK[b.difficulty] || 99
    if (rankA !== rankB) return rankA - rankB
    return a.created_at.localeCompare(b.created_at)
  })
}

/**
 * Loads the user's drip words and learned words.
 * If the user has 0 drip sets yet, automatically assigns Set 1 (sized to dailyGoal).
 */
export async function loadUserDripState(userId: string, dailyGoal: number) {
  const { data: existingRows, error } = await supabase
    .from('user_words')
    .select(`
      id, user_id, word_id, source, is_saved, note, saved_at,
      assigned_date, drip_set, is_seen, leitner_box, next_review,
      last_reviewed, created_at,
      word:dictionary(*)
    `)
    .eq('user_id', userId)
    .order('drip_set', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true })

  if (error) throw error

  const normalized = ((existingRows || []) as any[]).map(row => ({
    ...row,
    word: Array.isArray(row.word) ? row.word[0] || null : row.word,
  })) as JoinedDailyWord[]

  const dripRows = normalized.filter(r => r.drip_set !== null && r.drip_set !== undefined)

  // If brand new user (no drip set yet), assign Set 1 automatically
  if (dripRows.length === 0) {
    const created = await assignDripSet(userId, 1, dailyGoal, normalized)
    return {
      currentSetNumber: created.length > 0 ? 1 : 0,
      currentSetWords: created,
      learnedWords: [] as JoinedDailyWord[],
      dueReviewWords: [] as JoinedDailyWord[],
      allBankExhausted: created.length === 0,
    }
  }

  const maxSet = Math.max(...dripRows.map(r => r.drip_set || 1))
  const currentSetWords = dripRows.filter(r => r.drip_set === maxSet)
  const learnedWords = dripRows.filter(r => r.is_seen)
  const today = todayISO()
  const dueReviewWords = learnedWords.filter(r => r.next_review <= today)

  return {
    currentSetNumber: maxSet,
    currentSetWords,
    learnedWords,
    dueReviewWords,
    allBankExhausted: false,
  }
}

/**
 * Assigns the next set of `dailyGoal` words in basic -> bcs -> advanced order.
 * Preserves existing `is_saved` and `note` if the word was already saved from an article.
 */
export async function assignDripSet(
  userId: string,
  setNumber: number,
  dailyGoal: number,
  existingUserWords?: JoinedDailyWord[]
): Promise<JoinedDailyWord[]> {
  let existing = existingUserWords
  if (!existing) {
    const { data } = await supabase
      .from('user_words')
      .select('*, word:dictionary(*)')
      .eq('user_id', userId)
    existing = ((data || []) as any[]).map(r => ({
      ...r,
      word: Array.isArray(r.word) ? r.word[0] || null : r.word,
    }))
  }

  const alreadyDrippedIds = new Set(
    existing.filter(r => r.drip_set !== null && r.drip_set !== undefined).map(r => r.word_id)
  )
  const existingByWordId = new Map(existing.map(r => [r.word_id, r]))

  const orderedBank = await fetchOrderedWordBank()
  const candidates = orderedBank.filter(w => !alreadyDrippedIds.has(w.id)).slice(0, dailyGoal)

  if (candidates.length === 0) return []

  const today = todayISO()
  const payload = candidates.map(w => {
    const prev = existingByWordId.get(w.id)
    return {
      user_id: userId,
      word_id: w.id,
      source: prev?.source || 'daily',
      is_saved: prev?.is_saved ?? false,
      note: prev?.note ?? null,
      saved_at: prev?.saved_at ?? null,
      assigned_date: today,
      drip_set: setNumber,
      is_seen: false,
      leitner_box: prev?.leitner_box || 1,
      next_review: today,
    }
  })

  const { data: upserted, error } = await supabase
    .from('user_words')
    .upsert(payload, { onConflict: 'user_id,word_id' })
    .select(`
      id, user_id, word_id, source, is_saved, note, saved_at,
      assigned_date, drip_set, is_seen, leitner_box, next_review,
      last_reviewed, created_at,
      word:dictionary(*)
    `)

  if (error) throw error

  return ((upserted || []) as any[]).map(row => ({
    ...row,
    word: Array.isArray(row.word) ? row.word[0] || null : row.word,
  })) as JoinedDailyWord[]
}
