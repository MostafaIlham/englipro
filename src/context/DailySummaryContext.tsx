import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'
import { dhakaDayStartISO, getDhakaTodayISO } from '../lib/dhakaDate'
import { getVocabTrack, matchesVocabTrackSource } from '../lib/vocabTracks'

const DAILY_SUMMARY_REFRESH_EVENT = 'daily-summary:refresh'

interface DripProgressRow {
  drip_set: number | null
  is_seen: boolean
  source: string | null
}

interface ProfileSummaryRow {
  streak: number | null
  daily_goal: number | null
  daily_track: string | null
}

interface DailySummaryState {
  userId: string | null
  goal: number
  learnedToday: number
  dueReviewsCount: number
  reviewsDoneToday: number
  streak: number
  doneToday: boolean
  loading: boolean
}

export interface DailySummary {
  goal: number
  learnedToday: number
  dueReviewsCount: number
  reviewsDoneToday: number
  todaysPlanCount: number
  streak: number
  doneToday: boolean
  loading: boolean
  refresh: () => Promise<void>
  optimisticDecrementDue: () => void
}

const DailySummaryContext = createContext<DailySummary | null>(null)

export function DailySummaryProvider({ children }: { children: ReactNode }) {
  const { user, profile, loading: authLoading } = useAuth()
  const currentUserId = user?.id ?? null

  const defaultGoal = profile?.daily_goal || 10
  const fallbackStreak = profile?.streak ?? 0
  const fallbackTrack = getVocabTrack(profile?.daily_track).id

  const requestIdRef = useRef(0)
  const mountedRef = useRef(true)

  const [state, setState] = useState<DailySummaryState>(() => ({
    userId: currentUserId,
    goal: defaultGoal,
    learnedToday: 0,
    dueReviewsCount: 0,
    reviewsDoneToday: 0,
    streak: currentUserId ? fallbackStreak : 0,
    doneToday: false,
    loading: Boolean(currentUserId) || authLoading,
  }))

  // Immediately purge any stale account state whenever currentUserId changes or user signs out
  useEffect(() => {
    setState({
      userId: currentUserId,
      goal: defaultGoal,
      learnedToday: 0,
      dueReviewsCount: 0,
      reviewsDoneToday: 0,
      streak: currentUserId ? fallbackStreak : 0,
      doneToday: false,
      loading: authLoading || Boolean(currentUserId),
    })
  }, [currentUserId, authLoading, defaultGoal, fallbackStreak])

  const fetchSummary = useCallback(async () => {
    if (authLoading) return

    const reqId = ++requestIdRef.current
    const targetUserId = user?.id ?? null

    if (!targetUserId) {
      if (!mountedRef.current || reqId !== requestIdRef.current) return
      setState({
        userId: null,
        goal: defaultGoal,
        learnedToday: 0,
        dueReviewsCount: 0,
        reviewsDoneToday: 0,
        streak: 0,
        doneToday: false,
        loading: false,
      })
      return
    }

    const today = getDhakaTodayISO()
    const todayStartISO = dhakaDayStartISO(today)

    try {
      const [dripRes, dueRes, reviewsDoneRes, profileRes] = await Promise.all([
        supabase
          .from('user_words')
          .select('drip_set, is_seen, source')
          .eq('user_id', targetUserId)
          .not('drip_set', 'is', null),
        supabase
          .from('user_words')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', targetUserId)
          .eq('is_seen', true)
          .not('next_review', 'is', null)
          .lte('next_review', today),
        supabase
          .from('user_words')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', targetUserId)
          .gte('last_reviewed_at', todayStartISO),
        supabase
          .from('profiles')
          .select('streak, daily_goal, daily_track')
          .eq('id', targetUserId)
          .maybeSingle(),
      ])

      if (!mountedRef.current || reqId !== requestIdRef.current) return

      const profRow = profileRes.data as ProfileSummaryRow | null
      const baseGoal = profRow?.daily_goal || defaultGoal
      const streak = profRow?.streak ?? fallbackStreak
      const activeTrack = getVocabTrack(profRow?.daily_track || fallbackTrack).id

      const allDripRows = (dripRes.data as DripProgressRow[] | null) || []
      const dripRows = allDripRows.filter((r) =>
        matchesVocabTrackSource(r.source, activeTrack),
      )
      let learnedToday = 0
      let goal = baseGoal

      if (dripRows.length > 0) {
        const maxSet = Math.max(...dripRows.map((r) => r.drip_set ?? 1))
        const inSet = dripRows.filter((r) => r.drip_set === maxSet)
        learnedToday = inSet.filter((r) => r.is_seen).length
        if (inSet.length > 0) {
          goal = inSet.length
        }
      }

      const dueReviewsCount = dueRes.count ?? 0
      const reviewsDoneToday = reviewsDoneRes.count ?? 0
      const dueAtStart = dueReviewsCount + reviewsDoneToday
      const doneToday =
        (goal > 0 && learnedToday >= goal) ||
        (dueAtStart > 0 && reviewsDoneToday >= Math.min(5, dueAtStart))

      setState({
        userId: targetUserId,
        goal,
        learnedToday,
        dueReviewsCount,
        reviewsDoneToday,
        streak,
        doneToday,
        loading: false,
      })
    } catch (err) {
      console.error('Error loading daily summary:', err)
      if (!mountedRef.current || reqId !== requestIdRef.current) return
      setState((prev) => ({
        ...prev,
        userId: targetUserId,
        loading: false,
      }))
    }
  }, [authLoading, user?.id, defaultGoal, fallbackStreak, fallbackTrack])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    void fetchSummary()
  }, [fetchSummary])

  useEffect(() => {
    const handleRefreshEvent = () => {
      void fetchSummary()
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void fetchSummary()
      }
    }

    window.addEventListener(DAILY_SUMMARY_REFRESH_EVENT, handleRefreshEvent)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      window.removeEventListener(DAILY_SUMMARY_REFRESH_EVENT, handleRefreshEvent)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [fetchSummary])

  const refresh = useCallback(async () => {
    await fetchSummary()
  }, [fetchSummary])

  const optimisticDecrementDue = useCallback(() => {
    setState((prev) => {
      if (!prev.userId || prev.userId !== currentUserId) return prev
      const nextDue = Math.max(0, prev.dueReviewsCount - 1)
      const nextDone = prev.reviewsDoneToday + 1
      const dueAtStart = nextDue + nextDone
      const nextDoneToday =
        prev.doneToday ||
        (prev.goal > 0 && prev.learnedToday >= prev.goal) ||
        (dueAtStart > 0 && nextDone >= Math.min(5, dueAtStart))

      return {
        ...prev,
        dueReviewsCount: nextDue,
        reviewsDoneToday: nextDone,
        doneToday: nextDoneToday,
      }
    })
  }, [currentUserId])

  const effectiveSummary = useMemo<DailySummary>(() => {
    const matchesCurrentUser = state.userId === currentUserId
    const dueReviewsCount = matchesCurrentUser ? state.dueReviewsCount : 0
    const reviewsDoneToday = matchesCurrentUser ? state.reviewsDoneToday : 0
    const learnedToday = matchesCurrentUser ? state.learnedToday : 0
    const goal = matchesCurrentUser ? state.goal : defaultGoal
    const streak = matchesCurrentUser ? state.streak : 0
    const doneToday = matchesCurrentUser ? state.doneToday : false
    const loading =
      authLoading || (matchesCurrentUser ? state.loading : Boolean(currentUserId))

    return {
      goal,
      learnedToday,
      dueReviewsCount,
      reviewsDoneToday,
      todaysPlanCount: Math.min(10, dueReviewsCount),
      streak,
      doneToday,
      loading,
      refresh,
      optimisticDecrementDue,
    }
  }, [
    state,
    currentUserId,
    defaultGoal,
    authLoading,
    refresh,
    optimisticDecrementDue,
  ])

  return (
    <DailySummaryContext.Provider value={effectiveSummary}>
      {children}
    </DailySummaryContext.Provider>
  )
}

export function useDailySummaryContext(): DailySummary {
  const ctx = useContext(DailySummaryContext)
  if (!ctx) {
    throw new Error('useDailySummary must be used inside DailySummaryProvider')
  }
  return ctx
}
