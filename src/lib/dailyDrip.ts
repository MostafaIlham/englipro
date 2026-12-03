import { supabase } from './supabase'
import type { DictionaryWord, UserWord } from '../types'
import { addDhakaDaysISO, getDhakaTodayISO } from './dhakaDate'
import { getDedicatedTrackTopics, getVocabTrack, matchesVocabTrackSource } from './vocabTracks'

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
  return addDhakaDaysISO(baseDateStr, days)
}

export function todayISO(): string {
  return getDhakaTodayISO()
}

export interface JoinedDailyWord extends Omit<UserWord, 'word'> {
  word: DictionaryWord | null
}

type RawJoinedRow = Omit<JoinedDailyWord, 'word'> & {
  word: DictionaryWord | DictionaryWord[] | null
}

function normalizeJoinedRows(rows: RawJoinedRow[] | null): JoinedDailyWord[] {
  return (rows || []).map(row => ({
    ...row,
    word: Array.isArray(row.word) ? row.word[0] || null : row.word,
  }))
}

/**
 * Fetches dictionary words filtered by the active track's `topicFilter` and ordered strictly:
 * basic -> bcs -> advanced, then oldest created_at, then alphabetical.
 */
async function fetchOrderedWordBank(topicFilter: string | null): Promise<DictionaryWord[]> {
  let query = supabase.from('dictionary').select('*')

  if (topicFilter && topicFilter !== 'general') {
    query = query.eq('topic', topicFilter)
  }

  const { data, error } = await query
    .order('created_at', { ascending: true })
    .order('word', { ascending: true })

  if (error || !data) return []

  let rows = data as DictionaryWord[]
  if (topicFilter === 'general') {
    const dedicatedTopics = new Set(getDedicatedTrackTopics().map(t => t.toLowerCase()))
    rows = rows.filter(w => !w.topic || !dedicatedTopics.has(w.topic.toLowerCase()))
  }

  return [...rows].sort((a, b) => {
    const rankA = DIFFICULTY_RANK[a.difficulty] || 99
    const rankB = DIFFICULTY_RANK[b.difficulty] || 99
    if (rankA !== rankB) return rankA - rankB
    return a.created_at.localeCompare(b.created_at)
  })
}

/**
 * Loads the user's drip words for the active `track` and due review words.
 * If the user has 0 drip sets in `track`, automatically assigns Set 1 (sized to dailyGoal).
 */
export async function loadUserDripState(
  userId: string,
  dailyGoal: number,
  track = 'general'
) {
  const activeTrack = getVocabTrack(track).id
  const { data: existingRows, error } = await supabase
    .from('user_words')
    .select(`
      id, user_id, word_id, source, source_title, source_type, context_sentence,
      is_saved, note, saved_at,
      assigned_date, drip_set, is_seen, leitner_box, next_review,
      last_reviewed, created_at,
      word:dictionary(*)
    `)
    .eq('user_id', userId)
    .order('drip_set', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true })

  if (error) throw error

  const normalized = normalizeJoinedRows(existingRows as RawJoinedRow[] | null)
  const trackDripRows = normalized.filter(
    r =>
      r.drip_set !== null &&
      r.drip_set !== undefined &&
      matchesVocabTrackSource(r.source, activeTrack)
  )

  const today = todayISO()
  const dueReviewWords = normalized.filter(
    r => r.is_seen && r.next_review && r.next_review <= today
  )

  // If user has no drip set for this track yet, assign Set 1 automatically
  if (trackDripRows.length === 0) {
    const created = await assignDripSet(userId, 1, dailyGoal, normalized, activeTrack)
    return {
      currentSetNumber: created.length > 0 ? 1 : 0,
      currentSetWords: created,
      learnedWords: [] as JoinedDailyWord[],
      dueReviewWords,
      allBankExhausted: created.length === 0,
    }
  }

  const maxSet = Math.max(...trackDripRows.map(r => r.drip_set || 1))
  const currentSetWords = trackDripRows.filter(r => r.drip_set === maxSet)
  const learnedWords = trackDripRows.filter(r => r.is_seen)

  return {
    currentSetNumber: maxSet,
    currentSetWords,
    learnedWords,
    dueReviewWords,
    allBankExhausted: false,
  }
}

/**
 * Assigns the next set of `dailyGoal` words in basic -> bcs -> advanced order
 * filtered by `track`'s topicFilter, excluding words already in `user_words`.
 */
export async function assignDripSet(
  userId: string,
  setNumber: number,
  dailyGoal: number,
  existingUserWords?: JoinedDailyWord[],
  track = 'general'
): Promise<JoinedDailyWord[]> {
  const trackCfg = getVocabTrack(track)
  let existing = existingUserWords
  if (!existing) {
    const { data } = await supabase
      .from('user_words')
      .select('*, word:dictionary(*)')
      .eq('user_id', userId)
    existing = normalizeJoinedRows(data as RawJoinedRow[] | null)
  }

  const alreadyInUserWordsIds = new Set(existing.map(r => r.word_id))
  const orderedBank = await fetchOrderedWordBank(trackCfg.topicFilter)
  const candidates = orderedBank
    .filter(w => !alreadyInUserWordsIds.has(w.id))
    .slice(0, dailyGoal)

  if (candidates.length === 0) return []

  const today = todayISO()
  const payload = candidates.map(w => ({
    user_id: userId,
    word_id: w.id,
    source: trackCfg.id,
    is_saved: false,
    note: null,
    saved_at: null,
    assigned_date: today,
    drip_set: setNumber,
    is_seen: false,
    leitner_box: 1,
    next_review: today,
  }))

  const { data: upserted, error } = await supabase
    .from('user_words')
    .upsert(payload, { onConflict: 'user_id,word_id' })
    .select(`
      id, user_id, word_id, source, source_title, source_type, context_sentence,
      is_saved, note, saved_at,
      assigned_date, drip_set, is_seen, leitner_box, next_review,
      last_reviewed, created_at,
      word:dictionary(*)
    `)

  if (error) throw error

  return normalizeJoinedRows(upserted as RawJoinedRow[] | null)
}
