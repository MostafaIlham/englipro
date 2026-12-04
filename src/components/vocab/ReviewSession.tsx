import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Loader2,
  Newspaper,
  RotateCcw,
  Undo2,
  Volume2,
  X,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { useDailySummary } from '../../hooks/useDailySummary'
import { computeFsrsGrade, previewFsrsIntervals, type FsrsRating } from '../../lib/fsrsScheduler'
import { recordStreakIfEligible } from '../../lib/streak'
import {
  fetchDueWordsForRevision,
  gradeWordRpc,
  type DueRevisionWordRow,
  type WordOriginType,
} from '../../lib/wordRevisionRpc'

export interface ReviewSessionProps {
  scopeType?: 'all' | WordOriginType
  originId?: string | null
  publication?: string | null
  onExit: () => void
  onBackToVault: () => void
}

interface UndoSnapshot {
  queue: DueRevisionWordRow[]
  completedCount: number
  card: DueRevisionWordRow
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

function toBanglaNumber(n: number): string {
  return String(Math.max(0, Math.trunc(n))).replace(
    /\d/g,
    (d) => BN_DIGITS[Number(d)] ?? d,
  )
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function maskTargetWordInSentence(sentence: string, word: string): string {
  const clean = word.trim()
  if (!clean) return sentence
  const pattern = new RegExp(`\\b${escapeRegExp(clean)}\\b`, 'gi')
  if (pattern.test(sentence)) {
    return sentence.replace(pattern, '______')
  }
  return sentence
}

function renderHighlightedSentence(sentence: string, word: string) {
  const clean = word.trim()
  if (!clean) return sentence
  const regex = new RegExp(`(\\b${escapeRegExp(clean)}\\b)`, 'gi')
  const parts = sentence.split(regex)
  if (parts.length <= 1) return sentence

  return parts.map((part, idx) =>
    part.toLowerCase() === clean.toLowerCase() ? (
      <mark
        key={`${part}-${idx}`}
        className="bg-leaf-soft text-brand-900 font-semibold px-1 rounded"
      >
        {part}
      </mark>
    ) : (
      <span key={`${part}-${idx}`}>{part}</span>
    ),
  )
}

function deriveScopeLabel(
  scopeType: 'all' | WordOriginType,
  originId: string | null | undefined,
  publication: string | null | undefined,
  rows: DueRevisionWordRow[],
): string {
  if (originId && rows[0]?.origin_title?.trim()) {
    return rows[0].origin_title.trim()
  }
  if (publication && rows[0]?.publication?.trim()) {
    return rows[0].publication.trim()
  }
  switch (scopeType) {
    case 'book':
      return 'বই'
    case 'newspaper':
      return 'পত্রিকা'
    case 'journal':
      return 'জার্নাল'
    case 'passage':
      return 'প্যাসেজ'
    case 'wotd':
      return 'দৈনিক শব্দ'
    case 'all':
    default:
      return 'সব শব্দ'
  }
}

export default function ReviewSession({
  scopeType = 'all',
  originId = null,
  publication = null,
  onExit,
  onBackToVault,
}: ReviewSessionProps) {
  const { user } = useAuth()
  const {
    dueReviewsCount,
    reviewsDoneToday,
    optimisticDecrementDue,
    refresh: refreshSummary,
  } = useDailySummary()

  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [queue, setQueue] = useState<DueRevisionWordRow[]>([])
  const [initialTotal, setInitialTotal] = useState(0)
  const [completedCount, setCompletedCount] = useState(0)
  const [scopeLabel, setScopeLabel] = useState(() =>
    deriveScopeLabel(scopeType, originId, publication, []),
  )
  const [revealed, setRevealed] = useState(false)
  const [grading, setGrading] = useState(false)
  const [gradeError, setGradeError] = useState<string | null>(null)
  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null)
  const [sessionFinished, setSessionFinished] = useState(false)

  const sessionIdRef = useRef<string>(crypto.randomUUID())
  const revealedAtRef = useRef<number | null>(null)
  const streakTriggeredRef = useRef(false)
  const reviewsDoneSessionRef = useRef(0)

  const loadBatch = useCallback(async () => {
    setLoading(true)
    setErrorMsg(null)
    setGradeError(null)
    setRevealed(false)
    setUndoSnapshot(null)
    setSessionFinished(false)
    sessionIdRef.current = crypto.randomUUID()
    revealedAtRef.current = null

    try {
      const rows = await fetchDueWordsForRevision({
        scopeType,
        originId,
        publication,
        limit: 10,
      })
      setQueue(rows)
      setInitialTotal(rows.length)
      setCompletedCount(0)
      setScopeLabel(deriveScopeLabel(scopeType, originId, publication, rows))
    } catch (err) {
      console.error('Failed to fetch due revision words:', err)
      setErrorMsg('রিভিশন শব্দ লোড করা যায়নি। আবার চেষ্টা করুন।')
    } finally {
      setLoading(false)
    }
  }, [scopeType, originId, publication])

  useEffect(() => {
    if (!user) {
      setLoading(false)
      return
    }
    void loadBatch()
  }, [user, loadBatch])

  const currentCard = queue[0] ?? null

  const intervalPreviews = useMemo(
    () =>
      currentCard
        ? previewFsrsIntervals(currentCard.fsrs_card, currentCard.leitner_box)
        : null,
    [currentCard],
  )

  const playAudio = useCallback((word: string) => {
    if ('speechSynthesis' in window && word) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(word)
      utterance.lang = 'en-US'
      utterance.rate = 0.9
      window.speechSynthesis.speak(utterance)
    }
  }, [])

  const handleReveal = () => {
    setRevealed(true)
    revealedAtRef.current = Date.now()
    setGradeError(null)
  }

  const handleUndo = () => {
    if (!undoSnapshot || grading) return
    setQueue(undoSnapshot.queue)
    setCompletedCount(undoSnapshot.completedCount)
    setSessionFinished(false)
    setRevealed(true)
    revealedAtRef.current = Date.now()
    setGradeError(null)
    setUndoSnapshot(null)
  }

  const handleGrade = async (rating: FsrsRating) => {
    if (!currentCard || grading || !user) return

    setGrading(true)
    setGradeError(null)

    const latencyMs =
      revealedAtRef.current !== null
        ? Math.max(0, Date.now() - revealedAtRef.current)
        : null

    const scheduled = computeFsrsGrade(
      currentCard.fsrs_card,
      rating,
      currentCard.leitner_box,
    )

    try {
      await gradeWordRpc({
        wordId: currentCard.word_id,
        rating,
        eventId: crypto.randomUUID(),
        fsrsCard: scheduled.fsrsCard,
        leitnerBox: scheduled.leitnerBox,
        nextReview: scheduled.nextReview,
        sessionId: sessionIdRef.current,
        latencyMs,
      })

      navigator.vibrate?.(8)

      const snapshot: UndoSnapshot = {
        queue: [...queue],
        completedCount,
        card: currentCard,
      }
      setUndoSnapshot(snapshot)

      const rest = queue.slice(1)

      if (rating === 'again') {
        const updatedCard: DueRevisionWordRow = {
          ...currentCard,
          fsrs_card: scheduled.fsrsCard,
          leitner_box: scheduled.leitnerBox,
          next_review: scheduled.nextReview,
        }
        const insertIndex = Math.min(rest.length, 3)
        const nextQueue = [
          ...rest.slice(0, insertIndex),
          updatedCard,
          ...rest.slice(insertIndex),
        ]
        setQueue(nextQueue)
        setRevealed(false)
        revealedAtRef.current = null
      } else {
        const nextCompleted = completedCount + 1
        setQueue(rest)
        setCompletedCount(nextCompleted)
        optimisticDecrementDue()
        reviewsDoneSessionRef.current += 1

        const totalDoneToday = reviewsDoneToday + 1
        const dueAtStart = dueReviewsCount + reviewsDoneToday
        const eligibleForStreak =
          dueAtStart > 0 && totalDoneToday >= Math.min(5, dueAtStart)

        if (eligibleForStreak && !streakTriggeredRef.current) {
          streakTriggeredRef.current = true
          void recordStreakIfEligible(user.id)
        }

        if (rest.length === 0) {
          setSessionFinished(true)
          void refreshSummary()
        } else {
          setRevealed(false)
          revealedAtRef.current = null
        }
      }
    } catch (err) {
      console.error('Error grading word:', err)
      setGradeError('গ্রেড সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।')
    } finally {
      setGrading(false)
    }
  }

  // ── Loading State ──────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen bg-paper flex items-center justify-center px-4">
        <div className="text-center space-y-3">
          <Loader2 size={28} className="animate-spin text-brand mx-auto" />
          <p className="text-xs font-semibold text-ink-2">
            রিভিশন কার্ড প্রস্তুত হচ্ছে...
          </p>
        </div>
      </div>
    )
  }

  // ── Error State ────────────────────────────────────────────────────────
  if (errorMsg) {
    return (
      <div className="min-h-screen bg-paper flex items-center justify-center px-4">
        <div className="max-w-sm w-full bg-surface border border-ink/10 rounded-hero p-6 text-center space-y-4 shadow-e1">
          <p className="text-sm font-semibold text-terra">{errorMsg}</p>
          <div className="flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onExit}
              className="px-4 py-2 rounded-full border border-ink/15 text-xs font-semibold text-ink press"
            >
              ফিরে যান
            </button>
            <button
              type="button"
              onClick={() => void loadBatch()}
              className="px-4 py-2 rounded-full bg-brand text-white text-xs font-semibold press"
            >
              আবার চেষ্টা করুন
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ── Empty Queue (Initial or Session Complete) ──────────────────────────
  if (sessionFinished || !currentCard) {
    const hasMoreGlobalDue = dueReviewsCount > 0

    return (
      <div className="min-h-screen bg-paper flex flex-col">
        <header className="max-w-md w-full mx-auto px-4 pt-4 flex items-center justify-between">
          <button
            type="button"
            onClick={onExit}
            aria-label="রিভিশন বন্ধ করুন"
            className="w-10 h-10 rounded-full bg-surface border border-ink/10 shadow-e1 flex items-center justify-center text-ink press"
          >
            <X size={18} />
          </button>
          <span className="text-xs font-semibold text-ink-2 truncate max-w-[200px]">
            রিভিশন • {scopeLabel}
          </span>
          <button
            type="button"
            onClick={handleUndo}
            disabled={!undoSnapshot || grading}
            aria-label="আগের কার্ডে ফিরুন"
            className="px-3 py-1.5 rounded-full bg-surface border border-ink/10 text-xs font-semibold text-ink inline-flex items-center gap-1 disabled:opacity-35 press"
          >
            <Undo2 size={14} />
            <span>Undo</span>
          </button>
        </header>

        <div className="flex-1 flex items-center justify-center px-4 pb-12">
          <div className="max-w-md w-full bg-surface border border-ink/10 rounded-hero p-7 text-center space-y-5 shadow-e2 animate-fade-in">
            <div className="w-14 h-14 rounded-full bg-leaf-soft text-brand flex items-center justify-center mx-auto">
              <CheckCircle2 size={28} />
            </div>

            <div className="space-y-1.5">
              <h1 className="font-serif text-2xl font-bold text-ink">
                {sessionFinished
                  ? 'সেশন সম্পন্ন ✓'
                  : 'আজকের রিভিশন শেষ ✓'}
              </h1>
              <p className="text-xs text-ink-2 leading-relaxed">
                {sessionFinished
                  ? `${toBanglaNumber(completedCount)}টি শব্দের রিভিশন সফলভাবে সংরক্ষণ হয়েছে।`
                  : `${scopeLabel}-এ এই মুহূর্তে কোনো বকেয়া রিভিশন শব্দ নেই।`}
              </p>
              {hasMoreGlobalDue && (
                <p className="text-xs font-semibold text-brand pt-1">
                  আরও {toBanglaNumber(dueReviewsCount)}টি শব্দ রিভিশনের জন্য বাকি আছে
                </p>
              )}
            </div>

            <div className="space-y-2.5 pt-1">
              {hasMoreGlobalDue && (
                <button
                  type="button"
                  onClick={() => void loadBatch()}
                  className="w-full h-12 rounded-full bg-brand text-white text-sm font-semibold shadow-e1 inline-flex items-center justify-center gap-2 press"
                >
                  <span>আরও রিভিশন করুন</span>
                  <ArrowRight size={16} />
                </button>
              )}

              <button
                type="button"
                onClick={onBackToVault}
                className={`w-full h-12 rounded-full text-sm font-semibold inline-flex items-center justify-center gap-2 press ${
                  hasMoreGlobalDue
                    ? 'bg-surface-2 text-ink border border-ink/10'
                    : 'bg-brand text-white shadow-e1'
                }`}
              >
                <span>শব্দভাণ্ডারে ফিরুন</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // ── Active Card View ───────────────────────────────────────────────────
  const displayIndex = Math.min(initialTotal, completedCount + 1)
  const progressPct =
    initialTotal > 0 ? Math.min(100, (completedCount / initialTotal) * 100) : 0
  const sourceLabel =
    currentCard.origin_title?.trim() || currentCard.publication?.trim() || null
  const sentenceSource =
    currentCard.context_sentence?.trim() || currentCard.example_en?.trim() || null
  const clozeSentence = currentCard.context_sentence?.trim()
    ? maskTargetWordInSentence(currentCard.context_sentence.trim(), currentCard.word)
    : null

  return (
    <div className="min-h-screen bg-paper flex flex-col">
      <div className="max-w-md w-full mx-auto px-4 pt-4 pb-8 flex-1 flex flex-col justify-between gap-5">
        {/* Top Session Header */}
        <header className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onExit}
              aria-label="রিভিশন বন্ধ করুন"
              className="w-10 h-10 rounded-full bg-surface border border-ink/10 shadow-e1 flex items-center justify-center text-ink shrink-0 press"
            >
              <X size={18} />
            </button>

            <p className="text-xs font-semibold text-ink-2 text-center truncate px-2 tabular-nums">
              রিভিশন • {scopeLabel} • {toBanglaNumber(displayIndex)}/{toBanglaNumber(initialTotal)}
            </p>

            <button
              type="button"
              onClick={handleUndo}
              disabled={!undoSnapshot || grading}
              aria-label="আগের কার্ড ফিরিয়ে আনুন"
              className="px-3 py-2 rounded-full bg-surface border border-ink/10 shadow-e1 text-xs font-semibold text-ink inline-flex items-center gap-1 shrink-0 disabled:opacity-35 press"
            >
              <Undo2 size={14} />
              <span>Undo</span>
            </button>
          </div>

          <div className="h-1.5 w-full rounded-full bg-brand-100 overflow-hidden">
            <div
              className="h-full rounded-full bg-brand transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </header>

        {/* Card Stage (150ms Crisp Fade Reveal — Zero Heavy 3D Flip) */}
        <main className="flex-1 flex flex-col justify-center">
          <div className="rounded-hero bg-surface border border-ink/10 shadow-e2 p-6 space-y-5">
            {/* Top Card Metadata + Audio */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                {currentCard.part_of_speech && (
                  <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-surface-2 text-ink-2">
                    {currentCard.part_of_speech}
                  </span>
                )}
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-leaf-soft text-brand-900 tabular-nums">
                  Box {currentCard.leitner_box}
                </span>
              </div>

              <button
                type="button"
                onClick={() => playAudio(currentCard.word)}
                aria-label="উচ্চারণ শুনুন"
                title="উচ্চারণ শুনুন"
                className="w-10 h-10 rounded-full bg-brand-50 text-brand flex items-center justify-center shrink-0 press"
              >
                <Volume2 size={18} />
              </button>
            </div>

            {/* Word Headword + Phonetic */}
            <div className="text-center space-y-1.5 py-1">
              <h1 className="font-serif font-bold text-3xl sm:text-4xl text-ink tracking-tight break-words">
                {currentCard.word}
              </h1>
              {currentCard.phonetic && (
                <p className="text-xs font-medium text-ink-3">
                  {currentCard.phonetic}
                </p>
              )}
            </div>

            {/* Front Context Cloze vs Revealed Back */}
            {!revealed ? (
              <div className="transition-all duration-150 ease-out opacity-100 translate-y-0 space-y-3">
                {clozeSentence ? (
                  <blockquote className="border-l-[3px] border-brand bg-paper/70 rounded-r-xl px-3.5 py-2.5 font-serif text-sm text-ink-2 leading-relaxed">
                    {clozeSentence}
                  </blockquote>
                ) : (
                  <p className="text-center text-xs text-ink-3 py-2">
                    শব্দটির বাংলা অর্থ মনে করার চেষ্টা করুন
                  </p>
                )}
              </div>
            ) : (
              <div className="transition-all duration-150 ease-out opacity-100 translate-y-0 pt-3 border-t border-ink/10 space-y-3.5">
                <p className="font-sans font-bold text-xl sm:text-2xl text-brand-900 leading-snug text-center">
                  {currentCard.bangla_meaning}
                </p>

                {sentenceSource && (
                  <blockquote className="border-l-[3px] border-brand bg-paper/70 rounded-r-xl px-3.5 py-2.5 font-serif text-sm text-ink-2 leading-relaxed">
                    {renderHighlightedSentence(sentenceSource, currentCard.word)}
                  </blockquote>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  {sourceLabel && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-surface-2 text-ink-2">
                      {currentCard.origin_type === 'book' ? (
                        <BookOpen size={12} className="text-brand shrink-0" />
                      ) : (
                        <Newspaper size={12} className="text-brand shrink-0" />
                      )}
                      <span className="max-w-[180px] truncate">{sourceLabel}</span>
                    </span>
                  )}

                  {currentCard.synonyms?.slice(0, 4).map((syn) => (
                    <span
                      key={syn}
                      className="px-2.5 py-1 rounded-full text-xs bg-brand-50 text-brand font-medium"
                    >
                      {syn}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </main>

        {/* Bottom Action Footer */}
        <footer className="space-y-2.5">
          {gradeError && (
            <p className="text-xs font-semibold text-terra text-center">
              {gradeError}
            </p>
          )}

          {!revealed ? (
            <button
              type="button"
              onClick={handleReveal}
              className="w-full h-14 rounded-2xl bg-brand text-white font-bold text-sm shadow-e1 flex items-center justify-center gap-2 press"
            >
              <RotateCcw size={16} />
              <span>উত্তর দেখুন</span>
            </button>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              <button
                type="button"
                disabled={grading}
                onClick={() => void handleGrade('again')}
                className="h-16 rounded-2xl bg-terra-soft text-terra border border-terra/20 flex flex-col items-center justify-center gap-0.5 px-1 press disabled:opacity-50"
              >
                <span className="text-xs font-bold leading-tight">আবার</span>
                <span className="text-xs font-medium opacity-85 tabular-nums leading-tight">
                  {intervalPreviews?.again ?? '১০ মি.'}
                </span>
              </button>

              <button
                type="button"
                disabled={grading}
                onClick={() => void handleGrade('hard')}
                className="h-16 rounded-2xl bg-gold-soft text-gold-ink border border-gold/25 flex flex-col items-center justify-center gap-0.5 px-1 press disabled:opacity-50"
              >
                <span className="text-xs font-bold leading-tight">কঠিন</span>
                <span className="text-xs font-medium opacity-85 tabular-nums leading-tight">
                  {intervalPreviews?.hard ?? '১ দিন'}
                </span>
              </button>

              <button
                type="button"
                disabled={grading}
                onClick={() => void handleGrade('good')}
                className="h-16 rounded-2xl bg-brand text-white shadow-e1 flex flex-col items-center justify-center gap-0.5 px-1 press disabled:opacity-50"
              >
                <span className="text-xs font-bold leading-tight">পারি</span>
                <span className="text-xs font-medium text-white/85 tabular-nums leading-tight">
                  {intervalPreviews?.good ?? '৩ দিন'}
                </span>
              </button>

              <button
                type="button"
                disabled={grading}
                onClick={() => void handleGrade('easy')}
                className="h-16 rounded-2xl bg-leaf-soft text-brand-900 border border-brand/25 flex flex-col items-center justify-center gap-0.5 px-1 press disabled:opacity-50"
              >
                <span className="text-xs font-bold leading-tight">সহজ</span>
                <span className="text-xs font-medium opacity-85 tabular-nums leading-tight">
                  {intervalPreviews?.easy ?? '৭ দিন'}
                </span>
              </button>
            </div>
          )}
        </footer>
      </div>
    </div>
  )
}
