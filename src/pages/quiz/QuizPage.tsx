import { useState, useEffect, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Trophy, Zap, BookMarked, AlertTriangle, Sparkles,
  CheckCircle2, XCircle, Volume2, ArrowRight, RotateCcw,
  Clock, Loader2, Play, History, type LucideIcon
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
      <div className="max-w-xl mx-auto px-4 py-5 pb-28 space-y-5 animate-fade-in font-ui">
        <header className="flex items-center justify-between pb-2 border-b border-slate-200">
          <Logo className="h-9 w-auto" />
          <span className="text-xs font-bold px-3 py-1 rounded-full bg-emerald-50 text-[#0A5C46] border border-emerald-200 flex items-center gap-1.5">
            <Trophy size={13} />
            <span>স্মার্ট কুইজ</span>
          </span>
        </header>

        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-black text-[#0B2A22]">
            কুইজ ও অনুশীলন (Quiz Engine)
          </h1>
          <p className="text-xs text-slate-600 mt-1">
            তাৎক্ষণিক রিপোর্ট ও ভুল শব্দের বিশ্লেষণসহ আপনার শব্দভাণ্ডার যাচাই করুন।
          </p>
        </div>

        {loadingPool ? (
          <div className="py-16 text-center">
            <Loader2 size={32} className="animate-spin text-[#0A5C46] mx-auto mb-2" />
            <p className="text-xs text-slate-500">কুইজ সেটআপ লোড হচ্ছে...</p>
          </div>
        ) : (
          <>
            {/* Source Selection */}
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                ১. কোন শব্দগুলো থেকে কুইজ দেবেন?
              </p>
              <div className="space-y-2">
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
                        className={`w-full text-left p-4 rounded-2xl border transition-all flex items-center gap-3.5 ${
                          disabled
                            ? 'bg-white/60 border-slate-200 opacity-55 cursor-not-allowed'
                            : isActive
                            ? 'bg-[#F0FAF5] border-[#0A5C46] shadow-sm'
                            : 'bg-white border-[#E8E3DA] hover:border-slate-300'
                        }`}
                      >
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            isActive ? 'bg-[#0A5C46] text-white' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <Icon size={19} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-bold text-[#0B2A22]">{card.title}</p>
                          <p className="text-xs text-slate-500 mt-0.5">{card.sub}</p>
                        </div>
                        <span
                          className={`text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 ${
                            isActive
                              ? 'bg-[#0A5C46] text-white'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          {card.count} শব্দ
                        </span>
                      </button>

                      {card.id === 'all' && isActive && (
                        <div className="px-3 py-2.5 rounded-2xl bg-white border border-[#E8E3DA] space-y-2">
                          <p className="text-[11px] font-bold text-slate-500">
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
                                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
                                    trackActive
                                      ? 'bg-[#0A5C46] text-white border-[#0A5C46] shadow-sm'
                                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300'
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

            {/* Question Type Selection */}
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                ২. প্রশ্নের ধরন (Question Type)
              </p>
              <div className="grid grid-cols-2 gap-2">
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
                      className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all ${
                        active
                          ? 'bg-[#0A5C46] text-white border-[#0A5C46] shadow-sm'
                          : 'bg-white text-slate-700 border-[#E8E3DA] hover:border-slate-300'
                      }`}
                    >
                      {mode.label}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Question Count Selection */}
            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                ৩. প্রশ্নের সংখ্যা
              </p>
              <div className="grid grid-cols-3 gap-2">
                {QUIZ_COUNT_OPTIONS.map(count => {
                  const active = questionCount === count
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() => handleSelectQuestionCount(count)}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-bold transition-all ${
                        active
                          ? 'bg-[#0A5C46] text-white border-[#0A5C46] shadow-sm'
                          : 'bg-white text-slate-700 border-[#E8E3DA] hover:border-slate-300'
                      }`}
                    >
                      {toBnDigits(count)}টি প্রশ্ন
                    </button>
                  )
                })}
              </div>
            </div>

            {setupError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {setupError}
              </div>
            )}

            <button
              type="button"
              disabled={startingQuiz}
              onClick={() => startQuiz()}
              className="btn-primary w-full py-3.5 text-sm disabled:opacity-60"
            >
              {startingQuiz ? (
                <>
                  <Loader2 size={17} className="animate-spin" />
                  <span>প্রশ্ন তৈরি হচ্ছে...</span>
                </>
              ) : (
                <>
                  <Play size={17} />
                  <span>কুইজ শুরু করুন (Start Quiz)</span>
                </>
              )}
            </button>

            {/* Recent Quiz History */}
            {recentSessions.length > 0 && (
              <div className="card-plain space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <History size={14} className="text-[#0A5C46]" />
                  <span>সাম্প্রতিক কুইজ ফলাফল</span>
                </div>
                <div className="divide-y divide-slate-100">
                  {recentSessions.map(s => (
                    <div key={s.id} className="py-2.5 flex items-center justify-between text-xs">
                      <div>
                        <span className="font-bold text-[#0B2A22] capitalize">{s.quiz_type}</span>
                        <span className="text-slate-400 mx-1.5">•</span>
                        <span className="text-slate-500">{s.correct}/{s.total_q} সঠিক</span>
                      </div>
                      <span
                        className={`font-bold px-2.5 py-0.5 rounded-full ${
                          (s.score_pct || 0) >= 70
                            ? 'bg-emerald-50 text-[#0A5C46] border border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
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
    )
  }

  // ── SCREEN 2: PLAYING ───────────────────────────────────────────────
  if (screen === 'playing' && questions[currentIdx]) {
    const q = questions[currentIdx]
    const currentScore = answers.filter(a => a.isCorrect).length

    return (
      <div className="max-w-xl mx-auto px-4 py-5 pb-28 space-y-5 animate-fade-in font-ui">
        {/* Top bar */}
        <div className="flex items-center justify-between pb-2 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-[#0A5C46] bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-full">
              প্রশ্ন {currentIdx + 1} / {questions.length}
            </span>
            {isRetryPass && (
              <span className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-full">
                ভুলগুলো অনুশীলন
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs font-bold text-slate-600">
            <span className="flex items-center gap-1 bg-white border border-slate-200 px-2.5 py-1 rounded-full">
              <Clock size={13} className="text-[#0A5C46]" />
              {formatTime(elapsedSecs)}
            </span>
            <span className="bg-emerald-50 text-[#0A5C46] border border-emerald-200 px-2.5 py-1 rounded-full">
              স্কোর: {currentScore}
            </span>
          </div>
        </div>

        {/* Progress Bar */}
        <div className="progress-track">
          <div
            className="progress-fill"
            style={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
          />
        </div>

        {/* Question Card */}
        <div className="card-plain space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              {q.type === 'meaning' && 'অর্থ যাচাই'}
              {q.type === 'synonym' && 'সমার্থক শব্দ'}
              {q.type === 'fill_blank' && 'শূন্যস্থান পূরণ'}
            </span>
            {q.type !== 'fill_blank' && (
              <button
                type="button"
                onClick={() => playAudio(q.word.word)}
                className="p-1.5 rounded-lg bg-emerald-50 text-[#0A5C46] hover:bg-emerald-100"
                title="উচ্চারণ শুনুন"
              >
                <Volume2 size={16} />
              </button>
            )}
          </div>

          <h2 className="font-display text-xl sm:text-2xl font-black text-[#0B2A22] leading-snug">
            {q.prompt}
          </h2>

          {q.subPrompt && (
            <p
              className={`text-sm ${
                q.type === 'fill_blank'
                  ? 'font-body text-slate-700 bg-slate-50 p-3.5 rounded-2xl border border-slate-200 leading-relaxed'
                  : 'text-slate-500'
              }`}
            >
              {q.subPrompt}
            </p>
          )}

          {/* Options — icons (CheckCircle2 / XCircle) paired with green / red colors */}
          <div className="space-y-2.5 pt-2">
            {q.options.map(option => {
              const isAnswered = selectedOption !== null
              const isThisSelected = selectedOption === option
              const isThisCorrect = option === q.correctAnswer

              let styleClass =
                'bg-white border-[#E8E3DA] text-[#0B2A22] hover:border-[#0A5C46] hover:bg-emerald-50/30'
              let icon = null

              if (isAnswered) {
                if (isThisCorrect) {
                  styleClass = 'bg-emerald-50 border-[#0A5C46] text-[#0A5C46] font-bold'
                  icon = <CheckCircle2 size={19} className="text-[#0A5C46] shrink-0" />
                } else if (isThisSelected && !isThisCorrect) {
                  styleClass = 'bg-red-50 border-red-500 text-red-700 font-bold'
                  icon = <XCircle size={19} className="text-red-600 shrink-0" />
                } else {
                  styleClass = 'bg-white border-slate-200 text-slate-400 opacity-70'
                }
              }

              return (
                <button
                  key={option}
                  type="button"
                  disabled={isAnswered}
                  onClick={() => handleSelectOption(option)}
                  className={`w-full text-left p-4 rounded-2xl border-2 transition-all flex items-center justify-between gap-3 text-sm font-medium ${styleClass}`}
                >
                  <span className="leading-snug">{option}</span>
                  {icon}
                </button>
              )
            })}
          </div>

          {/* Instant Feedback & Next Button */}
          {selectedOption !== null && (
            <div className="pt-3 border-t border-slate-100 space-y-3 animate-fade-in">
              {isRetryPass && selectedOption === q.correctAnswer && (
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0A5C46] bg-emerald-50 border border-emerald-200 rounded-full px-3 py-1">
                  এইবার সঠিক ✓
                </div>
              )}

              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                <p className="font-bold text-[#0B2A22]">
                  {q.word.word} — {q.word.bangla_meaning}
                </p>
                {q.word.example_en && (
                  <p className="text-slate-600 italic">"{q.word.example_en}"</p>
                )}
              </div>

              <button
                type="button"
                onClick={handleNextOrFinish}
                className="btn-primary w-full py-3 text-sm"
              >
                <span>
                  {currentIdx + 1 < questions.length ? 'পরবর্তী প্রশ্ন' : 'ফলাফল দেখুন (View Report)'}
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
    <div className="max-w-xl mx-auto px-4 py-5 pb-28 space-y-5 animate-fade-in font-ui">
      <header className="flex items-center justify-between pb-2 border-b border-slate-200">
        <Logo className="h-9 w-auto" />
        {savingReport && (
          <span className="text-xs text-slate-500 flex items-center gap-1">
            <Loader2 size={13} className="animate-spin" />
            <span>রিপোর্ট সেভ হচ্ছে...</span>
          </span>
        )}
      </header>

      {/* Score Summary Card */}
      <div className="card-pastel-green text-center space-y-3">
        <div className="w-14 h-14 rounded-2xl bg-[#0A5C46] text-white flex items-center justify-center mx-auto shadow-md">
          <Trophy size={28} />
        </div>
        {isRetryPass && (
          <span className="inline-block text-[11px] font-bold text-[#0A5C46] bg-white border border-emerald-200 px-3 py-1 rounded-full">
            পুনরায় অনুশীলন সম্পন্ন
          </span>
        )}
        <h1 className="font-display text-3xl font-black text-[#0B2A22]">
          {scorePct}% স্কোর!
        </h1>
        <p className="text-sm text-slate-700 font-semibold">
          {totalCount}টি প্রশ্নের মধ্যে {correctCount}টি সঠিক ({formatTime(elapsedSecs)} সময় লেগেছে)
        </p>
        <p className="text-xs text-slate-600">
          {scorePct >= 80
            ? 'অসাধারণ প্রস্তুতি! এভাবেই চালিয়ে যান।'
            : scorePct >= 50
            ? 'ভালো চেষ্টা! ভুল শব্দগুলো আরেকবার দেখে নিলে পুরোপুরি আয়ত্তে চলে আসবে।'
            : 'চিন্তা নেই! দুর্বল শব্দগুলো নিয়ে আরেকবার প্র্যাকটিস করুন।'}
        </p>
        {user && wrongAnswers.length > 0 && (
          <p className="text-xs font-bold text-[#0A5C46] bg-white/80 border border-emerald-200 rounded-xl px-3 py-2 inline-block">
            {wrongAnswers.length}টি ভুল শব্দ আগামীকালের রিভিশনে যুক্ত হয়েছে
          </p>
        )}
      </div>

      {/* Missed Words Breakdown */}
      {wrongAnswers.length > 0 && (
        <div className="card-plain space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#0B2A22]">
              ভুল উত্তরগুলোর বিশ্লেষণ ({wrongAnswers.length}টি)
            </h2>
          </div>

          <div className="space-y-3">
            {wrongAnswers.map((item, i) => (
              <div key={`${item.question.word.id}-${i}`} className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-display text-base font-black text-[#0B2A22]">
                        {item.question.word.word}
                      </span>
                      {item.question.word.phonetic && (
                        <span className="text-[11px] text-slate-400">
                          {item.question.word.phonetic}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-700 font-medium mt-0.5">
                      {item.question.word.bangla_meaning}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => playAudio(item.question.word.word)}
                    className="p-1.5 rounded-lg bg-emerald-50 text-[#0A5C46] hover:bg-emerald-100 shrink-0"
                    title="উচ্চারণ শুনুন"
                  >
                    <Volume2 size={15} />
                  </button>
                </div>

                {item.question.word.example_en && (
                  <p className="text-[11px] text-slate-600 italic leading-relaxed">
                    "{item.question.word.example_en}"
                  </p>
                )}

                <p className="flex items-center gap-1.5 text-red-700 font-semibold pt-1">
                  <XCircle size={14} className="shrink-0" />
                  <span>আপনার উত্তর: {item.selectedOption}</span>
                </p>
                <p className="flex items-center gap-1.5 text-[#0A5C46] font-bold">
                  <CheckCircle2 size={14} className="shrink-0" />
                  <span>সঠিক উত্তর: {item.question.correctAnswer}</span>
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Action Hierarchy (max 3 buttons) */}
      <div className="space-y-2.5">
        {wrongAnswers.length > 0 && (
          <button
            type="button"
            onClick={startRetryQuiz}
            className="btn-primary w-full py-3.5 text-sm"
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
            className="btn-secondary w-full py-3 text-xs"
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
          className="w-full py-2.5 px-4 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-xs font-bold transition-colors"
        >
          আরেকটি কুইজ
        </button>
      </div>
    </div>
  )
}
