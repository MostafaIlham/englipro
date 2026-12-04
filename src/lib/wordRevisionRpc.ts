import { supabase } from './supabase'

export type WordOriginType = 'book' | 'newspaper' | 'journal' | 'passage' | 'wotd'

export interface WordOriginInput {
  originType: WordOriginType
  originId: string
  originTitle: string
  publication?: string | null
  contextSentence?: string | null
}

export interface WordOriginSummaryRow {
  origin_type: WordOriginType
  origin_id: string
  origin_title: string
  publication: string | null
  total_count: number
  due_count: number
}

export interface DueRevisionWordRow {
  word_id: string
  leitner_box: number
  next_review: string
  fsrs_card: Record<string, unknown> | null
  note: string | null
  word: string
  phonetic: string | null
  part_of_speech: string | null
  bangla_meaning: string
  synonyms: string[] | null
  example_en: string | null
  origin_type: WordOriginType | null
  origin_title: string | null
  publication: string | null
  context_sentence: string | null
}

export type GradeRating = 'again' | 'hard' | 'good' | 'easy'

export interface GradeWordParams {
  wordId: string
  rating: GradeRating
  eventId: string
  fsrsCard: Record<string, unknown>
  leitnerBox: number
  nextReview: string
  sessionId?: string | null
  latencyMs?: number | null
}

export interface GradeWordResult {
  applied: boolean
  duplicate: boolean
}

export interface FetchDueRevisionParams {
  scopeType?: 'all' | WordOriginType
  originId?: string | null
  publication?: string | null
  limit?: number
}

interface RawOriginSummaryRow {
  origin_type: string
  origin_id: string
  origin_title: string
  publication: string | null
  total_count: number | string
  due_count: number | string
}

interface RawDueRevisionWordRow {
  word_id: string
  leitner_box: number | string
  next_review: string
  fsrs_card: Record<string, unknown> | null
  note: string | null
  word: string
  phonetic: string | null
  part_of_speech: string | null
  bangla_meaning: string
  synonyms: string[] | null
  example_en: string | null
  origin_type: string | null
  origin_title: string | null
  publication: string | null
  context_sentence: string | null
}

function asWordOriginType(value: string | null | undefined): WordOriginType | null {
  switch (value) {
    case 'book':
    case 'newspaper':
    case 'journal':
    case 'passage':
    case 'wotd':
      return value
    default:
      return null
  }
}

export async function saveWordFromReading(
  wordId: string,
  origin: WordOriginInput,
  note?: string | null,
): Promise<void> {
  const { error } = await supabase.rpc('save_word_from_reading', {
    p_word_id: wordId,
    p_origin_type: origin.originType,
    p_origin_id: origin.originId,
    p_origin_title: origin.originTitle,
    p_publication: origin.publication?.trim() || null,
    p_context_sentence: origin.contextSentence?.trim() || null,
    p_note: note?.trim() || null,
  })
  if (error) throw error
}

export async function unsaveWordFromReading(
  wordId: string,
  origin?: { originType: WordOriginType; originId: string },
): Promise<void> {
  const { error } = await supabase.rpc('unsave_word_from_reading', {
    p_word_id: wordId,
    p_origin_type: origin?.originType ?? null,
    p_origin_id: origin?.originId ?? null,
  })
  if (error) throw error
}

export async function fetchWordOriginSummary(): Promise<WordOriginSummaryRow[]> {
  const { data, error } = await supabase.rpc('get_word_origin_summary')
  if (error) throw error

  const rows = (data ?? []) as RawOriginSummaryRow[]
  return rows.map((row) => ({
    origin_type: asWordOriginType(row.origin_type) ?? 'newspaper',
    origin_id: row.origin_id,
    origin_title: row.origin_title,
    publication: row.publication,
    total_count: Number(row.total_count ?? 0),
    due_count: Number(row.due_count ?? 0),
  }))
}

export async function fetchDueWordsForRevision(
  params?: FetchDueRevisionParams,
): Promise<DueRevisionWordRow[]> {
  const { data, error } = await supabase.rpc('get_due_words_for_revision', {
    p_scope_type: params?.scopeType ?? 'all',
    p_origin_id: params?.originId ?? null,
    p_publication: params?.publication ?? null,
    p_limit: params?.limit ?? 10,
  })
  if (error) throw error

  const rows = (data ?? []) as RawDueRevisionWordRow[]
  return rows.map((row) => ({
    word_id: row.word_id,
    leitner_box: Number(row.leitner_box ?? 1),
    next_review: row.next_review,
    fsrs_card: row.fsrs_card ?? null,
    note: row.note ?? null,
    word: row.word,
    phonetic: row.phonetic ?? null,
    part_of_speech: row.part_of_speech ?? null,
    bangla_meaning: row.bangla_meaning,
    synonyms: Array.isArray(row.synonyms) ? row.synonyms : null,
    example_en: row.example_en ?? null,
    origin_type: asWordOriginType(row.origin_type),
    origin_title: row.origin_title ?? null,
    publication: row.publication ?? null,
    context_sentence: row.context_sentence ?? null,
  }))
}

export async function gradeWordRpc(
  params: GradeWordParams,
): Promise<GradeWordResult> {
  const { data, error } = await supabase.rpc('grade_word', {
    p_word_id: params.wordId,
    p_rating: params.rating,
    p_event_id: params.eventId,
    p_fsrs_card: params.fsrsCard,
    p_leitner_box: params.leitnerBox,
    p_next_review: params.nextReview,
    p_session_id: params.sessionId ?? null,
    p_latency_ms: params.latencyMs ?? null,
  })
  if (error) throw error

  const res = (data ?? {}) as Partial<GradeWordResult>
  return {
    applied: Boolean(res.applied),
    duplicate: Boolean(res.duplicate),
  }
}
