import { useState, useEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft, Zap, RotateCcw, CheckCircle2, Volume2, Layers,
  Sparkles, Lock, Unlock, Loader2, LogIn, Bookmark, BookmarkCheck,
  BookOpen, Check, X
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import Logo from '../../components/Logo'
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

function DifficultyBadge({ difficulty }: { difficulty?: string | null }) {
  if (!difficulty) return null
  if (difficulty === 'basic')    return <span className="badge-easy">Basic</span>
  if (difficulty === 'bcs')      return <span className="badge-bcs">BCS</span>
  if (difficulty === 'advanced') return <span className="badge-advanced">Advanced</span>
  return null
}

export default function DailyWords() {
  const { user, profile, loading: authLoading, refreshProfile } = useAuth()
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

  const [activeTrack, setActiveTrack] = useState<string>(() =>
    getVocabTrack(profile?.daily_track).id
  )
  const [switchingTrack, setSwitchingTrack] = useState(false)
  const [activeTab, setActiveTab] = useState<DailyTab>('current')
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

  // Learned filter
  const [learnedFilterSet, setLearnedFilterSet] = useState<string>('all')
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
    if (profile?.daily_track) {
      setActiveTrack(getVocabTrack(profile.daily_track).id)
    }
  }, [profile?.daily_track])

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

  const filteredLearned = useMemo(() => {
    if (learnedFilterSet === 'all') return [...learnedWords].reverse()
    const num = Number(learnedFilterSet)
    return learnedWords.filter(w => w.drip_set === num)
  }, [learnedWords, learnedFilterSet])

  // ── Not Logged In ───────────────────────────────────────────────────
  if (!authLoading && !user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-5 space-y-6 animate-fade-in font-ui">
        <header className="flex items-center justify-between pb-2 border-b border-slate-200">
          <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0A5C46]">
            <ArrowLeft size={16} />
            <span>হোম</span>
          </Link>
          <Logo className="h-8 w-auto" />
        </header>

        <div className="card-plain text-center py-10 space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#0A5C46] flex items-center justify-center mx-auto">
            <Zap size={28} />
          </div>
          <h1 className="font-display text-2xl font-black text-[#0B2A22]">
            দৈনিক শব্দ চর্চা (Daily Words)
          </h1>
          <p className="text-sm text-slate-600 max-w-sm mx-auto leading-relaxed">
            আপনার ব্যক্তিগত লক্ষ্য (৫, ১০ বা ২০টি শব্দ) অনুযায়ী Day 1 থেকে শব্দ শেখা ও ফ্ল্যাশকার্ড রিভিশন শুরু করতে লগইন করুন।
          </p>
          <Link to="/login" className="btn-primary inline-flex text-sm py-2.5 px-6">
            <LogIn size={16} />
            <span>লগইন করুন (Sign In)</span>
          </Link>
        </div>
      </div>
    )
  }

  // ── Active Flashcard Session View (Screen 4 Swipeable Deck) ──────────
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

    return (
      <div className="max-w-md mx-auto px-4 pt-4 pb-24 space-y-6 animate-fade-in">
        {/* Top Close + Progress Bar + Counter */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setFlashcardQueue(null)}
            className="w-10 h-10 rounded-full bg-white border border-[#EAE6DC] shadow-sm flex items-center justify-center text-[#11231D] shrink-0"
            aria-label="Close"
          >
            <X size={18} />
          </button>
          <div className="flex-1 h-2 rounded-full bg-[#EAE6DC] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#08543F] transition-all duration-300"
              style={{ width: `${((flashIndex + 1) / flashcardQueue.length) * 100}%` }}
            />
          </div>
          <span className="text-xs font-extrabold text-[#11231D] shrink-0">
            {flashIndex + 1}/{flashcardQueue.length}
          </span>
        </div>

        {/* Stacked Swipeable Card Deck */}
        <div className="relative pt-2 pb-2">
          {/* Background stacked card */}
          {flashIndex + 1 < flashcardQueue.length && (
            <div className="absolute inset-x-3 top-4 bottom-0 rounded-[28px] bg-white/70 border border-[#EAE6DC] rotate-[2deg] pointer-events-none" />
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
              transition: dragStartX === null ? 'transform 0.22s ease-out' : 'none',
            }}
            className="relative bg-white rounded-[28px] border border-[#EAE6DC] shadow-[0_14px_34px_rgba(17,35,29,0.08)] min-h-[340px] p-6 flex flex-col justify-between select-none touch-pan-y cursor-pointer"
          >
            {/* Top Badge + Stamp */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="px-3 py-1 rounded-full text-[11px] font-extrabold bg-[#EEF8D6] text-[#11231D]">
                  {modeBadge}
                </span>
                {isWordLeech(w.id) && (
                  <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-[#FFF5D6] text-[#92580A]">
                    কঠিন শব্দ · বাক্যে মনে রাখুন
                  </span>
                )}
              </div>
              {swipeStamp ? (
                <span
                  className={`px-3 py-1 rounded-lg text-xs font-extrabold border-2 ${
                    swipeStamp === 'জানি'
                      ? 'border-[#08543F] text-[#08543F] bg-[#E8F5EE]'
                      : 'border-[#E13838] text-[#E13838] bg-red-50'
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
                  className="w-9 h-9 rounded-full bg-[#DCF69A] text-[#11231D] flex items-center justify-center"
                  title="উচ্চারণ শুনুন"
                >
                  <Volume2 size={16} />
                </button>
              )}
            </div>

            {/* Card Center */}
            <div className="my-5 space-y-4">
              {!isFlipped ? (
                isTypingBox ? (
                  <div className="space-y-4">
                    <p className="text-xs font-bold text-slate-400">বাংলা অর্থ দেখে ইংরেজি শব্দ লিখুন</p>
                    <p className="bn text-2xl font-extrabold text-[#11231D]">"{w.bangla_meaning}"</p>
                    <input
                      type="text"
                      value={typedAnswer}
                      onChange={e => setTypedAnswer(e.target.value)}
                      onClick={e => e.stopPropagation()}
                      placeholder="Type English word..."
                      className="w-full px-4 py-3 rounded-2xl border border-[#EAE6DC] bg-[#FAF9F5] text-base font-bold text-[#11231D] focus:outline-none focus:border-[#08543F]"
                    />
                    <div className="flex items-center gap-2">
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
                        className="px-4 py-2 rounded-full bg-[#08543F] text-white text-xs font-bold"
                      >
                        যাচাই করুন
                      </button>
                      {typedFeedback === 'hint' && (
                        <span className="text-xs font-bold text-amber-700">
                          ইঙ্গিত: "{w.word.charAt(0).toUpperCase()}..." ({w.word.length} অক্ষর)
                        </span>
                      )}
                    </div>
                  </div>
                ) : clozeSentence ? (
                  <div className="space-y-4">
                    <p className="font-display text-[22px] font-extrabold text-[#11231D] leading-snug">
                      {clozeSentence}
                    </p>
                    {box <= 2 && (
                      <p className="text-xs text-slate-500 font-medium">
                        ইঙ্গিত: বাংলা অর্থ "{w.bangla_meaning}"
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="text-center space-y-2 py-4">
                    <h2 className="font-display text-4xl font-extrabold text-[#11231D] tracking-tight">
                      {w.word}
                    </h2>
                    {w.phonetic && <p className="text-xs text-slate-400">{w.phonetic}</p>}
                  </div>
                )
              ) : (
                <div className="space-y-3 animate-fade-in">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="font-display text-3xl font-extrabold text-[#11231D]">{w.word}</h2>
                    {w.part_of_speech && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#08543F] text-white">
                        {w.part_of_speech}
                      </span>
                    )}
                  </div>
                  <div className="p-3.5 rounded-2xl bg-[#EEF8D6]">
                    <p className="bn text-lg font-extrabold text-[#11231D]">{w.bangla_meaning}</p>
                  </div>
                  {w.example_en && (
                    <p className="text-xs text-slate-600 leading-relaxed italic">"{w.example_en}"</p>
                  )}
                  {box >= 4 && w.example_bn && (
                    <p className="text-xs text-[#08543F] font-semibold">{w.example_bn}</p>
                  )}
                </div>
              )}
            </div>

            <p className="text-center text-[11px] font-semibold text-slate-400">
              {isFlipped ? 'আবার ফ্লিপ করতে ট্যাপ করুন' : 'উল্টাতে ট্যাপ করুন'}
            </p>
          </div>
        </div>

        {/* Circular Red X ("আবার") and Dark Emerald Check ("জানি") */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-center gap-8">
            <button
              onClick={() => handleFlashcardResult(false)}
              disabled={updatingCard}
              className="flex flex-col items-center gap-1 group"
            >
              <div className="w-16 h-16 rounded-full bg-[#E13838] hover:bg-[#c82d2d] text-white shadow-lg flex items-center justify-center transition-transform group-active:scale-90">
                <X size={28} strokeWidth={2.8} />
              </div>
              <span className="text-xs font-extrabold text-[#11231D]">আবার</span>
              <span className="text-[10px] font-semibold text-slate-500">কাল দেখাব</span>
            </button>

            <button
              onClick={() => handleFlashcardResult(true)}
              disabled={updatingCard}
              className="flex flex-col items-center gap-1 group"
            >
              <div className="w-16 h-16 rounded-full bg-[#08543F] hover:bg-[#064030] text-white shadow-lg flex items-center justify-center transition-transform group-active:scale-90">
                <Check size={28} strokeWidth={2.8} />
              </div>
              <span className="text-xs font-extrabold text-[#11231D]">জানি</span>
              <span className="text-[10px] font-semibold text-[#08543F]">আরও পরে দেখাব</span>
            </button>
          </div>

          <p className="text-center text-[11px] text-slate-400 font-medium">
            বাঁয়ে সোয়াইপ = আবার · ডানে সোয়াইপ = জানি
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-xl mx-auto px-4 pt-5 pb-28 space-y-5 animate-fade-in font-ui">
      {/* Top Bar */}
      <header className="flex items-center justify-between pb-2 border-b border-slate-200">
        <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0A5C46]">
          <ArrowLeft size={16} />
          <span>হোম</span>
        </Link>
        <Logo className="h-8 w-auto" />
      </header>

      {/* Title */}
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-black text-[#0B2A22]">
          দৈনিক শব্দভাণ্ডার (Daily Words)
        </h1>
        <p className="text-xs text-slate-600 mt-1">
          আপনার লক্ষ্য: {dailyGoal}টি শব্দ/সেট · আগের সেট শেষ হলে পরেরটি আনলক হবে।
        </p>
        <div className="mt-2.5 flex items-center gap-2 flex-wrap text-[11px] font-bold">
          <span className="px-2.5 py-1 rounded-full bg-[#FFF5D6] text-[#92580A]">
            {summaryLoading ? 'ধারাবাহিকতা: —' : `🔥 ${streak} দিন`}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-[#E8F5EE] text-[#08543F]">
            {summaryLoading
              ? 'অবস্থা: —'
              : doneToday
                ? 'আজ সম্পন্ন ✓'
                : `আজকের লক্ষ্য: ${learnedToday}/${goal}`}
          </span>
        </div>
      </div>

      {/* Extensible Daily Track Pill Switcher */}
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="শব্দভাণ্ডার ট্র্যাক">
        {VOCAB_TRACKS.map(track => {
          const isActive = activeTrack === track.id
          return (
            <button
              key={track.id}
              type="button"
              disabled={switchingTrack}
              onClick={() => void handleSwitchTrack(track.id)}
              className={`px-3 py-1.5 rounded-full text-xs font-extrabold border transition-all disabled:opacity-60 ${
                isActive
                  ? 'bg-[#08543F] text-white border-[#08543F] shadow-sm'
                  : 'bg-white text-[#11231D] border-[#EAE6DC] hover:border-[#08543F]'
              }`}
            >
              {track.labelBn}
            </button>
          )
        })}
      </div>

      {/* 1.5x Backlog Auto-Throttle & Smart Catch-Up Banner */}
      {!loading && dueReviewWords.length > Math.round(dailyGoal * 1.5) && (
        <div className="p-4 rounded-2xl bg-[#FFF5D6] border border-amber-200 flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-extrabold text-[#92580A]">
              Smart Catch-Up · {dueReviewWords.length}টি রিভিশন জমেছে
            </p>
            <p className="text-[11px] text-[#92580A]/80 mt-0.5">
              চাপ কমাতে আজকে শুধু ছোট ব্যাচে রিভিশন শেষ করুন।
            </p>
          </div>
          <button
            onClick={() => startFlashcards(dueReviewWords.slice(0, 20))}
            className="px-3.5 py-2 rounded-full bg-[#11231D] text-white text-xs font-bold shrink-0"
          >
            ২০টি রিভিশন
          </button>
        </div>
      )}

      {/* 3 Tabs */}
      <div className="grid grid-cols-3 gap-1.5 bg-white p-1.5 rounded-2xl border border-[#E8E3DA] shadow-sm text-xs font-bold">
        <button
          onClick={() => setActiveTab('current')}
          className={`py-2 px-2 rounded-xl transition-all ${
            activeTab === 'current' ? 'bg-[#0A5C46] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          আজকের সেট ({currentSetNumber})
        </button>
        <button
          onClick={() => setActiveTab('review')}
          className={`py-2 px-2 rounded-xl transition-all flex items-center justify-center gap-1 ${
            activeTab === 'review' ? 'bg-[#0A5C46] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          <span>রিভিশন</span>
          {!summaryLoading && dueReviewsCount > 0 && (
            <span className={`px-1.5 py-0.5 rounded-full text-[10px] ${
              activeTab === 'review' ? 'bg-white text-[#0A5C46]' : 'bg-amber-100 text-amber-900'
            }`}>
              {dueReviewsCount}
            </span>
          )}
        </button>
        <button
          onClick={() => setActiveTab('learned')}
          className={`py-2 px-2 rounded-xl transition-all ${
            activeTab === 'learned' ? 'bg-[#0A5C46] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-50'
          }`}
        >
          শেখা শব্দ ({learnedWords.length})
        </button>
      </div>

      {loading ? (
        <div className="py-16 text-center">
          <Loader2 size={32} className="animate-spin text-[#0A5C46] mx-auto mb-2" />
          <p className="text-xs text-slate-500">আপনার শব্দ সেট লোড হচ্ছে...</p>
        </div>
      ) : (
        <>
          {/* ── TAB 1: Current Drip Set ────────────────────────────────── */}
          {activeTab === 'current' && (
            <div className="space-y-4">
              {/* Progress & Flashcard CTA Card */}
              <div className="card-plain space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#0A5C46]">
                    Set {currentSetNumber} অগ্রগতি
                  </span>
                  <span className="text-xs font-bold text-[#0B2A22]">
                    {summaryLoading ? '—' : `${learnedToday} / ${goal} শেখা হয়েছে`}
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{
                      width: !summaryLoading && goal > 0
                        ? `${Math.min(100, (learnedToday / goal) * 100)}%`
                        : '0%',
                    }}
                  />
                </div>

                {currentSetWords.length > 0 && (
                  <button
                    onClick={() =>
                      startFlashcards(
                        currentSetWords.filter(w => !w.is_seen).length > 0
                          ? currentSetWords.filter(w => !w.is_seen)
                          : currentSetWords
                      )
                    }
                    className={
                      isCurrentSetFinished
                        ? 'w-full rounded-full py-2.5 px-4 text-sm font-bold inline-flex items-center justify-center gap-2 bg-white border border-[#0A5C46] text-[#0A5C46] hover:bg-emerald-50 transition-colors'
                        : 'btn-primary w-full text-sm py-2.5'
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

              {/* Unlock Next Set Banner */}
              {isCurrentSetFinished && !bankExhausted && (
                <div className="card-pastel-green text-center space-y-3">
                  <Sparkles size={26} className="text-[#0A5C46] mx-auto" />
                  <h3 className="font-display text-xl font-black text-[#0B2A22]">
                    অভিনন্দন! Set {currentSetNumber} সম্পন্ন হয়েছে 🎉
                  </h3>
                  <p className="text-xs text-slate-600">
                    এখন আপনি পরবর্তী {dailyGoal}টি শব্দের নতুন সেট (Set {currentSetNumber + 1}) আনলক করতে পারেন।
                  </p>
                  <button
                    onClick={handleUnlockNextSet}
                    disabled={unlocking}
                    className="btn-primary mx-auto text-sm py-2.5 px-6"
                  >
                    <Unlock size={16} />
                    <span>{unlocking ? 'আনলক হচ্ছে...' : `Set ${currentSetNumber + 1} আনলক করুন`}</span>
                  </button>
                </div>
              )}

              {bankExhausted && (
                <div className="card-plain text-center py-8 space-y-2">
                  <CheckCircle2 size={30} className="text-[#0A5C46] mx-auto" />
                  <h3 className="font-display text-lg font-bold text-[#0B2A22]">
                    ওয়ার্ড ব্যাংকের সব শব্দ শেখা সম্পন্ন!
                  </h3>
                  <p className="text-xs text-slate-500">
                    অ্যাডমিন নতুন শব্দ আপলোড করলে আবার নতুন সেট আনলক করতে পারবেন।
                  </p>
                </div>
              )}

              {!isCurrentSetFinished && currentSetWords.length > 0 && (
                <div className="flex items-center gap-2 text-[11px] text-slate-500 px-1">
                  <Lock size={13} className="text-amber-600 shrink-0" />
                  <span>Set {currentSetNumber}-এর সব শব্দ শেষ করলে Set {currentSetNumber + 1} আনলক হবে।</span>
                </div>
              )}

              {/* Word Cards in Current Set */}
              <div className="space-y-3">
                {currentSetWords.map(item => {
                  const w = item.word
                  if (!w) return null
                  return (
                    <div key={item.id} className="card-plain !p-4 sm:!p-5 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-display text-2xl font-black text-[#0B2A22]">
                              {w.word}
                            </h3>
                            <button
                              onClick={() => playAudio(w.word)}
                              className="p-1.5 rounded-lg bg-emerald-50 text-[#0A5C46] hover:bg-emerald-100"
                              title="উচ্চারণ শুনুন"
                            >
                              <Volume2 size={15} />
                            </button>
                            {w.phonetic && <span className="text-xs text-slate-500">{w.phonetic}</span>}
                          </div>
                          <div className="flex items-center gap-1.5 mt-1.5">
                            {w.part_of_speech && (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-[#0A5C46] border border-emerald-200">
                                {w.part_of_speech}
                              </span>
                            )}
                            <DifficultyBadge difficulty={w.difficulty} />
                          </div>
                        </div>

                        <button
                          onClick={() => handleToggleBookmark(item)}
                          title={item.is_saved ? 'সংরক্ষিত' : 'শব্দভাণ্ডারে সেভ করুন'}
                          className={`p-2 rounded-xl border transition-colors ${
                            item.is_saved
                              ? 'bg-emerald-50 border-emerald-200 text-[#0A5C46]'
                              : 'bg-white border-slate-200 text-slate-400 hover:text-[#0A5C46]'
                          }`}
                        >
                          {item.is_saved ? <BookmarkCheck size={16} /> : <Bookmark size={16} />}
                        </button>
                      </div>

                      <div className="p-3 rounded-2xl bg-[#F0FAF5] border border-[#A7F3D0]">
                        <p className="bn font-bold text-[#0B2A22] !text-[16px]">{w.bangla_meaning}</p>
                      </div>

                      {w.example_en && (
                        <p className="font-body text-sm text-slate-700 italic border-l-2 border-[#0A5C46] pl-3">
                          "{w.example_en}"
                        </p>
                      )}

                      <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                        <span className="text-[11px] text-slate-400">
                          Leitner Box {item.leitner_box}
                        </span>
                        {item.is_seen ? (
                          <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0A5C46]">
                            <CheckCircle2 size={15} />
                            <span>শেখা হয়েছে</span>
                          </span>
                        ) : (
                          <button
                            onClick={() => handleMarkLearned(item)}
                            className="text-xs font-bold px-3 py-1.5 rounded-xl bg-[#0A5C46] text-white hover:bg-[#084837] flex items-center gap-1 transition-colors"
                          >
                            <Check size={14} />
                            <span>শেখা হয়েছে চিহ্নিত করুন</span>
                          </button>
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
              <div className="card-plain space-y-3">
                <h2 className="font-display text-xl font-bold text-[#0B2A22]">
                  রিভিশন — আগে শেখা শব্দ
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  ভুলে যাওয়া শব্দগুলো ১ দিন পরপর এবং মনে থাকা শব্দগুলো ২, ৪, ৮ ও ১৬ দিন পরপর এখানে রিভিশনের জন্য আসে।
                </p>

                {dueReviewWords.length > 0 ? (
                  <button
                    onClick={() => startFlashcards(dueReviewWords)}
                    className="btn-primary w-full text-sm py-2.5"
                  >
                    <RotateCcw size={16} />
                    <span>{dueReviewWords.length}টি শব্দ রিভিশন শুরু করুন</span>
                  </button>
                ) : (
                  <div className="p-5 rounded-2xl bg-[#F0FAF5] border border-[#A7F3D0] text-center space-y-1">
                    <CheckCircle2 size={24} className="text-[#0A5C46] mx-auto" />
                    <p className="text-sm font-bold text-[#0B2A22]">আজকের রিভিশন শেষ ✓</p>
                    <p className="text-xs text-slate-600">আগামীকাল আবার নতুন রিভিশন শব্দ আসবে।</p>
                  </div>
                )}
              </div>

              {dueReviewWords.map(item => (
                <div key={item.id} className="card-plain !p-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-display text-lg font-bold text-[#0B2A22]">{item.word?.word}</p>
                    <p className="text-xs text-slate-500">{item.word?.bangla_meaning}</p>
                  </div>
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                    Box {item.leitner_box}
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* ── TAB 3: Learned Words Archive ───────────────────────────── */}
          {activeTab === 'learned' && (
            <div className="space-y-4">
              {/* Filter by Set */}
              {availableSetNumbers.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                  <button
                    onClick={() => setLearnedFilterSet('all')}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 border ${
                      learnedFilterSet === 'all'
                        ? 'bg-[#0A5C46] text-white border-[#0A5C46]'
                        : 'bg-white text-slate-700 border-[#E8E3DA]'
                    }`}
                  >
                    সব সেট ({learnedWords.length})
                  </button>
                  {availableSetNumbers.map(num => (
                    <button
                      key={num}
                      onClick={() => setLearnedFilterSet(String(num))}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 border ${
                        learnedFilterSet === String(num)
                          ? 'bg-[#0A5C46] text-white border-[#0A5C46]'
                          : 'bg-white text-slate-700 border-[#E8E3DA]'
                      }`}
                    >
                      Set {num}
                    </button>
                  ))}
                </div>
              )}

              {filteredLearned.length === 0 ? (
                <div className="card-plain text-center py-10 space-y-2">
                  <BookOpen size={30} className="text-[#0A5C46] mx-auto opacity-75" />
                  <p className="text-sm font-bold text-[#0B2A22]">এখনো কোনো শব্দ শেখা শেষ হয়নি</p>
                  <p className="text-xs text-slate-500">
                    "আজকের সেট" থেকে শব্দগুলো শিখে চিহ্নিত করলে এখানে জমা থাকবে।
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredLearned.map(item => {
                    const w = item.word
                    if (!w) return null
                    return (
                      <div key={item.id} className="card-plain !p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <h3 className="font-display text-xl font-black text-[#0B2A22]">{w.word}</h3>
                            <button
                              onClick={() => playAudio(w.word)}
                              className="p-1 rounded-lg bg-emerald-50 text-[#0A5C46]"
                            >
                              <Volume2 size={14} />
                            </button>
                            <DifficultyBadge difficulty={w.difficulty} />
                          </div>
                          <span className="text-[11px] font-semibold text-slate-500">
                            Set {item.drip_set} · Box {item.leitner_box}
                          </span>
                        </div>
                        <p className="bn text-sm font-bold text-[#0A5C46]">{w.bangla_meaning}</p>
                        {w.example_en && (
                          <p className="text-xs text-slate-600 italic">"{w.example_en}"</p>
                        )}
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
  )
}
