import {
  DefaultScheduler,
  Rating,
  State,
  createEmptyCard,
  fsrs,
  type Card,
  type DefaultSchedulerCard,
  type Grade,
} from 'ts-fsrs'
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

export type FsrsRating = 'again' | 'hard' | 'good' | 'easy'

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

function toBanglaDigits(value: number): string {
  return String(Math.max(0, Math.round(value))).replace(
    /\d/g,
    (d) => BN_DIGITS[Number(d)] ?? d,
  )
}

const FSRS_RATING_MAP: Record<FsrsRating, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
}

const LEGACY_BOX_SEEDS: Record<number, { stability: number; days: number }> = {
  2: { stability: 2.2, days: 2 },
  3: { stability: 5.0, days: 4 },
  4: { stability: 10.5, days: 8 },
  5: { stability: 22.0, days: 16 },
}

function parseOptionalDate(val: unknown): Date | undefined {
  if (val instanceof Date && Number.isFinite(val.getTime())) {
    return val
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val)
    if (Number.isFinite(parsed.getTime())) {
      return parsed
    }
  }
  return undefined
}

function toValidState(rawState: unknown): State {
  if (
    rawState === State.New ||
    rawState === State.Learning ||
    rawState === State.Review ||
    rawState === State.Relearning
  ) {
    return rawState
  }
  return State.New
}

export function formatDhakaDate(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(date)
}

export function formatBanglaInterval(
  dueDate: Date,
  now: Date,
  rating?: FsrsRating,
): string {
  const diffMs = Math.max(0, dueDate.getTime() - now.getTime())
  const mins = Math.round(diffMs / 60000)
  if (mins < 60) {
    return `${toBanglaDigits(Math.max(1, mins))} মি.`
  }
  const hours = Math.round(diffMs / 3600000)
  if (hours < 24) {
    return rating === 'again'
      ? `${toBanglaDigits(Math.max(1, hours))} ঘ.`
      : '১ দিন'
  }
  const days = Math.max(1, Math.round(diffMs / 86400000))
  if (days < 30) {
    return `${toBanglaDigits(days)} দিন`
  }
  const months = Math.max(1, Math.round(days / 30))
  return `${toBanglaDigits(months)} মাস`
}

export function hydrateFsrsCard(
  raw: Record<string, unknown> | null,
  fallbackBox?: number,
): Card {
  const now = new Date()

  if (raw && typeof raw === 'object') {
    const due = parseOptionalDate(raw.due)
    const stability = Number(raw.stability)
    const difficulty = Number(raw.difficulty)
    const reps = Number(raw.reps)
    const lapses = Number(raw.lapses)

    if (
      due &&
      Number.isFinite(stability) &&
      Number.isFinite(difficulty) &&
      Number.isFinite(reps) &&
      Number.isFinite(lapses)
    ) {
      const scheduledDaysRaw = Number(raw.scheduled_days)
      const learningStepsRaw = Number(raw.learning_steps)
      const lastReview = parseOptionalDate(raw.last_review)
      return {
        due,
        stability: Math.max(0, stability),
        difficulty: Math.max(0, difficulty),
        scheduled_days: Number.isFinite(scheduledDaysRaw) ? scheduledDaysRaw : 0,
        learning_steps: Number.isFinite(learningStepsRaw) ? learningStepsRaw : 0,
        reps: Math.max(0, Math.trunc(reps)),
        lapses: Math.max(0, Math.trunc(lapses)),
        state: toValidState(raw.state),
        ...(lastReview ? { last_review: lastReview } : {}),
      }
    }
  }

  const fresh = createEmptyCard(now)
  const boxNum = fallbackBox ? Math.trunc(fallbackBox) : 1
  if (boxNum > 1) {
    const clamped = Math.min(5, Math.max(2, boxNum))
    const seed = LEGACY_BOX_SEEDS[clamped]
    return {
      ...fresh,
      state: State.Review,
      stability: seed.stability,
      difficulty: 5,
      reps: clamped,
      scheduled_days: seed.days,
      last_review: new Date(now.getTime() - seed.days * 86400000),
      due: now,
    }
  }

  return fresh
}

function createRevisionFsrs() {
  return fsrs({
    request_retention: getDesiredRetention(),
    maximum_interval: getMaxIntervalDays(),
    enable_short_term: true,
    enable_fuzz: false,
  })
}

export function previewFsrsIntervals(
  existingCard: Record<string, unknown> | null,
  fallbackBox?: number,
): Record<FsrsRating, string> {
  const now = new Date()
  const card = hydrateFsrsCard(existingCard, fallbackBox)
  const scheduler = createRevisionFsrs()
  const preview = scheduler.repeat(card, now)

  return {
    again: formatBanglaInterval(preview[Rating.Again].card.due, now, 'again'),
    hard: formatBanglaInterval(preview[Rating.Hard].card.due, now, 'hard'),
    good: formatBanglaInterval(preview[Rating.Good].card.due, now, 'good'),
    easy: formatBanglaInterval(preview[Rating.Easy].card.due, now, 'easy'),
  }
}

export function computeFsrsGrade(
  existingCard: Record<string, unknown> | null,
  rating: FsrsRating,
  fallbackBox?: number,
): { fsrsCard: Record<string, unknown>; leitnerBox: number; nextReview: string } {
  const now = new Date()
  const card = hydrateFsrsCard(existingCard, fallbackBox)
  const scheduler = createRevisionFsrs()
  const result = scheduler.next(card, now, FSRS_RATING_MAP[rating])
  const nextCard = result.card

  const elapsedMs = Math.max(0, nextCard.due.getTime() - now.getTime())
  const computedDays = Math.max(
    nextCard.scheduled_days,
    Math.round(elapsedMs / 86400000),
  )

  let leitnerBox = 1
  if (rating === 'again') {
    leitnerBox = 1
  } else if (computedDays < 3) {
    leitnerBox = 1
  } else if (computedDays < 7) {
    leitnerBox = 2
  } else if (computedDays < 15) {
    leitnerBox = 3
  } else if (computedDays < 35) {
    leitnerBox = 4
  } else {
    leitnerBox = 5
  }

  const todayDhaka = formatDhakaDate(now)
  let nextReview: string
  if (rating === 'again') {
    nextReview = todayDhaka
  } else {
    const dueDhaka = formatDhakaDate(nextCard.due)
    nextReview =
      dueDhaka > todayDhaka ? dueDhaka : addDhakaDaysISO(todayDhaka, 1)
  }

  const fsrsCard: Record<string, unknown> = {
    due: nextCard.due.toISOString(),
    stability: nextCard.stability,
    difficulty: nextCard.difficulty,
    scheduled_days: nextCard.scheduled_days,
    learning_steps: nextCard.learning_steps,
    reps: nextCard.reps,
    lapses: nextCard.lapses,
    state: nextCard.state,
    last_review: (nextCard.last_review ?? now).toISOString(),
  }

  return {
    fsrsCard,
    leitnerBox,
    nextReview,
  }
}
