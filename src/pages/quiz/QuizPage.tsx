import { useState, useEffect, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Trophy, Zap, BookMarked, AlertTriangle, Sparkles,
  CheckCircle2, XCircle, Volume2, ArrowRight, RotateCcw,
  Clock, Loader2, Play, History, Check, type LucideIcon
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useDailySummary } from '../../hooks/useDailySummary'
import { getDhakaTodayISO } from '../../lib/dhakaDate'
import { applyQuizResult } from '../../lib/quizSrs'
import { recordStreakIfEligible } from '../../lib/streak'
import {
  buildSmartQuizQuestions,
  fetchQuizCandidatePool,
} from '../../lib/quizDistractors'
import {
  VOCAB_TRACKS,
  getDedicatedTrackTopics,
  getVocabTrack,
  matchesVocabTrackSource,
} from '../../lib/vocabTracks'
import type { DictionaryWord, QuizSession } from '../../types'
import {
  type ConcreteQuestionType,
  type GeneratedQuestion,
  type QuizQuestionMode,
  type QuizSourceType,
} from '../../lib/quizGenerator'
import Logo from '../../components/Logo'
import { ProgressRing } from '../../components/ui/ProgressRing'
import { Skeleton } from '../../components/ui/Skeleton'

type ScreenMode = 'setup' | 'playing' | 'report'
type QuizCountOption = 5 | 10 | 20

const QUIZ_COUNT_STORAGE_KEY = 'englipro_quiz_count'
const QUIZ_COUNT_OPTIONS: readonly QuizCountOption[] = [5, 10, 20]

function getStoredQuizCount(): QuizCountOption {
  try {
    const raw = localStorage.getItem(QUIZ_COUNT_STORAGE_KEY)
    const parsed = Number(raw)
    if (parsed === 5 || parsed === 10 || parsed === 20) {
      return parsed
    }
  } catch {
    // Ignore storage read issues
  }
  return 10
}

function toBnDigits(value: number): string {
  const bn = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']
  return String(value).replace(/\d/g, d => bn[Number(d)])
}

function filterWordsForTrack(words: DictionaryWord[], trackId: string): DictionaryWord[] {
  const track = getVocabTrack(trackId)
  if (track.topicFilter === null) return words
  if (track.topicFilter === 'general') {
    const dedicatedTopics = getDedicatedTrackTopics()
    return words.filter(w => !w.topic || !dedicatedTopics.includes(w.topic))
  }
  return words.filter(w => w.topic === track.topicFilter)
}

interface JoinedUserWordRow {
  is_saved: boolean | null
  is_seen: boolean | null
  drip_set: number | null
  leitner_box: number | null
  next_review: string | null
  source: string | null
  word: DictionaryWord | DictionaryWord[] | null
}

interface JoinedWeakAnswerRow {
  word: DictionaryWord | DictionaryWord[] | null
}

interface AnswerRecord {
  question: GeneratedQuestion
  selectedOption: string
  isCorrect: boolean
  timeSecs: number
}

export default function QuizPage() {
  const { user, profile } = useAuth()
  const { dueReviewsCount, refresh: refreshSummary } = useDailySummary()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  const [screen, setScreen] = useState<ScreenMode>('setup')
  const [loadingPool, setLoadingPool] = useState(true)
  const [startingQuiz, setStartingQuiz] = useState(false)

  // Word pools
  const [allBank, setAllBank] = useState<DictionaryWord[]>([])
  const [dueWords, setDueWords] = useState<DictionaryWord[]>([])
  const [todayWords, setTodayWords] = useState<DictionaryWord[]>([])
  const [savedWords, setSavedWords] = useState<DictionaryWord[]>([])
  const [weakWords, setWeakWords] = useState<DictionaryWord[]>([])
  const [wordBoxById, setWordBoxById] = useState<Map<string, number>>(() => new Map())
  const [recentSessions, setRecentSessions] = useState<QuizSession[]>([])

  // Setup choices
  const [quizType, setQuizType] = useState<QuizSourceType>('all')
  const [selectedTrack, setSelectedTrack] = useState<string>(profile?.daily_track || 'general')
  const [questionMode, setQuestionMode] = useState<QuizQuestionMode>('mixed')
  const [questionCount, setQuestionCount] = useState<QuizCountOption>(getStoredQuizCount)
  const [setupError, setSetupError] = useState<string | null>(null)

  // Active quiz state
  const [questions, setQuestions] = useState<GeneratedQuestion[]>([])
  const [currentIdx, setCurrentIdx] = useState(0)
  const [selectedOption, setSelectedOption] = useState<string | null>(null)
  const [answers, setAnswers] = useState<AnswerRecord[]>([])
  const [elapsedSecs, setElapsedSecs] = useState(0)
  const [savingReport, setSavingReport] = useState(false)
  const [isRetryPass, setIsRetryPass] = useState(false)

  const questionStartRef = useRef<number>(Date.now())
  const timerRef = useRef<number | null>(null)
  const trackManuallyChangedRef = useRef<boolean>(false)
  const defaultSourcePickedRef = useRef<boolean>(false)
  const answeredWordIdsRef = useRef<Set<string>>(new Set())
  const pendingSrsRef = useRef<Promise<void>[]>([])
  const reviewedDueInSessionRef = useRef<boolean>(false)
  const sessionCandidatePoolRef = useRef<DictionaryWord[]>([])

  useEffect(() => {
    if (!trackManuallyChangedRef.current && profile?.daily_track) {
      setSelectedTrack(profile.daily_track)
    }
  }, [profile?.daily_track])

  // Load word pools & recent sessions
  const loadQuizData = async () => {
    setLoadingPool(true)
    try {
      const { data: dictData } = await supabase
        .from('dictionary')
        .select('*')
        .order('created_at', { ascending: true })

      const bank = (dictData || []) as DictionaryWord[]
      setAllBank(bank)

      if (user) {
        const today = getDhakaTodayISO()
        const activeTrack = profile?.daily_track || 'general'

        // 1. User words (due reviews, today's drip set & saved words)
        const { data: uWords } = await supabase
          .from('user_words')
          .select('is_saved, is_seen, drip_set, leitner_box, next_review, source, word:dictionary(*)')
          .eq('user_id', user.id)

        let nextDueWords: DictionaryWord[] = []
        let nextTodayWords: DictionaryWord[] = []

        if (uWords) {
          const normalized = (uWords as JoinedUserWordRow[])
            .map(r => ({
              ...r,
              word: Array.isArray(r.word) ? r.word[0] : r.word,
            }))
            .filter((r): r is JoinedUserWordRow & { word: DictionaryWord } => Boolean(r.word))

          const nextBoxMap = new Map<string, number>()
          for (const row of normalized) {
            nextBoxMap.set(row.word.id, row.leitner_box ?? 1)
          }
          setWordBoxById(nextBoxMap)

          nextDueWords = normalized
            .filter(
              r =>
                r.is_seen === true &&
                r.next_review !== null &&
                r.next_review <= today
            )
            .map(r => r.word)
          setDueWords(nextDueWords)

          const trackDripRows = normalized.filter(
            r =>
              r.drip_set !== null &&
              r.drip_set !== undefined &&
              matchesVocabTrackSource(r.source, activeTrack)
          )
          if (trackDripRows.length > 0) {
            const maxSet = Math.max(...trackDripRows.map(r => r.drip_set ?? 0))
            nextTodayWords = trackDripRows
              .filter(r => r.drip_set === maxSet)
              .map(r => r.word)
            setTodayWords(nextTodayWords)
          } else {
            setTodayWords([])
          }

          setSavedWords(normalized.filter(r => r.is_saved).map(r => r.word))
        } else {
          setWordBoxById(new Map())
          setDueWords([])
          setTodayWords([])
          setSavedWords([])
        }

        // Default source selection on initial load or explicit ?source=due
        const requestedSource = searchParams.get('source')
        if (requestedSource === 'due' && nextDueWords.length > 0) {
          setQuizType('due')
          defaultSourcePickedRef.current = true
        } else if (!defaultSourcePickedRef.current) {
          if (nextDueWords.length > 0) {
            setQuizType('due')
          } else if (nextTodayWords.length > 0) {
            setQuizType('today')
          } else {
            setQuizType('all')
          }
          defaultSourcePickedRef.current = true
        }

        // 2. Weak words (words answered incorrectly in previous quizzes)
        const { data: wrongAns } = await supabase
          .from('quiz_answers')
          .select('word:dictionary(*)')
          .eq('user_id', user.id)
          .eq('is_correct', false)
          .order('answered_at', { ascending: false })
          .limit(30)

        if (wrongAns) {
          const seen = new Set<string>()
          const uniqueWeak: DictionaryWord[] = []
          ;(wrongAns as JoinedWeakAnswerRow[]).forEach(r => {
            const w = Array.isArray(r.word) ? r.word[0] : r.word
            if (w && !seen.has(w.id)) {
              seen.add(w.id)
              uniqueWeak.push(w)
            }
          })
          setWeakWords(uniqueWeak)
        }

        // 3. Recent quiz sessions
        const { data: sessData } = await supabase
          .from('quiz_sessions')
          .select('*')
          .eq('user_id', user.id)
          .order('started_at', { ascending: false })
          .limit(5)

        if (sessData) setRecentSessions(sessData as QuizSession[])
      } else {
        setWordBoxById(new Map())
        setDueWords([])
        setTodayWords([])
        setSavedWords([])
        setWeakWords([])
        setQuizType('all')
      }
    } catch (err) {
      console.error('Error loading quiz pools:', err)
    } finally {
      setLoadingPool(false)
    }
  }

  useEffect(() => {
    loadQuizData()
  }, [user, profile?.daily_track])

  // Quiz timer while playing
  useEffect(() => {
    if (screen === 'playing') {
      timerRef.current = window.setInterval(() => {
        setElapsedSecs(s => s + 1)
      }, 1000)
    } else if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
    }
  }, [screen])

  const playAudio = (text: string) => {
    if ('speechSynthesis' in window && text) {
      window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(text)
      u.lang = 'en-US'
      u.rate = 0.9
      window.speechSynthesis.speak(u)
    }
  }

  const wordBankPool = filterWordsForTrack(allBank, selectedTrack)

  const getPoolForType = (type: QuizSourceType): DictionaryWord[] => {
    if (type === 'due') return dueWords
    if (type === 'today') return todayWords
    if (type === 'saved') return savedWords
    if (type === 'weak') return weakWords
    return wordBankPool
  }

  const handleSelectQuestionCount = (count: QuizCountOption) => {
    setQuestionCount(count)
    try {
      localStorage.setItem(QUIZ_COUNT_STORAGE_KEY, String(count))
    } catch {
      // Ignore storage write issues
    }
  }

  const startQuiz = async (overrideWords?: DictionaryWord[], overrideType?: QuizSourceType) => {
    setSetupError(null)
    const activeType = overrideType || quizType
    if (overrideType) {
      setQuizType(overrideType)
    }
    const pool = overrideWords || getPoolForType(activeType)

    if (pool.length === 0) {
      setSetupError('এই বিভাগে কুইজ দেওয়ার মতো পর্যাপ্ত শব্দ এখনো নেই। অন্য একটি বিভাগ বা ট্র্যাক বেছে নিন।')
      return
    }

    setStartingQuiz(true)
    try {
      const trackForPool = activeType === 'all' ? selectedTrack : profile?.daily_track || 'general'
      const fetchedPool = await fetchQuizCandidatePool({
        trackId: trackForPool,
        limit: 200,
      })

      // Ensure at least 4 distinct words in candidatePool for 3 distractors
      const candidatePool =
        fetchedPool.length >= 4
          ? fetchedPool
          : allBank.length > 0
          ? [...fetchedPool, ...allBank]
          : pool

      sessionCandidatePoolRef.current = candidatePool

      const generated = buildSmartQuizQuestions({
        targetWords: pool,
        candidatePool,
        mode: questionMode,
        limit: Math.min(questionCount, pool.length),
        boxByWordId: wordBoxById,
      })

      answeredWordIdsRef.current = new Set()
      pendingSrsRef.current = []
      reviewedDueInSessionRef.current = false
      setIsRetryPass(false)
      setQuestions(generated)
      setCurrentIdx(0)
      setSelectedOption(null)
      setAnswers([])
      setElapsedSecs(0)
      questionStartRef.current = Date.now()
      setScreen('playing')
    } finally {
      setStartingQuiz(false)
    }
  }

  const startRetryQuiz = () => {
    const missedAnswers = answers.filter(a => !a.isCorrect)
    if (missedAnswers.length === 0) return

    const uniqueMissedWords: DictionaryWord[] = []
    const seenWordIds = new Set<string>()
    const avoidTypeByWordId = new Map<string, ConcreteQuestionType>()

    for (const item of missedAnswers) {
      if (!seenWordIds.has(item.question.word.id)) {
        seenWordIds.add(item.question.word.id)
        uniqueMissedWords.push(item.question.word)
        avoidTypeByWordId.set(item.question.word.id, item.question.type)
      }
    }

    const candidatePool =
      sessionCandidatePoolRef.current.length >= 4 ? sessionCandidatePoolRef.current : allBank

    const generated = buildSmartQuizQuestions({
      targetWords: uniqueMissedWords,
      candidatePool,
      mode: 'mixed',
      limit: uniqueMissedWords.length,
      boxByWordId: wordBoxById,
      avoidTypeByWordId,
    })

    answeredWordIdsRef.current = new Set()
    pendingSrsRef.current = []
    reviewedDueInSessionRef.current = false
    setIsRetryPass(true)
    setQuestions(generated)
    setCurrentIdx(0)
    setSelectedOption(null)
    setAnswers([])
    setElapsedSecs(0)
    questionStartRef.current = Date.now()
    setScreen('playing')
  }

  const handleSelectOption = (option: string) => {
    if (selectedOption !== null) return // already answered
    const q = questions[currentIdx]
    const timeSpent = Math.max(1, Math.round((Date.now() - questionStartRef.current) / 1000))
    const isCorrect = option === q.correctAnswer

    setSelectedOption(option)
    setAnswers(prev => [
      ...prev,
      {
        question: q,
        selectedOption: option,
        isCorrect,
        timeSecs: timeSpent,
      },
    ])

    const wordId = q.word.id
    // CRITICAL SRS RULE: never call applyQuizResult during post-quiz retry pass
    if (!isRetryPass && user && !wordId.startsWith('fallback-') && !answeredWordIdsRef.current.has(wordId)) {
      answeredWordIdsRef.current.add(wordId)
      const srsTask = applyQuizResult({
        userId: user.id,
        wordId,
        correct: isCorrect,
        today: getDhakaTodayISO(),
      }).then(outcome => {
        if (outcome.reviewedDueWord) {
          reviewedDueInSessionRef.current = true
        }
      })
      pendingSrsRef.current.push(srsTask)
    }
  }

  const handleNextOrFinish = async () => {
    if (currentIdx + 1 < questions.length) {
      setCurrentIdx(currentIdx + 1)
      setSelectedOption(null)
      questionStartRef.current = Date.now()
      return
    }

    // Finish quiz & save report
    setScreen('report')
    if (user && !isRetryPass) {
      setSavingReport(true)
      try {
        await Promise.all(pendingSrsRef.current)
        if (reviewedDueInSessionRef.current) {
          await recordStreakIfEligible(user.id)
          await refreshSummary()
        }

        const correctCount = answers.filter(a => a.isCorrect).length
        const scorePct = Math.round((correctCount / questions.length) * 100)
        const sessionQuizType = quizType === 'due' ? 'weak' : quizType

        const { data: sessionRow, error: sessErr } = await supabase
          .from('quiz_sessions')
          .insert({
            user_id: user.id,
            quiz_type: sessionQuizType,
            question_type: questionMode,
            total_q: questions.length,
            correct: correctCount,
            score_pct: scorePct,
            time_secs: elapsedSecs,
            completed_at: new Date().toISOString(),
          })
          .select()
          .single()

        if (!sessErr && sessionRow) {
          const answerRows = answers.map(a => ({
            session_id: sessionRow.id,
            user_id: user.id,
            word_id: a.question.word.id.startsWith('fallback-') ? null : a.question.word.id,
            question_type: a.question.type,
            user_answer: a.selectedOption,
            correct_answer: a.question.correctAnswer,
            is_correct: a.isCorrect,
            time_secs: a.timeSecs,
          }))

          await supabase.from('quiz_answers').insert(answerRows)
        }

        await loadQuizData()
      } catch (err) {
        console.error('Error saving quiz report:', err)
      } finally {
        setSavingReport(false)
      }
    }
  }

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60)
    const s = secs % 60
    return `${m}:${s < 10 ? '0' : ''}${s}`
  }

  // ── SCREEN 1: SETUP ─────────────────────────────────────────────────
  if (screen === 'setup') {
    const sourceCards: {
      id: QuizSourceType
      title: string
      sub: string
      count: number
      icon: LucideIcon
      needsLogin?: boolean
    }[] = [
      {
        id: 'due',
        title: 'আজকের রিভিশন (Due)',
        sub: 'রিভিশনের সময় হয়েছে এমন শব্দ থেকে কুইজ',
        count: dueWords.length,
        icon: RotateCcw,
        needsLogin: true,
      },
      {
        id: 'today',
        title: 'আজকের সেটের শব্দ (Daily Set)',
        sub: 'আপনার বর্তমান Daily Words সেট থেকে পরীক্ষা',
        count: todayWords.length,
        icon: Zap,
        needsLogin: true,
      },
      {
        id: 'saved',
        title: 'সংরক্ষিত শব্দ (My Saved Words)',
        sub: 'পত্রিকা পড়ে যে শব্দগুলো সেভ করেছেন',
        count: savedWords.length,
        icon: BookMarked,
        needsLogin: true,
      },
      {
        id: 'weak',
        title: 'দুর্বল শব্দ অনুশীলন (Weak Words)',
        sub: 'আগের কুইজে যেগুলো ভুল হয়েছিল',
        count: weakWords.length,
        icon: AlertTriangle,
        needsLogin: true,
      },
      {
        id: 'all',
        title: 'সব শব্দ থেকে কুইজ (Word Bank)',
        sub: 'ট্র্যাক বেছে নিয়ে ওয়ার্ড ব্যাংক থেকে র‍্যান্ডম প্রশ্ন',
        count: wordBankPool.length,
        icon: Sparkles,
      },
    ]

    return (
      <div className="min-h-screen bg-paper">
        <div className="max-w-xl mx-auto px-4 py-5 pb-28 space-y-6 animate-fade-in">
          <header className="md:hidden flex items-center justify-between pb-3 border-b border-ink/10">
            <Logo className="h-9 w-auto" />
            <span className="text-xs font-semibold px-3 py-1 rounded-full bg-brand-50 text-brand border border-brand/20 flex items-center gap-1.5">
              <Trophy size={13} />
              <span>স্মার্ট কুইজ</span>
            </span>
          </header>

          <div>
            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-ink tracking-tight">
              কুইজ ও অনুশীলন (Quiz Engine)
            </h1>
            <p className="text-xs text-ink-2 mt-1">
              তাৎক্ষণিক রিপোর্ট ও ভুল শব্দের বিশ্লেষণসহ আপনার শব্দভাণ্ডার যাচাই করুন।
            </p>
          </div>

          {loadingPool ? (
            <div className="space-y-3 py-2">
              <Skeleton className="h-20 w-full rounded-card" />
              <Skeleton className="h-20 w-full rounded-card" />
              <Skeleton className="h-20 w-full rounded-card" />
              <Skeleton className="h-14 w-full rounded-full" />
            </div>
          ) : (
            <>
              {/* Source Selection */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-3">
                  ১. কোন শব্দগুলো থেকে কুইজ দেবেন?
                </p>
                <div className="space-y-2.5">
                  {sourceCards.map(card => {
                    const Icon = card.icon
                    const isActive = quizType === card.id
                    const disabled = card.id === 'all' ? allBank.length === 0 : card.count === 0
                    return (
                      <div key={card.id} className="space-y-2">
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            setQuizType(card.id)
                            setSetupError(null)
                          }}
                          className={`w-full text-left rounded-card p-4 card-elevated press transition-colors flex items-center gap-3.5 ${
                            disabled
                              ? 'bg-surface border border-ink/10 opacity-55 cursor-not-allowed'
                              : isActive
                              ? 'border-[1.5px] border-brand bg-brand-50/70'
                              : 'bg-surface border border-ink/10 hover:border-brand/30'
                          }`}
                        >
                          <div
                            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                              isActive ? 'bg-brand text-white' : 'bg-brand-50 text-brand'
                            }`}
                          >
                            <Icon size={18} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-ink">{card.title}</p>
                            <p className="text-xs text-ink-3 mt-0.5">{card.sub}</p>
                          </div>
                          <span
                            className={`tabular-nums text-xs font-semibold px-2.5 py-1 rounded-full shrink-0 ${
                              isActive
                                ? 'bg-brand text-white'
                                : 'bg-surface-2 text-ink-2'
                            }`}
                          >
                            {card.count} শব্দ
                          </span>
                          <span
                            aria-hidden="true"
                            className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                              isActive
                                ? 'bg-brand text-white'
                                : 'border-2 border-ink/20 bg-surface'
                            }`}
                          >
                            {isActive && <Check size={12} strokeWidth={2.8} />}
                          </span>
                        </button>

                        {card.id === 'all' && isActive && (
                          <div className="px-3.5 py-3 rounded-card bg-surface border border-ink/10 space-y-2">
                            <p className="text-[11px] font-semibold text-ink-3">
                              Word Bank ট্র্যাক নির্বাচন করুন:
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {VOCAB_TRACKS.map(track => {
                                const trackActive = selectedTrack === track.id
                                return (
                                  <button
                                    key={track.id}
                                    type="button"
                                    onClick={() => {
                                      trackManuallyChangedRef.current = true
                                      setSelectedTrack(track.id)
                                      setSetupError(null)
                                    }}
                                    className={`px-3 py-1.5 rounded-full text-xs transition-colors press ${
                                      trackActive
                                        ? 'bg-brand text-surface font-semibold shadow-e1'
                                        : 'bg-surface border border-ink/10 text-ink-2 hover:text-ink font-medium'
                                    }`}
                                  >
                                    {track.labelBn}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Question Type Selection (2x2 Grid) */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-3">
                  ২. প্রশ্নের ধরন (Question Type)
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      { id: 'mixed',      label: 'মিশ্র (Mixed)' },
                      { id: 'meaning',    label: 'বাংলা অর্থ যাচাই' },
                      { id: 'synonym',    label: 'সমার্থক শব্দ (Synonym)' },
                      { id: 'fill_blank', label: 'শূন্যস্থান পূরণ' },
                    ] as { id: QuizQuestionMode; label: string }[]
                  ).map(mode => {
                    const active = questionMode === mode.id
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setQuestionMode(mode.id)}
                        className={`text-xs transition-colors ${
                          active
                            ? 'bg-brand text-white font-semibold rounded-2xl py-3 px-3 shadow-e1 press'
                            : 'bg-surface border border-ink/10 text-ink-2 hover:text-ink font-medium rounded-2xl py-3 px-3 press'
                        }`}
                      >
                        {mode.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Question Count Selection (3-way segmented pill) */}
              <div className="space-y-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-3">
                  ৩. প্রশ্নের সংখ্যা
                </p>
                <div className="bg-surface-2 p-1 rounded-full grid grid-cols-3 gap-1">
                  {QUIZ_COUNT_OPTIONS.map(count => {
                    const active = questionCount === count
                    return (
                      <button
                        key={count}
                        type="button"
                        onClick={() => handleSelectQuestionCount(count)}
                        className={`text-xs transition-all press ${
                          active
                            ? 'bg-surface text-ink font-semibold rounded-full py-2 shadow-e1 tabular-nums'
                            : 'text-ink-3 hover:text-ink font-medium rounded-full py-2 tabular-nums'
                        }`}
                      >
                        {toBnDigits(count)}টি প্রশ্ন
                      </button>
                    )
                  })}
                </div>
              </div>

              {setupError && (
                <div className="p-3.5 rounded-card bg-terra-soft border border-terra/25 text-xs font-medium text-terra">
                  {setupError}
                </div>
              )}

              {/* Single Filled-Emerald Start Button */}
              <button
                type="button"
                disabled={startingQuiz}
                onClick={() => startQuiz()}
                className="w-full h-14 rounded-full bg-brand text-white font-semibold text-base shadow-e2 press flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {startingQuiz ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    <span>প্রশ্ন তৈরি হচ্ছে...</span>
                  </>
                ) : (
                  <>
                    <Play size={18} />
                    <span>কুইজ শুরু করুন (Start Quiz)</span>
                  </>
                )}
              </button>

              {/* Recent Quiz History */}
              {recentSessions.length > 0 && (
                <div className="bg-surface border border-ink/10 rounded-card p-4 sm:p-5 card-elevated space-y-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ink-3">
                    <History size={14} className="text-brand" />
                    <span>সাম্প্রতিক কুইজ ফলাফল</span>
                  </div>
                  <div className="divide-y divide-ink/5">
                    {recentSessions.map(s => (
                      <div key={s.id} className="py-2.5 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-ink capitalize">{s.quiz_type}</span>
                          <span className="text-ink-3 mx-1.5">•</span>
                          <span className="text-ink-2 tabular-nums">{s.correct}/{s.total_q} সঠিক</span>
                        </div>
                        <span
                          className={`font-semibold tabular-nums px-2.5 py-0.5 rounded-full ${
                            (s.score_pct || 0) >= 70
                              ? 'bg-leaf-soft text-brand-900'
                              : 'bg-gold-soft text-gold-ink'
                          }`}
                        >
                          {Math.round(s.score_pct || 0)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    )
  }

  // ── SCREEN 2: PLAYING ───────────────────────────────────────────────
  if (screen === 'playing' && questions[currentIdx]) {
    const q = questions[currentIdx]
    const currentScore = answers.filter(a => a.isCorrect).length
    const progressPct = ((currentIdx + 1) / questions.length) * 100
    const optionLetters = ['A', 'B', 'C', 'D']

    const renderFillBlankSentence = (sentence: string) => {
      const parts = sentence.split('______')
      if (parts.length <= 1) return sentence
      return parts.map((part, idx) => (
        <span key={idx}>
          {part}
          {idx < parts.length - 1 && (
            <span className="bg-leaf-soft text-brand-900 border border-brand/25 px-2 py-0.5 rounded-md font-sans font-semibold tracking-wider mx-0.5 inline-block">
              ______
            </span>
          )}
        </span>
      ))
    }

    return (
      <div className="min-h-screen bg-paper">
        <div className="max-w-xl mx-auto px-4 py-5 pb-28 space-y-5 animate-fade-in">
          {/* Top Bar + Thin 4px Progress Bar */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold tabular-nums text-brand bg-brand-50 border border-brand/20 px-3 py-1 rounded-full">
                  {currentIdx + 1}/{questions.length}
                </span>
                {isRetryPass && (
                  <span className="text-[11px] font-semibold text-gold-ink bg-gold-soft border border-gold/25 px-2.5 py-1 rounded-full">
                    ভুলগুলো অনুশীলন
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 text-xs font-semibold text-ink-2 tabular-nums">
                <span className="flex items-center gap-1 bg-surface border border-ink/10 px-2.5 py-1 rounded-full">
                  <Clock size={13} className="text-brand" />
                  {formatTime(elapsedSecs)}
                </span>
                <span className="bg-brand-50 text-brand border border-brand/20 px-2.5 py-1 rounded-full">
                  স্কোর: {currentScore}
                </span>
              </div>
            </div>

            <div className="h-1 rounded-full bg-brand-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-brand transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Prompt Card */}
          <div className="bg-surface border border-ink/10 rounded-hero p-6 shadow-e1 text-center space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-3">
                {q.type === 'meaning' && 'অর্থ যাচাই'}
                {q.type === 'synonym' && 'সমার্থক শব্দ'}
                {q.type === 'fill_blank' && 'শূন্যস্থান পূরণ'}
              </span>
              {q.type !== 'fill_blank' && (
                <button
                  type="button"
                  onClick={() => playAudio(q.word.word)}
                  className="w-9 h-9 rounded-full bg-brand-50 text-brand flex items-center justify-center press"
                  title="উচ্চারণ শুনুন"
                  aria-label="উচ্চারণ শুনুন"
                >
                  <Volume2 size={16} />
                </button>
              )}
            </div>

            {q.type === 'fill_blank' && q.subPrompt ? (
              <div className="space-y-2.5 py-1">
                <p className="text-xs font-medium text-ink-3">{q.prompt}</p>
                <p className="font-serif text-lg sm:text-xl leading-relaxed text-ink">
                  {renderFillBlankSentence(q.subPrompt)}
                </p>
              </div>
            ) : (
              <div className="space-y-1.5 py-1">
                <h2 className="font-serif font-semibold text-2xl sm:text-[34px] leading-tight text-ink break-words">
                  {q.word.word}
                </h2>
                {q.subPrompt && (
                  <p className="text-sm text-ink-3">{q.subPrompt}</p>
                )}
                <p className="text-sm font-medium text-ink-2 pt-1">{q.prompt}</p>
              </div>
            )}
          </div>

          {/* 4 MCQ Options (min-h-[56px] each, A-D badges) */}
          <div className="space-y-2.5">
            {q.options.map((option, optIdx) => {
              const isAnswered = selectedOption !== null
              const isThisSelected = selectedOption === option
              const isThisCorrect = option === q.correctAnswer
              const letter = optionLetters[optIdx] || String(optIdx + 1)

              let optionStyle =
                'bg-surface border border-ink/10 hover:border-brand/40 text-ink card-elevated'
              let badgeStyle = 'bg-surface-2 text-ink-2'
              let feedbackIcon = null

              if (isAnswered) {
                if (isThisCorrect) {
                  optionStyle = 'bg-leaf-soft border-[1.5px] border-brand text-brand-900 font-semibold'
                  badgeStyle = 'bg-brand text-white'
                  feedbackIcon = <CheckCircle2 size={19} className="text-brand shrink-0" />
                } else if (isThisSelected && !isThisCorrect) {
                  optionStyle = 'bg-terra-soft border-[1.5px] border-terra text-terra font-semibold shake'
                  badgeStyle = 'bg-terra text-white'
                  feedbackIcon = <XCircle size={19} className="text-terra shrink-0" />
                } else {
                  optionStyle = 'bg-surface border border-ink/10 text-ink-3 opacity-60'
                }
              }

              return (
                <button
                  key={option}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => handleSelectOption(option)}
                  className={`w-full rounded-2xl px-4 py-3.5 min-h-[56px] flex items-center justify-between gap-3 text-left press transition-all text-sm font-medium ${optionStyle}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center shrink-0 ${badgeStyle}`}
                    >
                      {letter}
                    </span>
                    <span className="leading-snug break-words">{option}</span>
                  </div>
                  {feedbackIcon}
                </button>
              )
            })}
          </div>

          {/* Instant Feedback & Next Bar (.sheet-in) */}
          {selectedOption !== null && (
            <div className="sheet-in bg-surface border border-ink/10 rounded-card p-4 shadow-e2 space-y-3">
              {isRetryPass && selectedOption === q.correctAnswer && (
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-900 bg-leaf-soft rounded-full px-3 py-1">
                  এইবার সঠিক ✓
                </div>
              )}

              <div className="text-xs space-y-1">
                <p className="font-semibold text-ink">
                  <span className="font-serif text-sm">{q.word.word}</span> — {q.word.bangla_meaning}
                </p>
                {q.word.example_en && (
                  <p className="text-ink-2 font-serif italic">"{q.word.example_en}"</p>
                )}
              </div>

              <button
                type="button"
                onClick={handleNextOrFinish}
                className="w-full bg-brand text-white rounded-full h-12 px-6 font-semibold shadow-e2 press flex items-center justify-center gap-2 text-sm"
              >
                <span>
                  {currentIdx + 1 < questions.length ? 'পরবর্তী' : 'ফলাফল দেখুন (View Report)'}
                </span>
                <ArrowRight size={16} />
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  // ── SCREEN 3: INSTANT QUIZ REPORT ───────────────────────────────────
  const correctCount = answers.filter(a => a.isCorrect).length
  const totalCount = questions.length || 1
  const scorePct = Math.round((correctCount / totalCount) * 100)
  const wrongAnswers = answers.filter(a => !a.isCorrect)

  return (
    <div className="min-h-screen bg-paper">
      <div className="max-w-xl mx-auto px-4 py-5 pb-28 space-y-5 animate-fade-in">
        <header className="md:hidden flex items-center justify-between pb-3 border-b border-ink/10">
          <Logo className="h-9 w-auto" />
          {savingReport && (
            <span className="text-xs text-ink-3 flex items-center gap-1">
              <Loader2 size={13} className="animate-spin" />
              <span>রিপোর্ট সেভ হচ্ছে...</span>
            </span>
          )}
        </header>

        {/* Top Score Card with ProgressRing */}
        <div className="bg-surface border border-ink/10 rounded-hero p-6 shadow-e1 text-center space-y-3.5">
          {isRetryPass && (
            <span className="inline-block text-[11px] font-semibold text-brand-900 bg-leaf-soft px-3 py-1 rounded-full">
              পুনরায় অনুশীলন সম্পন্ন
            </span>
          )}

          <div className="flex justify-center py-1">
            <ProgressRing
              value={correctCount}
              max={totalCount}
              size={104}
              strokeWidth={8}
              trackClassName="text-surface-2 stroke-surface-2"
              progressClassName="text-brand stroke-brand"
            >
              <span className="font-sans font-bold tabular-nums text-2xl text-ink">
                {scorePct}%
              </span>
            </ProgressRing>
          </div>

          <div className="space-y-1">
            <p className="text-sm font-semibold text-ink tabular-nums">
              {totalCount}টি প্রশ্নের মধ্যে {correctCount}টি সঠিক ({formatTime(elapsedSecs)} সময় লেগেছে)
            </p>
            <p className="text-xs text-ink-2">
              {scorePct >= 80
                ? 'অসাধারণ প্রস্তুতি! এভাবেই চালিয়ে যান।'
                : scorePct >= 50
                ? 'ভালো চেষ্টা! ভুল শব্দগুলো আরেকবার দেখে নিলে পুরোপুরি আয়ত্তে চলে আসবে।'
                : 'চিন্তা নেই! দুর্বল শব্দগুলো নিয়ে আরেকবার প্র্যাকটিস করুন।'}
            </p>
          </div>
        </div>

        {/* SRS Consequence Callout */}
        {user && wrongAnswers.length > 0 && (
          <div className="bg-gold-soft border border-gold/25 text-gold-ink rounded-card px-4 py-3 text-sm font-medium flex items-center gap-2.5">
            <Clock size={17} className="shrink-0" />
            <span>{wrongAnswers.length}টি ভুল শব্দ আগামীকালের রিভিশনে যুক্ত হয়েছে</span>
          </div>
        )}

        {/* Missed Words List */}
        {wrongAnswers.length > 0 && (
          <div className="space-y-3">
            <h2 className="font-serif text-lg font-semibold text-ink">
              ভুল উত্তরগুলোর বিশ্লেষণ ({wrongAnswers.length}টি)
            </h2>

            <div className="space-y-2.5">
              {wrongAnswers.map((item, i) => (
                <div
                  key={`${item.question.word.id}-${i}`}
                  className="bg-surface border border-ink/10 rounded-card p-3.5 card-elevated space-y-2 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-serif font-semibold text-base text-ink">
                          {item.question.word.word}
                        </span>
                        {item.question.word.phonetic && (
                          <span className="text-[11px] text-ink-3">
                            {item.question.word.phonetic}
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-ink-2 leading-[1.6] mt-0.5">
                        {item.question.word.bangla_meaning}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => playAudio(item.question.word.word)}
                      className="w-9 h-9 rounded-full bg-brand-50 text-brand flex items-center justify-center press shrink-0"
                      title="উচ্চারণ শুনুন"
                      aria-label="উচ্চারণ শুনুন"
                    >
                      <Volume2 size={15} />
                    </button>
                  </div>

                  {item.question.word.example_en && (
                    <p className="text-xs text-ink-3 font-serif italic leading-relaxed">
                      "{item.question.word.example_en}"
                    </p>
                  )}

                  <div className="pt-1 space-y-1">
                    <p className="flex items-center gap-1.5 text-terra font-medium">
                      <XCircle size={14} className="shrink-0" />
                      <span>আপনার উত্তর: {item.selectedOption}</span>
                    </p>
                    <p className="flex items-center gap-1.5 text-brand font-semibold">
                      <CheckCircle2 size={14} className="shrink-0" />
                      <span>সঠিক উত্তর: {item.question.correctAnswer}</span>
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Action Button Hierarchy (max 3 buttons) */}
        <div className="space-y-2.5 pt-1">
          {wrongAnswers.length > 0 && (
            <button
              type="button"
              onClick={startRetryQuiz}
              className="w-full h-12 rounded-full bg-brand text-white font-semibold shadow-e1 press inline-flex items-center justify-center gap-2 text-sm"
            >
              <RotateCcw size={16} />
              <span>ভুলগুলো আবার করুন</span>
            </button>
          )}

          {dueReviewsCount > 0 && (
            <button
              type="button"
              disabled={startingQuiz}
              onClick={() => {
                if (dueWords.length > 0) {
                  startQuiz(dueWords, 'due')
                } else {
                  navigate('/daily-words')
                }
              }}
              className="w-full h-12 rounded-full bg-brand-50 text-brand border border-brand/20 font-semibold press text-sm disabled:opacity-60"
            >
              রিভিশন করুন ({dueReviewsCount})
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setIsRetryPass(false)
              setScreen('setup')
            }}
            className="w-full py-2.5 text-sm font-medium text-ink-2 hover:text-ink press"
          >
            আরেকটি কুইজ
          </button>
        </div>
      </div>
    </div>
  )
}
