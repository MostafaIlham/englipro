import type { DictionaryWord } from '../types'

export type QuizSourceType = 'due' | 'today' | 'saved' | 'weak' | 'all'
export type QuizQuestionMode = 'mixed' | 'meaning' | 'synonym' | 'fill_blank'
export type ConcreteQuestionType = 'meaning' | 'synonym' | 'fill_blank'

export interface GeneratedQuestion {
  id: string
  word: DictionaryWord
  type: ConcreteQuestionType
  prompt: string
  subPrompt?: string
  options: string[]
  correctAnswer: string
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function pickDistractors(
  pool: string[],
  exclude: Set<string>,
  count: number
): string[] {
  const candidates = shuffle(pool.filter(item => item && !exclude.has(item.toLowerCase())))
  const unique: string[] = []
  const seen = new Set<string>()
  for (const c of candidates) {
    const key = c.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      unique.push(c)
      if (unique.length >= count) break
    }
  }
  return unique
}

const FALLBACK_SYNONYMS = [
  'ambiguous', 'resilient', 'candid', 'pragmatic', 'ephemeral',
  'meticulous', 'eloquent', 'tenacious', 'benevolent', 'lucid',
]

const FALLBACK_WORDS = [
  'mitigate', 'acquire', 'scrutinize', 'diligence', 'verbose',
  'pragmatic', 'eloquent', 'tenacious', 'candid', 'benevolent',
]

/**
 * Builds up to `limit` multiple-choice questions from `targetWords`,
 * using `allBank` for realistic distractors.
 */
export function buildQuizQuestions(
  targetWords: DictionaryWord[],
  allBank: DictionaryWord[],
  mode: QuizQuestionMode,
  limit = 10
): GeneratedQuestion[] {
  const selected = shuffle(targetWords).slice(0, limit)
  const bankPool = allBank.length >= 4 ? allBank : targetWords

  return selected.map((word, index) => {
    // Decide concrete question type
    let qType: ConcreteQuestionType = 'meaning'
    const hasSynonyms = Boolean(word.synonyms && word.synonyms.length > 0)
    const blankRegex = new RegExp(`\\b${word.word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i')
    const hasBlankSentence = Boolean(word.example_en && blankRegex.test(word.example_en))

    if (mode === 'meaning') {
      qType = 'meaning'
    } else if (mode === 'synonym') {
      qType = hasSynonyms ? 'synonym' : 'meaning'
    } else if (mode === 'fill_blank') {
      qType = hasBlankSentence ? 'fill_blank' : 'meaning'
    } else {
      // mixed
      const choices: ConcreteQuestionType[] = ['meaning']
      if (hasSynonyms) choices.push('synonym')
      if (hasBlankSentence) choices.push('fill_blank')
      qType = choices[index % choices.length]
    }

    if (qType === 'synonym' && word.synonyms && word.synonyms.length > 0) {
      const correct = word.synonyms[0]
      const exclude = new Set([
        word.word.toLowerCase(),
        ...word.synonyms.map(s => s.toLowerCase()),
      ])
      const synonymPool = [
        ...bankPool.flatMap(w => [w.word, ...(w.synonyms || [])]),
        ...FALLBACK_SYNONYMS,
      ]
      const distractors = pickDistractors(synonymPool, exclude, 3)
      return {
        id: `${word.id}-syn-${index}`,
        word,
        type: 'synonym',
        prompt: `"${word.word}" শব্দটির সঠিক সমার্থক শব্দ (Synonym) কোনটি?`,
        subPrompt: word.phonetic || undefined,
        options: shuffle([correct, ...distractors]),
        correctAnswer: correct,
      }
    }

    if (qType === 'fill_blank' && word.example_en) {
      const maskedSentence = word.example_en.replace(blankRegex, '________')
      const correct = word.word
      const exclude = new Set([correct.toLowerCase()])
      const wordPool = [...bankPool.map(w => w.word), ...FALLBACK_WORDS]
      const distractors = pickDistractors(wordPool, exclude, 3)
      return {
        id: `${word.id}-blank-${index}`,
        word,
        type: 'fill_blank',
        prompt: 'নিচের বাক্যের শূন্যস্থানে সঠিক শব্দটি বসান:',
        subPrompt: maskedSentence,
        options: shuffle([correct, ...distractors]),
        correctAnswer: correct,
      }
    }

    // Default: meaning match (English word -> Bangla meaning)
    const correct = word.bangla_meaning
    const exclude = new Set([correct.toLowerCase()])
    const meaningPool = bankPool.map(w => w.bangla_meaning)
    const distractors = pickDistractors(meaningPool, exclude, 3)
    return {
      id: `${word.id}-mean-${index}`,
      word,
      type: 'meaning',
      prompt: `"${word.word}" শব্দটির সঠিক বাংলা অর্থ কোনটি?`,
      subPrompt: word.phonetic || undefined,
      options: shuffle([correct, ...distractors]),
      correctAnswer: correct,
    }
  })
}
