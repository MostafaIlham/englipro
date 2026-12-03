import { useState, useEffect, useMemo, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, Zap, RotateCcw, CheckCircle2, Volume2, Layers,
  Sparkles, Lock, Unlock, LogIn, Bookmark, BookmarkCheck,
  BookOpen, Check, X, Flame, Newspaper
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import Logo from '../../components/Logo'
import { Skeleton } from '../../components/ui/Skeleton'
import { EmptyState } from '../../components/ui/EmptyState'
import {
  loadUserDripState,
  assignDripSet,
  type JoinedDailyWord,
} from '../../lib/dailyDrip'
import { dhakaDayStartISO, getDhakaTodayISO } from '../../lib/dhakaDate'
import { scheduleReview, isWordLeech } from '../../lib/fsrsScheduler'
import { recordStreakIfEligible } from '../../lib/streak'
import { VOCAB_TRACKS, getVocabTrack } from '../../lib/vocabTracks'
import { useDailySummary } from '../../hooks/useDailySummary'

type DailyTab = 'current' | 'review' | 'learned'

function getReviewSourceLabel(item: JoinedDailyWord): string {
  return (
    item.source_title?.trim() ||
    (item.source === 'article' ? 'পাঠাগার' : 'দৈনিক সেট')
  )
}

function DifficultyBadge({ difficulty }: { difficulty?: string | null }) {
  if (!difficulty) return null
  if (difficulty === 'basic')    return <span className="badge-easy">Basic</span>
  if (difficulty === 'bcs')      return <span className="badge-bcs">BCS</span>
  if (difficulty === 'advanced') return <span className="badge-advanced">Advanced</span>
  return null
}

export default function DailyWords() {
  const { user, profile, loading: authLoading, refreshProfile } = useAuth()
  const [searchParams] = useSearchParams()
  const dailyGoal = profile?.daily_goal || 10
  const {
    goal,
    learnedToday,
    dueReviewsCount,
    streak,
    doneToday,
    loading: summaryLoading,
    refresh: refreshSummary,
  } = useDailySummary()

  const paramTrack = searchParams.get('track')
  const paramTab = searchParams.get('tab')
  const paramSource = searchParams.get('source')

  const [activeTrack, setActiveTrack] = useState<string>(() =>
    paramTrack && VOCAB_TRACKS.some(t => t.id === paramTrack)
      ? paramTrack
      : getVocabTrack(profile?.daily_track).id
  )
  const [switchingTrack, setSwitchingTrack] = useState(false)
  const [activeTab, setActiveTab] = useState<DailyTab>(() =>
    paramTab === 'review' || paramTab === 'learned' || paramTab === 'current'
      ? paramTab
      : 'current'
  )
  const [loading, setLoading] = useState(true)
  const [unlocking, setUnlocking] = useState(false)

  const [currentSetNumber, setCurrentSetNumber] = useState(1)
  const [currentSetWords, setCurrentSetWords] = useState<JoinedDailyWord[]>([])
  const [learnedWords, setLearnedWords] = useState<JoinedDailyWord[]>([])
  const [dueReviewWords, setDueReviewWords] = useState<JoinedDailyWord[]>([])
  const [bankExhausted, setBankExhausted] = useState(false)

  // Flashcard mode state (can be used for current set or due review)
  const [flashcardQueue, setFlashcardQueue] = useState<JoinedDailyWord[] | null>(null)
  const [flashIndex, setFlashIndex] = useState(0)
  const [isFlipped, setIsFlipped] = useState(false)
  const [updatingCard, setUpdatingCard] = useState(false)
  const [dragStartX, setDragStartX] = useState<number | null>(null)
  const [dragX, setDragX] = useState(0)
  const [typedAnswer, setTypedAnswer] = useState('')
  const [typedFeedback, setTypedFeedback] = useState<'idle' | 'correct' | 'hint'>('idle')
  const [cardShownAt, setCardShownAt] = useState<number>(() => Date.now())

  // Learned & Review filters
  const [learnedFilterSet, setLearnedFilterSet] = useState<string>('all')
  const [reviewSourceFilter, setReviewSourceFilter] = useState<string>(
    () => paramSource || 'all'
  )
  const streakSyncRef = useRef(false)

  useEffect(() => {
    if (!user || summaryLoading || !doneToday || streak !== 0 || streakSyncRef.current) return
    streakSyncRef.current = true
    void recordStreakIfEligible(user.id).then(updatedStreak => {
      if (updatedStreak !== null) {
        void refreshSummary()
      }
    })
  }, [user, summaryLoading, doneToday, streak, refreshSummary])

  const refreshState = async (trackOverride?: string) => {
    if (!user) return
    const targetTrack = trackOverride || activeTrack
    setLoading(true)
    try {
      const state = await loadUserDripState(user.id, dailyGoal, targetTrack)
      setCurrentSetNumber(state.currentSetNumber)
      setCurrentSetWords(state.currentSetWords)
      setLearnedWords(state.learnedWords)
      setDueReviewWords(state.dueReviewWords)
      setBankExhausted(state.allBankExhausted)
      if (state.currentSetWords.length > 0) {
        void refreshSummary()
      }
    } catch (err) {
      console.error('Error loading daily words:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (paramTrack && VOCAB_TRACKS.some(t => t.id === paramTrack)) {
      setActiveTrack(paramTrack)
    } else if (profile?.daily_track) {
      setActiveTrack(getVocabTrack(profile.daily_track).id)
    }
  }, [paramTrack, profile?.daily_track])

  useEffect(() => {
    if (paramTab === 'review' || paramTab === 'learned' || paramTab === 'current') {
      setActiveTab(paramTab)
    }
  }, [paramTab])

  useEffect(() => {
    setReviewSourceFilter(paramSource || 'all')
  }, [paramSource])

  useEffect(() => {
    if (authLoading) return
    if (!user) {
      setLoading(false)
      return
    }
    refreshState(activeTrack)
  }, [user, authLoading, dailyGoal, activeTrack])

  const handleSwitchTrack = async (nextTrackId: string) => {
    if (!user || switchingTrack || nextTrackId === activeTrack) return
    setSwitchingTrack(true)
    setActiveTrack(nextTrackId)
    setLearnedFilterSet('all')
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ daily_track: nextTrackId })
        .eq('id', user.id)
      if (error) throw error
      await refreshState(nextTrackId)
      await refreshProfile()
      await refreshSummary()
    } catch (err) {
      console.error('Error switching vocab track:', err)
    } finally {
      setSwitchingTrack(false)
    }
  }

  const playAudio = (text: string) => {
    if ('speechSynthesis' in window && text) {
      window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(text)
      u.lang = 'en-US'
      u.rate = 0.9
      window.speechSynthesis.speak(u)
    }
  }

  const currentLearnedCount = currentSetWords.filter(w => w.is_seen).length
  const isCurrentSetFinished =
    currentSetWords.length > 0 && currentLearnedCount === currentSetWords.length

  const handleMarkLearned = async (item: JoinedDailyWord) => {
    if (!user) return
    const today = getDhakaTodayISO()
    const scheduled = await scheduleReview({
      wordId: item.word_id || item.id,
      gotIt: true,
      currentBox: item.leitner_box,
      mode: 'mark_learned',
    })
    const nowISO = new Date().toISOString()
    const updatePayload: {
      is_seen: boolean
      leitner_box: 1 | 2 | 3 | 4 | 5
      last_reviewed: string
      next_review: string
      seen_at?: string
    } = {
      is_seen: true,
      leitner_box: scheduled.leitner_box,
      last_reviewed: today,
      next_review: scheduled.next_review,
    }
    if (!item.is_seen) {
      updatePayload.seen_at = nowISO
    }

    try {
      const { error } = await supabase
        .from('user_words')
        .update(updatePayload)
        .eq('id', item.id)
        .eq('user_id', user.id)

      if (error) throw error
      const updated: JoinedDailyWord = {
        ...item,
        is_seen: true,
        leitner_box: scheduled.leitner_box,
        last_reviewed: today,
        next_review: scheduled.next_review,
      }
      setCurrentSetWords(prev => prev.map(w => (w.id === item.id ? updated : w)))
      setLearnedWords(prev => {
        const exists = prev.some(w => w.id === item.id)
        return exists ? prev.map(w => (w.id === item.id ? updated : w)) : [...prev, updated]
      })

      const nextLearnedCount = currentSetWords.some(w => w.id === item.id)
        ? currentSetWords.filter(w => (w.id === item.id ? true : w.is_seen)).length
        : learnedToday + (item.is_seen ? 0 : 1)
      if (nextLearnedCount >= goal || nextLearnedCount >= dailyGoal) {
        await recordStreakIfEligible(user.id)
      }
      await refreshSummary()
    } catch (err) {
      console.error('Error marking word learned:', err)
    }
  }

  const handleToggleBookmark = async (item: JoinedDailyWord) => {
    if (!user) return
    const nextSaved = !item.is_saved
    try {
      const { error } = await supabase
        .from('user_words')
        .update({
          is_saved: nextSaved,
          saved_at: nextSaved ? new Date().toISOString() : item.saved_at,
        })
        .eq('id', item.id)
        .eq('user_id', user.id)
      if (error) throw error

      const patch = (list: JoinedDailyWord[]) =>
        list.map(w => (w.id === item.id ? { ...w, is_saved: nextSaved } : w))
      setCurrentSetWords(patch)
      setLearnedWords(patch)
      setDueReviewWords(patch)
    } catch (err) {
      console.error('Error toggling bookmark:', err)
    }
  }

  const handleUnlockNextSet = async () => {
    if (!user || !isCurrentSetFinished) return
    setUnlocking(true)
    try {
      const nextNum = currentSetNumber + 1
      const nextWords = await assignDripSet(user.id, nextNum, dailyGoal, undefined, activeTrack)
      if (nextWords.length === 0) {
        setBankExhausted(true)
      } else {
        setCurrentSetNumber(nextNum)
        setCurrentSetWords(nextWords)
        setBankExhausted(false)
        await refreshSummary()
      }
    } catch (err) {
      console.error('Error unlocking next set:', err)
    } finally {
      setUnlocking(false)
    }
  }

  // Start Flashcard Session
  const startFlashcards = (items: JoinedDailyWord[]) => {
    if (items.length === 0) return
    setFlashcardQueue(items)
    setFlashIndex(0)
    setIsFlipped(false)
    setDragX(0)
    setTypedAnswer('')
    setTypedFeedback('idle')
    setCardShownAt(Date.now())
  }

  const handleFlashcardResult = async (gotIt: boolean) => {
    if (!user || !flashcardQueue || updatingCard) return
    const current = flashcardQueue[flashIndex]
    if (!current) return

    setUpdatingCard(true)
    try {
      const today = getDhakaTodayISO()
      const responseMs = Date.now() - cardShownAt
      const scheduled = await scheduleReview({
        wordId: current.word_id || current.id,
        gotIt,
        responseMs,
        currentBox: current.leitner_box,
        mode: 'flashcard',
      })
      const nextBox = scheduled.leitner_box
      const nextReview = scheduled.next_review
      const nowISO = new Date().toISOString()

      const updatePayload: {
        is_seen: boolean
        leitner_box: 1 | 2 | 3 | 4 | 5
        next_review: string
        last_reviewed: string
        last_reviewed_at: string
        seen_at?: string
      } = {
        is_seen: true,
        leitner_box: nextBox,
        next_review: nextReview,
        last_reviewed: today,
        last_reviewed_at: nowISO,
      }
      if (!current.is_seen) {
        updatePayload.seen_at = nowISO
      }

      const { error } = await supabase
        .from('user_words')
        .update(updatePayload)
        .eq('id', current.id)
        .eq('user_id', user.id)

      if (error) throw error

      const updated: JoinedDailyWord = {
        ...current,
        is_seen: true,
        leitner_box: nextBox,
        next_review: nextReview,
        last_reviewed: today,
      }

      setCurrentSetWords(prev => prev.map(w => (w.id === current.id ? updated : w)))
      setLearnedWords(prev => {
        const exists = prev.some(w => w.id === current.id)
        return exists ? prev.map(w => (w.id === current.id ? updated : w)) : [...prev, updated]
      })
      setDueReviewWords(prev => prev.filter(w => w.id !== current.id))

      const nextLearnedCount = currentSetWords.some(w => w.id === current.id)
        ? currentSetWords.filter(w => (w.id === current.id ? true : w.is_seen)).length
        : learnedToday
      let streakEligible = nextLearnedCount >= goal || nextLearnedCount >= dailyGoal

      if (!streakEligible) {
        const todayStartISO = dhakaDayStartISO(today)
        const [dueAfterRes, doneAfterRes] = await Promise.all([
          supabase
            .from('user_words')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', user.id)
            .eq('is_seen', true)
            .not('next_review', 'is', null)
            .lte('next_review', today),
          supabase
            .from('user_words')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', user.id)
            .gte('last_reviewed_at', todayStartISO),
        ])
        const remainingDue = dueAfterRes.count ?? 0
        const reviewsDoneToday = doneAfterRes.count ?? 0
        const dueAtStart = remainingDue + reviewsDoneToday
        streakEligible = dueAtStart > 0 && reviewsDoneToday >= Math.min(5, dueAtStart)
      }

      if (streakEligible) {
        await recordStreakIfEligible(user.id)
      }
      await refreshSummary()

      if (flashIndex + 1 < flashcardQueue.length) {
        setFlashIndex(flashIndex + 1)
        setIsFlipped(false)
        setDragX(0)
        setTypedAnswer('')
        setTypedFeedback('idle')
        setCardShownAt(Date.now())
      } else {
        setFlashcardQueue(null)
        setIsFlipped(false)
        setDragX(0)
      }
    } catch (err) {
      console.error('Error updating flashcard:', err)
    } finally {
      setUpdatingCard(false)
    }
  }

  const availableSetNumbers = useMemo(() => {
    const sets = new Set<number>()
    learnedWords.forEach(w => {
      if (w.drip_set) sets.add(w.drip_set)
    })
    return Array.from(sets).sort((a, b) => b - a)
  }, [learnedWords])

  const reviewSourceOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of dueReviewWords) {
      const label = getReviewSourceLabel(item)
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
    return Array.from(counts.entries()).map(([label, count]) => ({ label, count }))
  }, [dueReviewWords])

  const filteredDueReviewWords = useMemo(() => {
    if (reviewSourceFilter === 'all') {
      return dueReviewWords
    }
    return dueReviewWords.filter(
      (item) => getReviewSourceLabel(item) === reviewSourceFilter
    )
  }, [dueReviewWords, reviewSourceFilter])

  const filteredLearned = useMemo(() => {
    if (learnedFilterSet === 'all') return [...learnedWords].reverse()
    const num = Number(learnedFilterSet)
    return learnedWords.filter(w => w.drip_set === num)
  }, [learnedWords, learnedFilterSet])

  // ── Not Logged In ───────────────────────────────────────────────────
  if (!authLoading && !user) {
    return (
      <div className="min-h-screen bg-paper">
        <div className="max-w-xl mx-auto px-4 pt-5 pb-28 space-y-6 animate-fade-in">
          <header className="md:hidden flex items-center justify-between pb-3 border-b border-ink/10">
            <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-2 hover:text-brand press">
              <ArrowLeft size={16} />
              <span>হোম</span>
            </Link>
            <Logo className="h-8 w-auto" />
          </header>

          <EmptyState
            icon={<Zap size={24} />}
            title="দৈনিক শব্দ চর্চা (Daily Words)"
            description="আপনার ব্যক্তিগত লক্ষ্য (৫, ১০ বা ২০টি শব্দ) অনুযায়ী Day 1 থেকে শব্দ শেখা ও ফ্ল্যাশকার্ড রিভিশন শুরু করতে লগইন করুন।"
            action={
              <Link
                to="/login"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-brand text-white font-semibold text-sm py-2.5 px-6 shadow-e1 press"
              >
                <LogIn size={16} />
                <span>লগইন করুন (Sign In)</span>
              </Link>
            }
          />
        </div>
      </div>
    )
  }

  // ── Active Flashcard Session View (3D Flip & Swipe Deck) ─────────────
  if (flashcardQueue && flashcardQueue[flashIndex]?.word) {
    const item = flashcardQueue[flashIndex]
    const w = item.word!
    const box = item.leitner_box || 1
    const hasCloze = Boolean(w.example_en && new RegExp(`\\b${w.word}\\b`, 'i').test(w.example_en))
    const isTypingBox = box === 5
    const maskedBlank = `${w.word.charAt(0)}${'_'.repeat(Math.max(4, w.word.length - 1))}`
    const clozeSentence = hasCloze && w.example_en
      ? w.example_en.replace(new RegExp(`\\b${w.word}\\b`, 'gi'), maskedBlank)
      : null

    const modeBadge = isTypingBox
      ? `Box ${box} · টাইপ করে মনে করুন`
      : clozeSentence
        ? `Box ${box} · শূন্যস্থান পূরণ`
        : `Box ${box} · ফ্ল্যাশকার্ড`

    const swipeStamp = dragX > 35 ? 'জানি' : dragX < -35 ? 'আবার' : null
    const flipProgressPct = ((flashIndex + 1) / flashcardQueue.length) * 100

    return (
      <div className="min-h-screen bg-paper">
        <div className="max-w-md mx-auto px-4 pt-4 pb-28 space-y-5 animate-fade-in">
          {/* Session Header: Close + Thin Progress Bar + Tabular Counter */}
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setFlashcardQueue(null)}
              className="w-10 h-10 rounded-full bg-surface border border-ink/10 shadow-e1 flex items-center justify-center text-ink press shrink-0"
              aria-label="Close"
            >
              <X size={18} />
            </button>
            <div className="flex-1 h-1.5 rounded-full bg-brand-100 overflow-hidden">
              <div
                className="h-full rounded-full bg-brand transition-all duration-300"
                style={{ width: `${flipProgressPct}%` }}
              />
            </div>
            <span className="text-xs font-semibold tabular-nums text-ink shrink-0">
              {flashIndex + 1}/{flashcardQueue.length}
            </span>
          </div>

          {/* Swipeable 3D Flip Card */}
          <div className="relative pt-1 pb-1">
            {flashIndex + 1 < flashcardQueue.length && (
              <div className="absolute inset-x-3 top-3 bottom-0 rounded-hero bg-surface/65 border border-ink/10 rotate-[1.5deg] pointer-events-none" />
            )}

            <div
              onPointerDown={e => {
                if ((e.target as HTMLElement).closest('input,button')) return
                setDragStartX(e.clientX)
              }}
              onPointerMove={e => {
                if (dragStartX === null) return
                setDragX(e.clientX - dragStartX)
              }}
              onPointerUp={() => {
                if (dragStartX === null) return
                if (dragX > 80) {
                  handleFlashcardResult(true)
                } else if (dragX < -80) {
                  handleFlashcardResult(false)
                } else if (Math.abs(dragX) < 8) {
                  setIsFlipped(f => !f)
                }
                setDragStartX(null)
                setDragX(0)
              }}
              onPointerCancel={() => {
                setDragStartX(null)
                setDragX(0)
              }}
              style={{
                transform: `translateX(${dragX}px) rotate(${dragX * 0.04}deg)`,
                transition: dragStartX === null ? 'transform 0.22s var(--ease)' : 'none',
              }}
              className={`flip select-none touch-pan-y cursor-pointer ${isFlipped ? 'is-flipped' : ''}`}
            >
              <div className="flip-inner grid min-h-[340px] sm:min-h-[380px]">
                {/* FRONT FACE */}
                <div className="flip-face col-start-1 row-start-1 rounded-hero bg-surface border border-ink/10 shadow-e2 p-6 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-leaf-soft text-brand-900">
                        {modeBadge}
                      </span>
                      {isWordLeech(w.id) && (
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-semibold bg-gold-soft text-gold-ink">
                          কঠিন শব্দ · বাক্যে মনে রাখুন
                        </span>
                      )}
                    </div>
                    {swipeStamp ? (
                      <span
                        className={`px-3 py-1 rounded-lg text-xs font-semibold border ${
                          swipeStamp === 'জানি'
                            ? 'border-brand text-brand bg-brand-50'
                            : 'border-terra text-terra bg-terra-soft'
                        }`}
                      >
                        {swipeStamp}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation()
                          playAudio(w.word)
                        }}
                        className="w-11 h-11 rounded-full bg-brand-50 text-brand flex items-center justify-center press shrink-0"
                        title="উচ্চারণ শুনুন"
                        aria-label="উচ্চারণ শুনুন"
                      >
                        <Volume2 size={18} />
                      </button>
                    )}
                  </div>

                  <div className="my-5 space-y-4">
                    {isTypingBox ? (
                      <div className="space-y-4 text-left">
                        <p className="text-xs font-medium text-ink-3">বাংলা অর্থ দেখে ইংরেজি শব্দ লিখুন</p>
                        <p className="font-sans font-semibold text-xl sm:text-2xl text-ink leading-[1.6]">
                          "{w.bangla_meaning}"
                        </p>
                        <input
                          type="text"
                          value={typedAnswer}
                          onChange={e => setTypedAnswer(e.target.value)}
                          onClick={e => e.stopPropagation()}
                          placeholder="Type English word..."
                          className="w-full px-4 py-3 rounded-2xl border border-ink/15 bg-paper text-base font-medium text-ink focus:outline-none focus:border-brand"
                        />
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={e => {
                              e.stopPropagation()
                              if (typedAnswer.trim().toLowerCase() === w.word.toLowerCase()) {
                                setTypedFeedback('correct')
                                setIsFlipped(true)
                              } else {
                                setTypedFeedback('hint')
                              }
                            }}
                            className="px-4 py-2 rounded-full bg-brand text-white text-xs font-semibold press"
                          >
                            যাচাই করুন
                          </button>
                          {typedFeedback === 'hint' && (
                            <span className="text-xs font-medium text-gold-ink bg-gold-soft px-2.5 py-1 rounded-full">
                              ইঙ্গিত: "{w.word.charAt(0).toUpperCase()}..." ({w.word.length} অক্ষর)
                            </span>
                          )}
                        </div>
                      </div>
                    ) : clozeSentence ? (
                      <div className="space-y-3 text-center">
                        <p className="font-serif text-xl sm:text-2xl font-semibold text-ink leading-relaxed">
                          {clozeSentence}
                        </p>
                        {box <= 2 && (
                          <p className="text-xs text-ink-3 font-medium">
                            ইঙ্গিত: বাংলা অর্থ "{w.bangla_meaning}"
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="text-center space-y-2 py-4">
                        <h2 className="font-serif font-semibold text-3xl sm:text-[40px] leading-tight tracking-[-0.02em] text-ink break-words">
                          {w.word}
                        </h2>
                        {w.phonetic && (
                          <p className="text-sm text-ink-3">{w.phonetic}</p>
                        )}
                      </div>
                    )}
                  </div>

                  <p className="text-center text-xs text-ink-3">
                    অর্থ দেখতে কার্ডে ট্যাপ করুন
                  </p>
                </div>

                {/* BACK FACE */}
                <div className="flip-face flip-back col-start-1 row-start-1 rounded-hero bg-surface border border-ink/10 shadow-e2 p-6 flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-3 py-1 rounded-full text-xs font-semibold bg-brand-50 text-brand">
                        {modeBadge}
                      </span>
                      {item.source_title && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-surface-2 text-ink-2">
                          {item.source_type === 'book' ? (
                            <BookOpen size={12} className="text-brand" />
                          ) : (
                            <Newspaper size={12} className="text-brand" />
                          )}
                          <span className="max-w-[140px] truncate">{item.source_title}</span>
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation()
                        playAudio(w.word)
                      }}
                      className="w-11 h-11 rounded-full bg-brand-50 text-brand flex items-center justify-center press shrink-0"
                      title="উচ্চারণ শুনুন"
                      aria-label="উচ্চারণ শুনুন"
                    >
                      <Volume2 size={18} />
                    </button>
                  </div>

                  <div className="my-4 space-y-3.5 text-left">
                    <div>
                      <p className="font-sans font-semibold text-xl sm:text-[26px] leading-[1.6] text-brand-900">
                        {w.bangla_meaning}
                      </p>
                      <div className="flex items-center gap-2 flex-wrap mt-1">
                        <span className="font-serif font-medium text-sm text-ink-2">{w.word}</span>
                        {w.part_of_speech && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-surface-2 text-ink-2">
                            {w.part_of_speech}
                          </span>
                        )}
                      </div>
                    </div>

                    {w.example_en && (
                      <div className="border-l-[3px] border-brand pl-3 space-y-1">
                        <p className="text-sm text-ink-2 font-serif leading-relaxed">
                          "{w.example_en}"
                        </p>
                        {box >= 4 && w.example_bn && (
                          <p className="text-xs text-brand font-medium">{w.example_bn}</p>
                        )}
                      </div>
                    )}

                    {w.synonyms && w.synonyms.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {w.synonyms.slice(0, 4).map(syn => (
                          <span
                            key={syn}
                            className="bg-surface-2 text-ink-2 text-xs px-2.5 py-1 rounded-full"
                          >
                            {syn}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <p className="text-center text-xs text-ink-3">
                    আবার ফ্লিপ করতে কার্ডে ট্যাপ করুন
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Flashcard Reveal-Before-Grade: Hide grade buttons until card is flipped */}
          <div className="space-y-2.5 pt-1">
            {!isFlipped ? (
              <button
                type="button"
                onClick={() => setIsFlipped(true)}
                className="w-full h-14 rounded-2xl bg-brand text-white font-bold text-sm shadow-e1 flex items-center justify-center press"
              >
                উত্তর দেখুন
              </button>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.vibrate?.(8)
                      void handleFlashcardResult(false)
                    }}
                    disabled={updatingCard}
                    className="h-14 rounded-2xl bg-terra-soft text-terra border border-terra/20 font-semibold flex flex-col items-center justify-center press disabled:opacity-60"
                  >
                    <span className="text-sm leading-tight">আবার</span>
                    <span className="text-xs font-medium opacity-85 leading-tight">কাল দেখাব</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      navigator.vibrate?.(8)
                      void handleFlashcardResult(true)
                    }}
                    disabled={updatingCard}
                    className="h-14 rounded-2xl bg-brand text-white font-semibold shadow-e1 flex flex-col items-center justify-center press disabled:opacity-60"
                  >
                    <span className="text-sm leading-tight">জানি</span>
                    <span className="text-xs font-medium text-white/85 leading-tight">আরও পরে দেখাব</span>
                  </button>
                </div>

                <p className="text-center text-xs text-ink-3">
                  বাঁয়ে সোয়াইপ = আবার · ডানে সোয়াইপ = জানি
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-paper">
      <div className="max-w-xl mx-auto px-4 pt-5 pb-28 space-y-5 animate-fade-in">
        {/* Top Bar */}
        <header className="md:hidden flex items-center justify-between pb-3 border-b border-ink/10">
          <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-2 hover:text-brand press">
            <ArrowLeft size={16} />
            <span>হোম</span>
          </Link>
          <Logo className="h-8 w-auto" />
        </header>

        {/* Title & Daily Status Pills */}
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-ink tracking-tight">
            দৈনিক শব্দভাণ্ডার (Daily Words)
          </h1>
          <p className="text-xs text-ink-2 mt-1">
            আপনার লক্ষ্য: {dailyGoal}টি শব্দ/সেট · আগের সেট শেষ হলে পরেরটি আনলক হবে।
          </p>
          <div className="mt-3 flex items-center gap-2 flex-wrap text-xs font-semibold">
            <span className="px-3 py-1 rounded-full bg-gold-soft text-gold-ink tabular-nums inline-flex items-center gap-1">
              <Flame size={13} />
              <span>{summaryLoading ? 'ধারাবাহিকতা: —' : `${streak} দিন`}</span>
            </span>
            <span className="px-3 py-1 rounded-full bg-brand-50 text-brand tabular-nums">
              {summaryLoading
                ? 'অবস্থা: —'
                : doneToday
                  ? 'আজ সম্পন্ন ✓'
                  : `আজকের লক্ষ্য: ${learnedToday}/${goal}`}
            </span>
          </div>
        </div>

        {/* Walnut Book-Spine Track Switcher */}
        <div
          className="walnut-cabinet rounded-[24px] p-4 sm:p-5 text-paper shadow-e1"
          role="group"
          aria-label="শব্দভাণ্ডার ট্র্যাক"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="text-xs font-semibold text-amber-200/90">
              ভোকাবুলারি ট্র্যাক বেছে নিন
            </span>
            <span className="text-xs text-white/75">
              সব ট্র্যাক একই দৈনিক লুপে চলে
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 items-end px-1">
            {VOCAB_TRACKS.map((track, idx) => {
              const isActive = activeTrack === track.id
              const spineStyles = [
                'bg-[#0A5C46] border-leaf/60 h-[74px]',
                'bg-[#0B4F6C] border-sky-300/60 h-[82px]',
                'bg-[#3B1D60] border-amber-300/70 h-[78px]',
                'bg-[#8C3B19] border-gold/70 h-[70px]',
              ]
              const spineCls = spineStyles[idx % spineStyles.length]

              return (
                <button
                  key={track.id}
                  type="button"
                  disabled={switchingTrack}
                  onClick={() => void handleSwitchTrack(track.id)}
                  className={`press ${spineCls} rounded-t-lg rounded-b-[3px] border-t-[3px] px-2 py-2 flex flex-col items-center justify-between text-white shadow-e2 transition-transform disabled:opacity-60 ${
                    isActive
                      ? '-translate-y-1.5 ring-2 ring-leaf'
                      : 'opacity-80 hover:opacity-100'
                  }`}
                >
                  <span className="w-5 h-[2px] rounded-full bg-white/40" />
                  <span className="font-serif font-bold text-xs leading-tight text-center line-clamp-2">
                    {track.labelBn}
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      isActive ? 'text-leaf' : 'text-white/70'
                    }`}
                  >
                    {isActive ? 'চালু ✓' : 'ট্র্যাক'}
                  </span>
                </button>
              )
            })}
          </div>
          <div className="shelf-plank w-full mt-2.5" />
        </div>

        {/* Smart Catch-Up Backlog Banner */}
        {!loading && dueReviewWords.length > Math.round(dailyGoal * 1.5) && (
          <div className="p-4 rounded-card bg-gold-soft border border-gold/25 flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-gold-ink">
                Smart Catch-Up · {dueReviewWords.length}টি রিভিশন জমেছে
              </p>
              <p className="text-[11px] text-gold-ink/80 mt-0.5">
                চাপ কমাতে আজকে শুধু ছোট ব্যাচে রিভিশন শেষ করুন।
              </p>
            </div>
            <button
              type="button"
              onClick={() => startFlashcards(dueReviewWords.slice(0, 20))}
              className="px-3.5 py-2 rounded-full bg-nav text-white text-xs font-semibold shrink-0 press"
            >
              ২০টি রিভিশন
            </button>
          </div>
        )}

        {/* 3 Primary Underline Tabs */}
        <div className="border-b border-ink/10 flex items-center gap-6 text-sm overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveTab('current')}
            className={`whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
              activeTab === 'current'
                ? 'text-brand font-semibold border-b-2 border-brand pb-2.5 -mb-px'
                : 'text-ink-3 hover:text-ink font-medium border-b-2 border-transparent pb-2.5 -mb-px'
            }`}
          >
            <span>আজকের সেট</span>
            <span className="tabular-nums text-xs opacity-80">({currentSetNumber})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('review')}
            className={`whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
              activeTab === 'review'
                ? 'text-brand font-semibold border-b-2 border-brand pb-2.5 -mb-px'
                : 'text-ink-3 hover:text-ink font-medium border-b-2 border-transparent pb-2.5 -mb-px'
            }`}
          >
            <span>রিভিশন</span>
            {!summaryLoading && dueReviewsCount > 0 && (
              <span className="tabular-nums px-2 py-0.5 rounded-full text-[11px] font-semibold bg-gold-soft text-gold-ink">
                {dueReviewsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('learned')}
            className={`whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors ${
              activeTab === 'learned'
                ? 'text-brand font-semibold border-b-2 border-brand pb-2.5 -mb-px'
                : 'text-ink-3 hover:text-ink font-medium border-b-2 border-transparent pb-2.5 -mb-px'
            }`}
          >
            <span>শেখা শব্দ</span>
            <span className="tabular-nums text-xs opacity-80">({learnedWords.length})</span>
          </button>
        </div>

        {loading ? (
          <div className="space-y-3 py-2">
            <Skeleton className="h-28 w-full rounded-card" />
            <Skeleton className="h-16 w-full rounded-card" />
            <Skeleton className="h-16 w-full rounded-card" />
            <Skeleton className="h-16 w-full rounded-card" />
          </div>
        ) : (
          <>
            {/* ── TAB 1: Current Drip Set ────────────────────────────────── */}
            {activeTab === 'current' && (
              <div className="space-y-4">
                {/* Progress & Flashcard CTA Card */}
                <div className="bg-surface border border-ink/10 rounded-card p-4 sm:p-5 card-elevated space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-brand">
                      Set {currentSetNumber} অগ্রগতি
                    </span>
                    <span className="text-xs font-semibold tabular-nums text-ink">
                      {summaryLoading ? '—' : `${learnedToday} / ${goal} শেখা হয়েছে`}
                    </span>
                  </div>

                  <div className="h-2 rounded-full bg-brand-100 overflow-hidden">
                    <div
                      className="h-full bg-brand rounded-full bar-fill transition-all duration-500"
                      style={{
                        width: !summaryLoading && goal > 0
                          ? `${Math.min(100, (learnedToday / goal) * 100)}%`
                          : '0%',
                      }}
                    />
                  </div>

                  {currentSetWords.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        startFlashcards(
                          currentSetWords.filter(w => !w.is_seen).length > 0
                            ? currentSetWords.filter(w => !w.is_seen)
                            : currentSetWords
                        )
                      }
                      className={
                        isCurrentSetFinished
                          ? 'w-full rounded-full py-2.5 px-4 text-sm font-semibold inline-flex items-center justify-center gap-2 bg-surface border border-brand/30 text-brand hover:bg-brand-50 press transition-colors'
                          : 'w-full rounded-full py-3 px-4 text-sm font-semibold inline-flex items-center justify-center gap-2 bg-brand text-white shadow-e1 press transition-colors'
                      }
                    >
                      <Layers size={16} />
                      <span>
                        {isCurrentSetFinished
                          ? 'আবার ফ্ল্যাশকার্ডে ঝালিয়ে নিন'
                          : 'ফ্ল্যাশকার্ড দিয়ে শিখুন (Flashcards)'}
                      </span>
                    </button>
                  )}
                </div>

                {/* Unlock Next Set Completion Card (calm + SVG .check-draw) */}
                {isCurrentSetFinished && !bankExhausted && (
                  <div className="bg-surface rounded-hero border border-ink/10 shadow-e1 p-6 text-center space-y-3">
                    <div className="w-12 h-12 rounded-full bg-leaf-soft text-brand flex items-center justify-center mx-auto">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M5 13l4 4L19 7"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          className="check-draw"
                        />
                      </svg>
                    </div>
                    <h3 className="font-serif text-xl font-semibold text-ink">
                      অভিনন্দন! Set {currentSetNumber} সম্পন্ন হয়েছে 🎉
                    </h3>
                    <p className="text-xs text-ink-2">
                      এখন আপনি পরবর্তী {dailyGoal}টি শব্দের নতুন সেট (Set {currentSetNumber + 1}) আনলক করতে পারেন।
                    </p>
                    <button
                      type="button"
                      onClick={handleUnlockNextSet}
                      disabled={unlocking}
                      className="inline-flex items-center justify-center gap-2 bg-brand text-white rounded-full shadow-e1 press font-semibold text-sm py-2.5 px-6 disabled:opacity-60"
                    >
                      <Unlock size={16} />
                      <span>{unlocking ? 'আনলক হচ্ছে...' : `Set ${currentSetNumber + 1} আনলক করুন`}</span>
                    </button>
                  </div>
                )}

                {bankExhausted && (
                  <div className="bg-surface rounded-hero border border-ink/10 shadow-e1 p-6 text-center space-y-2.5">
                    <div className="w-12 h-12 rounded-full bg-leaf-soft text-brand flex items-center justify-center mx-auto">
                      <Sparkles size={22} />
                    </div>
                    <h3 className="font-serif text-lg font-semibold text-ink">
                      ওয়ার্ড ব্যাংকের সব শব্দ শেখা সম্পন্ন!
                    </h3>
                    <p className="text-xs text-ink-2">
                      অ্যাডমিন নতুন শব্দ আপলোড করলে আবার নতুন সেট আনলক করতে পারবেন।
                    </p>
                  </div>
                )}

                {/* Calm Locked Next Set Banner */}
                {!isCurrentSetFinished && currentSetWords.length > 0 && (
                  <div className="bg-surface-2/80 border border-ink/10 rounded-card p-4 text-ink-3 flex items-center gap-2.5 text-xs">
                    <Lock size={15} className="shrink-0" />
                    <span>Set {currentSetNumber}-এর সব শব্দ শেষ করলে Set {currentSetNumber + 1} আনলক হবে।</span>
                  </div>
                )}

                {/* Word List Rows */}
                <div className="space-y-2.5">
                  {currentSetWords.map(item => {
                    const w = item.word
                    if (!w) return null
                    return (
                      <div
                        key={item.id}
                        className="bg-surface border border-ink/10 rounded-card px-4 py-3.5 card-elevated flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-serif font-semibold text-lg text-ink leading-snug">
                              {w.word}
                            </h3>
                            <DifficultyBadge difficulty={w.difficulty} />
                          </div>
                          <p className="text-sm text-ink-2 leading-[1.6] mt-0.5 line-clamp-1">
                            {w.bangla_meaning}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => playAudio(w.word)}
                            className="w-9 h-9 rounded-full bg-brand-50 text-brand flex items-center justify-center press"
                            title="উচ্চারণ শুনুন"
                            aria-label="উচ্চারণ শুনুন"
                          >
                            <Volume2 size={15} />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleToggleBookmark(item)}
                            title={item.is_saved ? 'সংরক্ষিত' : 'শব্দভাণ্ডারে সেভ করুন'}
                            aria-label={item.is_saved ? 'সংরক্ষিত' : 'শব্দভাণ্ডারে সেভ করুন'}
                            className={`w-9 h-9 rounded-full border flex items-center justify-center press transition-colors ${
                              item.is_saved
                                ? 'bg-brand-50 border-brand/25 text-brand'
                                : 'bg-surface border-ink/10 text-ink-3 hover:text-brand'
                            }`}
                          >
                            {item.is_saved ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
                          </button>

                          {item.is_seen ? (
                            <span
                              title="শেখা হয়েছে"
                              aria-label="শেখা হয়েছে"
                              className="w-8 h-8 rounded-full bg-brand text-white flex items-center justify-center"
                            >
                              <Check size={15} strokeWidth={2.6} />
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleMarkLearned(item)}
                              title="শেখা হয়েছে চিহ্নিত করুন"
                              aria-label="শেখা হয়েছে চিহ্নিত করুন"
                              className="w-8 h-8 rounded-full border-2 border-ink/20 hover:border-brand flex items-center justify-center press transition-colors"
                            />
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {/* ── TAB 2: Leitner Due Reviews ─────────────────────────────── */}
            {activeTab === 'review' && (
              <div className="space-y-4">
                <div className="bg-surface border border-ink/10 rounded-card p-5 card-elevated space-y-3">
                  <h2 className="font-serif text-xl font-semibold text-ink">
                    রিভিশন — আগে শেখা শব্দ
                  </h2>
                  <p className="text-xs text-ink-2 leading-relaxed">
                    ভুলে যাওয়া শব্দগুলো ১ দিন পরপর এবং মনে থাকা শব্দগুলো ২, ৪, ৮ ও ১৬ দিন পরপর এখানে রিভিশনের জন্য আসে।
                  </p>

                  {reviewSourceOptions.length >= 2 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                      <button
                        type="button"
                        onClick={() => setReviewSourceFilter('all')}
                        className={`px-3.5 py-1.5 rounded-full text-xs shrink-0 press transition-colors ${
                          reviewSourceFilter === 'all'
                            ? 'bg-brand text-surface font-semibold shadow-e1'
                            : 'bg-paper border border-ink/10 text-ink-2 font-medium'
                        }`}
                      >
                        সব উৎস ({dueReviewWords.length})
                      </button>
                      {reviewSourceOptions.map(opt => (
                        <button
                          key={opt.label}
                          type="button"
                          onClick={() => setReviewSourceFilter(opt.label)}
                          className={`px-3.5 py-1.5 rounded-full text-xs shrink-0 press transition-colors ${
                            reviewSourceFilter === opt.label
                              ? 'bg-brand text-surface font-semibold shadow-e1'
                              : 'bg-paper border border-ink/10 text-ink-2 font-medium'
                          }`}
                        >
                          {opt.label} ({opt.count})
                        </button>
                      ))}
                    </div>
                  )}

                  {filteredDueReviewWords.length > 0 && (
                    <button
                      type="button"
                      onClick={() => startFlashcards(filteredDueReviewWords)}
                      className="w-full rounded-full bg-brand text-white font-semibold text-sm py-3 px-4 shadow-e1 press inline-flex items-center justify-center gap-2"
                    >
                      <RotateCcw size={16} />
                      <span>{filteredDueReviewWords.length}টি শব্দ রিভিশন শুরু করুন</span>
                    </button>
                  )}
                </div>

                {filteredDueReviewWords.length === 0 ? (
                  reviewSourceFilter !== 'all' ? (
                    <div className="bg-surface border border-ink/10 rounded-card p-6 text-center space-y-3 card-elevated">
                      <CheckCircle2 size={24} className="text-brand mx-auto" />
                      <p className="text-sm font-bold text-ink">
                        &ldquo;{reviewSourceFilter}&rdquo;-এর সব শব্দ আজ রিভিশন হয়ে গেছে ✓
                      </p>
                      <button
                        type="button"
                        onClick={() => setReviewSourceFilter('all')}
                        className="press px-4 py-2 rounded-full bg-brand text-white text-xs font-bold shadow-e1"
                      >
                        সব উৎসের রিভিশন দেখুন
                      </button>
                    </div>
                  ) : (
                    <EmptyState
                      icon={<CheckCircle2 size={22} />}
                      title="আজকের রিভিশন শেষ ✓"
                      description="আগামীকাল আবার নতুন রিভিশন শব্দ আসবে।"
                    />
                  )
                ) : (
                  <div className="space-y-2.5">
                    {filteredDueReviewWords.map(item => (
                      <div
                        key={item.id}
                        className="bg-surface border border-ink/10 rounded-card px-4 py-3.5 card-elevated flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-serif font-semibold text-lg text-ink leading-snug">
                              {item.word?.word}
                            </p>
                            {item.source_title && (
                              <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-surface-2 text-ink-2">
                                {item.source_type === 'book' ? (
                                  <BookOpen size={11} className="text-brand" />
                                ) : (
                                  <Newspaper size={11} className="text-brand" />
                                )}
                                <span className="max-w-[160px] truncate">{item.source_title}</span>
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-ink-2 leading-[1.6] mt-0.5 line-clamp-1">
                            {item.word?.bangla_meaning}
                          </p>
                        </div>
                        <span className="text-xs font-semibold tabular-nums px-2.5 py-1 rounded-full bg-gold-soft text-gold-ink shrink-0">
                          Box {item.leitner_box}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ── TAB 3: Learned Words Archive ───────────────────────────── */}
            {activeTab === 'learned' && (
              <div className="space-y-4">
                {availableSetNumbers.length > 0 && (
                  <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                    <button
                      type="button"
                      onClick={() => setLearnedFilterSet('all')}
                      className={`px-3.5 py-1.5 rounded-full text-xs shrink-0 press ${
                        learnedFilterSet === 'all'
                          ? 'bg-brand text-surface font-semibold shadow-e1'
                          : 'bg-surface border border-ink/10 text-ink-2 font-medium'
                      }`}
                    >
                      সব সেট ({learnedWords.length})
                    </button>
                    {availableSetNumbers.map(num => (
                      <button
                        type="button"
                        key={num}
                        onClick={() => setLearnedFilterSet(String(num))}
                        className={`px-3.5 py-1.5 rounded-full text-xs shrink-0 tabular-nums press ${
                          learnedFilterSet === String(num)
                            ? 'bg-brand text-surface font-semibold shadow-e1'
                            : 'bg-surface border border-ink/10 text-ink-2 font-medium'
                        }`}
                      >
                        Set {num}
                      </button>
                    ))}
                  </div>
                )}

                {filteredLearned.length === 0 ? (
                  <EmptyState
                    icon={<BookOpen size={22} />}
                    title="এখনো কোনো শব্দ শেখা শেষ হয়নি"
                    description='"আজকের সেট" থেকে শব্দগুলো শিখে চিহ্নিত করলে এখানে জমা থাকবে।'
                  />
                ) : (
                  <div className="space-y-2.5">
                    {filteredLearned.map(item => {
                      const w = item.word
                      if (!w) return null
                      return (
                        <div
                          key={item.id}
                          className="bg-surface border border-ink/10 rounded-card px-4 py-3.5 card-elevated flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="font-serif font-semibold text-lg text-ink leading-snug">
                                {w.word}
                              </h3>
                              <DifficultyBadge difficulty={w.difficulty} />
                            </div>
                            <p className="text-sm text-ink-2 leading-[1.6] mt-0.5 line-clamp-1">
                              {w.bangla_meaning}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] font-medium tabular-nums text-ink-3">
                              Set {item.drip_set} · B{item.leitner_box}
                            </span>
                            <button
                              type="button"
                              onClick={() => playAudio(w.word)}
                              className="w-9 h-9 rounded-full bg-brand-50 text-brand flex items-center justify-center press"
                              title="উচ্চারণ শুনুন"
                              aria-label="উচ্চারণ শুনুন"
                            >
                              <Volume2 size={15} />
                            </button>
                            <span
                              aria-label="শেখা হয়েছে"
                              className="w-8 h-8 rounded-full bg-brand text-white flex items-center justify-center"
                            >
                              <Check size={15} strokeWidth={2.6} />
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
