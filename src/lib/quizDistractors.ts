import { supabase } from './supabase'
import { getDedicatedTrackTopics, getVocabTrack } from './vocabTracks'
import type { DictionaryWord } from '../types'
import type {
  ConcreteQuestionType,
  GeneratedQuestion,
  QuizQuestionMode,
} from './quizGenerator'

const DICTIONARY_CANDIDATE_COLUMNS =
  'id, word, word_root, phonetic, part_of_speech, difficulty, bangla_meaning, synonyms, antonyms, example_en, example_bn, topic, created_at'

const BANGLA_MEANING_STOPWORDS = new Set([
  'করা',
  'হওয়া',
  'হওয়া',
  'থাকা',
  'দেওয়া',
  'দেওয়া',
  'নেওয়া',
  'নেওয়া',
  'পাওয়া',
  'পাওয়া',
  'এবং',
  'বা',
  'একটি',
  'একজন',
  'কোনো',
  'জন্য',
  'থেকে',
  'সাথে',
  'হিসেবে',
  'অর্থ',
  'কোন',
  'তা',
  'যা',
  'না',
])

const FALLBACK_SYNONYMS = [
  'ambiguous',
  'resilient',
  'candid',
  'pragmatic',
  'ephemeral',
  'meticulous',
  'eloquent',
  'tenacious',
  'benevolent',
  'lucid',
]

const FALLBACK_WORDS = [
  'mitigate',
  'acquire',
  'scrutinize',
  'diligence',
  'verbose',
  'pragmatic',
  'eloquent',
  'tenacious',
  'candid',
  'benevolent',
]

export interface FetchCandidatePoolOptions {
  trackId?: string | null
  limit?: number
}

export interface BuildSmartQuizOptions {
  targetWords: DictionaryWord[]
  candidatePool: DictionaryWord[]
  mode: QuizQuestionMode
  limit?: number
  boxByWordId?: ReadonlyMap<string, number>
  avoidTypeByWordId?: ReadonlyMap<string, ConcreteQuestionType>
}

function normalize(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase()
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function shuffle<T>(arr: readonly T[]): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function extractMeaningKeywords(meaning: string | null | undefined): Set<string> {
  const tokens = normalize(meaning)
    .split(/[,;।/()\-\s]+/)
    .map(t => t.trim())
    .filter(t => t.length >= 2 && !BANGLA_MEANING_STOPWORDS.has(t))
  return new Set(tokens)
}

function setsOverlap(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  for (const item of a) {
    if (b.has(item)) return true
  }
  return false
}

function buildTargetSemanticGuard(target: DictionaryWord): {
  synonymsAndWord: Set<string>
  meaningNormalized: string
  meaningKeywords: Set<string>
} {
  const synonymsAndWord = new Set<string>([normalize(target.word)])
  for (const syn of target.synonyms ?? []) {
    const norm = normalize(syn)
    if (norm) synonymsAndWord.add(norm)
  }
  return {
    synonymsAndWord,
    meaningNormalized: normalize(target.bangla_meaning),
    meaningKeywords: extractMeaningKeywords(target.bangla_meaning),
  }
}

function isConflictingCandidate(
  target: DictionaryWord,
  candidate: DictionaryWord,
  guard: ReturnType<typeof buildTargetSemanticGuard>
): boolean {
  if (candidate.id === target.id) return true

  const candWord = normalize(candidate.word)
  if (!candWord || guard.synonymsAndWord.has(candWord)) return true

  for (const syn of candidate.synonyms ?? []) {
    if (guard.synonymsAndWord.has(normalize(syn))) return true
  }

  const candMeaning = normalize(candidate.bangla_meaning)
  if (candMeaning && candMeaning === guard.meaningNormalized) return true

  const candKeywords = extractMeaningKeywords(candidate.bangla_meaning)
  if (setsOverlap(guard.meaningKeywords, candKeywords)) return true

  return false
}

function scoreCandidate(
  target: DictionaryWord,
  candidate: DictionaryWord,
  kind: ConcreteQuestionType
): number {
  let score = 0

  const targetPos = normalize(target.part_of_speech)
  const candPos = normalize(candidate.part_of_speech)
  if (targetPos && candPos && targetPos === candPos) {
    score += 40
  }

  const targetTopic = normalize(target.topic)
  const candTopic = normalize(candidate.topic)
  if (targetTopic && candTopic && targetTopic === candTopic) {
    score += 25
  }

  if (kind === 'meaning') {
    const targetLen = target.bangla_meaning.trim().length
    const candLen = candidate.bangla_meaning.trim().length
    if (targetLen > 0 && candLen > 0) {
      const diffRatio = Math.abs(candLen - targetLen) / targetLen
      if (diffRatio <= 0.3) {
        score += 20 + Math.round((0.3 - diffRatio) * 15)
      }
    }
  }

  // Slight random jitter breaks ties freshly across sessions and retries
  return score + Math.random() * 6
}

/**
 * Masks exact headword occurrences with `______` only when it matches cleanly at word boundaries
 * and does not leak an inflected form in the same sentence.
 */
export function buildSafeBlankSentence(word: DictionaryWord): string | null {
  const example = word.example_en?.trim()
  const headword = word.word.trim()
  if (!example || !headword) return null

  const escaped = escapeRegExp(headword)
  const exactRegex = new RegExp(`\\b${escaped}\\b`, 'gi')
  if (!exactRegex.test(example)) return null

  const masked = example.replace(exactRegex, '______')

  // Guard against a second inflected form of the stem still visible (e.g. "mitigate ... mitigated")
  if (headword.length >= 4) {
    const stemLeakRegex = new RegExp(`\\b${escaped}[a-z]+\\b`, 'i')
    if (stemLeakRegex.test(masked)) {
      return null
    }
  }

  return masked
}

function chooseConcreteType(
  word: DictionaryWord,
  mode: QuizQuestionMode,
  index: number,
  boxByWordId?: ReadonlyMap<string, number>,
  avoidType?: ConcreteQuestionType
): { type: ConcreteQuestionType; maskedSentence: string | null } {
  const hasSynonyms = Boolean(word.synonyms && word.synonyms.some(s => s.trim().length > 0))
  const maskedSentence = buildSafeBlankSentence(word)
  const hasBlank = maskedSentence !== null

  const isAvailable = (t: ConcreteQuestionType): boolean => {
    if (t === 'meaning') return Boolean(word.bangla_meaning?.trim())
    if (t === 'synonym') return hasSynonyms
    return hasBlank
  }

  const pickWithAvoid = (preferredOrder: ConcreteQuestionType[]): ConcreteQuestionType => {
    const available = preferredOrder.filter(isAvailable)
    if (available.length === 0) return 'meaning'
    if (avoidType) {
      const nonAvoid = available.find(t => t !== avoidType)
      if (nonAvoid) return nonAvoid
    }
    return available[0]
  }

  if (mode === 'meaning') {
    return { type: pickWithAvoid(['meaning']), maskedSentence }
  }

  if (mode === 'synonym') {
    return {
      type: pickWithAvoid(avoidType === 'synonym' ? ['fill_blank', 'meaning'] : ['synonym', 'meaning']),
      maskedSentence,
    }
  }

  if (mode === 'fill_blank') {
    return {
      type: pickWithAvoid(avoidType === 'fill_blank' ? ['synonym', 'meaning'] : ['fill_blank', 'meaning']),
      maskedSentence,
    }
  }

  // Mixed mode (box-aware when leitner_box is known)
  const hasKnownBox = boxByWordId !== undefined && boxByWordId.has(word.id)
  if (hasKnownBox) {
    const box = boxByWordId.get(word.id) ?? 1
    if (box <= 2) {
      const order: ConcreteQuestionType[] =
        index % 2 === 0
          ? ['meaning', 'fill_blank', 'synonym']
          : ['meaning', 'synonym', 'fill_blank']
      return { type: pickWithAvoid(order), maskedSentence }
    }
    const highBoxOrder: ConcreteQuestionType[] =
      index % 2 === 0
        ? ['synonym', 'fill_blank', 'meaning']
        : ['fill_blank', 'synonym', 'meaning']
    return { type: pickWithAvoid(highBoxOrder), maskedSentence }
  }

  // Fallback mixed rotation when leitner_box is unknown (e.g. guest or unseen Word Bank word)
  const rotations: ConcreteQuestionType[][] = [
    ['meaning', 'synonym', 'fill_blank'],
    ['synonym', 'fill_blank', 'meaning'],
    ['fill_blank', 'meaning', 'synonym'],
  ]
  return {
    type: pickWithAvoid(rotations[index % rotations.length]),
    maskedSentence,
  }
}

function buildRankedMeaningDistractors(
  target: DictionaryWord,
  pool: DictionaryWord[],
  correctAnswer: string
): string[] {
  const guard = buildTargetSemanticGuard(target)
  const ranked = pool
    .filter(c => !isConflictingCandidate(target, c, guard) && c.bangla_meaning?.trim())
    .map(c => ({
      text: c.bangla_meaning.trim(),
      score: scoreCandidate(target, c, 'meaning'),
    }))
    .sort((a, b) => b.score - a.score)

  const seen = new Set<string>([normalize(correctAnswer)])
  const chosen: string[] = []
  for (const item of ranked) {
    const key = normalize(item.text)
    if (!seen.has(key)) {
      seen.add(key)
      chosen.push(item.text)
      if (chosen.length >= 3) break
    }
  }
  return chosen
}

function buildRankedSynonymDistractors(
  target: DictionaryWord,
  pool: DictionaryWord[],
  correctAnswer: string
): string[] {
  const guard = buildTargetSemanticGuard(target)
  const seen = new Set<string>([
    normalize(correctAnswer),
    normalize(target.word),
    ...Array.from(guard.synonymsAndWord),
  ])
  const chosen: string[] = []

  // BCS-style trap: include 1 antonym when available
  const validAntonyms = shuffle(target.antonyms ?? []).filter(ant => {
    const norm = normalize(ant)
    return norm.length > 0 && !seen.has(norm)
  })
  if (validAntonyms.length > 0) {
    const trap = validAntonyms[0].trim()
    seen.add(normalize(trap))
    chosen.push(trap)
  }

  const ranked = pool
    .filter(c => !isConflictingCandidate(target, c, guard))
    .map(c => ({
      word: c,
      score: scoreCandidate(target, c, 'synonym'),
    }))
    .sort((a, b) => b.score - a.score)

  for (const entry of ranked) {
    const candidatesForRow = [entry.word.word, ...(entry.word.synonyms ?? [])]
    for (const rawOption of candidatesForRow) {
      const trimmed = rawOption?.trim()
      const key = normalize(trimmed)
      if (trimmed && !seen.has(key)) {
        seen.add(key)
        chosen.push(trimmed)
        if (chosen.length >= 3) return chosen
        break
      }
    }
  }

  for (const fb of shuffle(FALLBACK_SYNONYMS)) {
    const key = normalize(fb)
    if (!seen.has(key)) {
      seen.add(key)
      chosen.push(fb)
      if (chosen.length >= 3) break
    }
  }

  return chosen
}

function buildRankedBlankDistractors(
  target: DictionaryWord,
  pool: DictionaryWord[],
  correctAnswer: string
): string[] {
  const guard = buildTargetSemanticGuard(target)
  const seen = new Set<string>([normalize(correctAnswer), ...Array.from(guard.synonymsAndWord)])
  const chosen: string[] = []

  const ranked = pool
    .filter(c => !isConflictingCandidate(target, c, guard) && c.word?.trim())
    .map(c => ({
      text: c.word.trim(),
      score: scoreCandidate(target, c, 'fill_blank'),
    }))
    .sort((a, b) => b.score - a.score)

  for (const item of ranked) {
    const key = normalize(item.text)
    if (!seen.has(key)) {
      seen.add(key)
      chosen.push(item.text)
      if (chosen.length >= 3) return chosen
    }
  }

  for (const fb of shuffle(FALLBACK_WORDS)) {
    const key = normalize(fb)
    if (!seen.has(key)) {
      seen.add(key)
      chosen.push(fb)
      if (chosen.length >= 3) break
    }
  }

  return chosen
}

/**
 * Loads ONE single candidate pool (~200 rows) from `dictionary` for a quiz session.
 * All distractor matching runs in memory against this pool — never querying per question.
 */
export async function fetchQuizCandidatePool({
  trackId,
  limit = 200,
}: FetchCandidatePoolOptions = {}): Promise<DictionaryWord[]> {
  const track = getVocabTrack(trackId)
  const dedicatedTopics = getDedicatedTrackTopics()

  let query = supabase
    .from('dictionary')
    .select(DICTIONARY_CANDIDATE_COLUMNS)
    .order('created_at', { ascending: true })
    .limit(limit)

  if (track.topicFilter && track.topicFilter !== 'general') {
    query = query.eq('topic', track.topicFilter)
  } else if (track.topicFilter === 'general' && dedicatedTopics.length > 0) {
    query = query.or(`topic.is.null,topic.not.in.(${dedicatedTopics.join(',')})`)
  }

  const { data, error } = await query
  if (error) {
    console.error('fetchQuizCandidatePool error:', error)
    return []
  }

  return (data || []) as DictionaryWord[]
}

/**
 * Builds multiple-choice questions locally from `targetWords` and a single `candidatePool`.
 */
export function buildSmartQuizQuestions({
  targetWords,
  candidatePool,
  mode,
  limit = 10,
  boxByWordId,
  avoidTypeByWordId,
}: BuildSmartQuizOptions): GeneratedQuestion[] {
  const selected = shuffle(targetWords).slice(0, limit)

  // Ensure candidatePool always includes targetWords as fallback context
  const seenIds = new Set<string>()
  const mergedPool: DictionaryWord[] = []
  for (const w of [...candidatePool, ...targetWords]) {
    if (!seenIds.has(w.id)) {
      seenIds.add(w.id)
      mergedPool.push(w)
    }
  }

  return selected.map((word, index) => {
    const avoidType = avoidTypeByWordId?.get(word.id)
    const { type: qType, maskedSentence } = chooseConcreteType(
      word,
      mode,
      index,
      boxByWordId,
      avoidType
    )

    if (qType === 'synonym' && word.synonyms && word.synonyms.length > 0) {
      const validSyns = word.synonyms.map(s => s.trim()).filter(Boolean)
      const correct = shuffle(validSyns)[0] || word.synonyms[0].trim()
      const distractors = buildRankedSynonymDistractors(word, mergedPool, correct)
      return {
        id: `${word.id}-syn-${index}-${Date.now()}`,
        word,
        type: 'synonym',
        prompt: `"${word.word}" শব্দটির সঠিক সমার্থক শব্দ (Synonym) কোনটি?`,
        subPrompt: word.phonetic || undefined,
        options: shuffle([correct, ...distractors]),
        correctAnswer: correct,
      }
    }

    if (qType === 'fill_blank' && maskedSentence) {
      const correct = word.word.trim()
      const distractors = buildRankedBlankDistractors(word, mergedPool, correct)
      return {
        id: `${word.id}-blank-${index}-${Date.now()}`,
        word,
        type: 'fill_blank',
        prompt: 'নিচের বাক্যের শূন্যস্থানে সঠিক শব্দটি বসান:',
        subPrompt: maskedSentence,
        options: shuffle([correct, ...distractors]),
        correctAnswer: correct,
      }
    }

    const correct = word.bangla_meaning.trim()
    const distractors = buildRankedMeaningDistractors(word, mergedPool, correct)
    return {
      id: `${word.id}-mean-${index}-${Date.now()}`,
      word,
      type: 'meaning',
      prompt: `"${word.word}" শব্দটির সঠিক বাংলা অর্থ কোনটি?`,
      subPrompt: word.phonetic || undefined,
      options: shuffle([correct, ...distractors]),
      correctAnswer: correct,
    }
  })
}
