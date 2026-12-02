import { DefaultScheduler, Rating, type DefaultSchedulerCard } from 'ts-fsrs'
import { addDhakaDaysISO, getDhakaTodayISO } from './dhakaDate'

const STORAGE_KEY = 'englipro_fsrs_cards_v1'
const EXAM_DATE_KEY = 'englipro_exam_date'
const RETENTION_KEY = 'englipro_fsrs_retention'

export interface StoredFSRSCard {
  stability: number
  difficulty: number
  lapses: number
  reps: number
  state: number
  dueAt: string
  lastReviewAt: string | null
  raw: Record<string, unknown>
}

function readAllCards(): Record<string, StoredFSRSCard> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Record<string, StoredFSRSCard>) : {}
  } catch {
    return {}
  }
}

function writeAllCards(cards: Record<string, StoredFSRSCard>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cards))
  } catch {
    // ignore quota errors
  }
}

export function getExamDate(): string {
  try {
    return localStorage.getItem(EXAM_DATE_KEY) || ''
  } catch {
    return ''
  }
}

export function setExamDate(dateStr: string) {
  try {
    if (dateStr) localStorage.setItem(EXAM_DATE_KEY, dateStr)
    else localStorage.removeItem(EXAM_DATE_KEY)
  } catch {
    // ignore
  }
}

export function getDesiredRetention(): number {
  try {
    const v = parseFloat(localStorage.getItem(RETENTION_KEY) || '0.9')
    return v === 0.85 || v === 0.9 || v === 0.95 ? v : 0.9
  } catch {
    return 0.9
  }
}

export function setDesiredRetention(val: number) {
  try {
    localStorage.setItem(RETENTION_KEY, String(val))
  } catch {
    // ignore
  }
}

function getMaxIntervalDays(): number {
  const exam = getExamDate()
  if (!exam) return 365
  const now = new Date()
  const target = new Date(exam + 'T00:00:00')
  const diffDays = Math.ceil((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
  return diffDays >= 1 ? Math.min(365, diffDays) : 365
}

export function stabilityToBox(stability: number): 1 | 2 | 3 | 4 | 5 {
  if (stability >= 21) return 5
  if (stability >= 10) return 4
  if (stability >= 5) return 3
  if (stability >= 2) return 2
  return 1
}

export function getWordStability(wordId: string): number {
  const cards = readAllCards()
  return cards[wordId]?.stability || 0
}

export function isWordLeech(wordId: string): boolean {
  const cards = readAllCards()
  return (cards[wordId]?.lapses || 0) >= 8
}

export interface ScheduledReviewResult {
  leitner_box: 1 | 2 | 3 | 4 | 5
  next_review: string
  stability: number
  isLeech: boolean
}

const LEITNER_DAYS: Record<number, number> = {
  1: 1,
  2: 2,
  3: 4,
  4: 8,
  5: 16,
}

function clampLeitnerBox(box?: number | null): 1 | 2 | 3 | 4 | 5 {
  if (!box || box <= 1) return 1
  if (box === 2) return 2
  if (box === 3) return 3
  if (box === 4) return 4
  return 5
}

/**
 * Single unified review scheduler used by both `handleMarkLearned` and `handleFlashcardResult`.
 * Computes `{ leitner_box, next_review }` in Asia/Dhaka dates and always enforces `Math.max(1, days)`.
 */
export async function scheduleReview(params: {
  wordId: string
  gotIt: boolean
  responseMs?: number
  currentBox?: number | null
  mode?: 'mark_learned' | 'flashcard'
}): Promise<ScheduledReviewResult> {
  const { wordId, gotIt, responseMs, currentBox, mode = 'flashcard' } = params
  const todayDhaka = getDhakaTodayISO()

  if (mode === 'mark_learned') {
    const safeBox = clampLeitnerBox(currentBox)
    const days = Math.max(1, LEITNER_DAYS[safeBox] || 1)
    return {
      leitner_box: safeBox,
      next_review: addDhakaDaysISO(todayDhaka, days),
      stability: getWordStability(wordId),
      isLeech: isWordLeech(wordId),
    }
  }

  const now = new Date()
  const scheduler = await DefaultScheduler({
    version: 'FSRS-6',
    desiredRetention: getDesiredRetention(),
    maximumInterval: getMaxIntervalDays(),
    enableShortTerm: false,
  })

  const all = readAllCards()
  const existing = all[wordId]

  let card: DefaultSchedulerCard<'FSRS-6'>
  if (existing?.raw) {
    card = {
      ...existing.raw,
      dueAt: new Date(existing.dueAt),
      lastReviewAt: existing.lastReviewAt ? new Date(existing.lastReviewAt) : null,
    } as unknown as DefaultSchedulerCard<'FSRS-6'>
  } else {
    card = scheduler.newCard({ now, cardId: wordId })
  }

  let grade: typeof Rating.Again | typeof Rating.Hard | typeof Rating.Good | typeof Rating.Easy = Rating.Good
  if (!gotIt) {
    grade = Rating.Again
  } else if (typeof responseMs === 'number' && responseMs < 4000) {
    grade = Rating.Easy
  } else if (typeof responseMs === 'number' && responseMs > 10000) {
    grade = Rating.Hard
  }

  const result = scheduler.review({
    card,
    grade,
    now,
  })

  const nextCard = result.card
  const cardMetrics = nextCard as unknown as Record<string, unknown>
  const stability = Number(cardMetrics.stability ?? (gotIt ? 2 : 0.5))
  const difficulty = Number(cardMetrics.difficulty ?? 5)
  const lapses = Number(cardMetrics.lapses ?? (gotIt ? 0 : 1))
  const reps = Number(cardMetrics.reps ?? 1)
  const state = Number(cardMetrics.state ?? 1)
  const dueDate = nextCard.dueAt instanceof Date ? nextCard.dueAt : new Date(nextCard.dueAt)
  const lastRev = nextCard.lastReviewAt instanceof Date ? nextCard.lastReviewAt.toISOString() : now.toISOString()

  all[wordId] = {
    stability,
    difficulty,
    lapses,
    reps,
    state,
    dueAt: dueDate.toISOString(),
    lastReviewAt: lastRev,
    raw: {
      ...cardMetrics,
      dueAt: dueDate.toISOString(),
      lastReviewAt: lastRev,
    },
  }
  writeAllCards(all)

  const leitner_box: 1 | 2 | 3 | 4 | 5 = gotIt ? stabilityToBox(stability) : 1
  const dueDhaka = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(dueDate)
  const todayMs = new Date(`${todayDhaka}T00:00:00Z`).getTime()
  const dueMs = new Date(`${dueDhaka}T00:00:00Z`).getTime()
  const rawDays = Math.round((dueMs - todayMs) / (1000 * 60 * 60 * 24))
  const days = gotIt ? Math.max(1, rawDays) : 1
  const next_review = addDhakaDaysISO(todayDhaka, days)

  return {
    leitner_box,
    next_review,
    stability,
    isLeech: lapses >= 8,
  }
}

export async function reviewWordWithFSRS(
  wordId: string,
  gotIt: boolean,
  responseMs?: number
): Promise<{
  nextReviewISO: string
  leitnerBox: 1 | 2 | 3 | 4 | 5
  stability: number
  isLeech: boolean
}> {
  const scheduled = await scheduleReview({ wordId, gotIt, responseMs, mode: 'flashcard' })
  return {
    nextReviewISO: scheduled.next_review,
    leitnerBox: scheduled.leitner_box,
    stability: scheduled.stability,
    isLeech: scheduled.isLeech,
  }
}
