import { useState, useEffect, useCallback, useRef, useId } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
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

export interface DailySummary {
  goal: number
  learnedToday: number
  dueReviewsCount: number
  streak: number
  doneToday: boolean
  loading: boolean
  refresh: () => Promise<void>
}

export function useDailySummary(): DailySummary {
  const { user, profile, loading: authLoading } = useAuth()
  const instanceId = useId()
  const requestIdRef = useRef(0)
  const mountedRef = useRef(true)

  const defaultGoal = profile?.daily_goal || 10
  const fallbackStreak = profile?.streak ?? 0
  const fallbackTrack = getVocabTrack(profile?.daily_track).id

  const [state, setState] = useState<{
    goal: number
    learnedToday: number
    dueReviewsCount: number
    streak: number
    doneToday: boolean
    loading: boolean
  }>({
    goal: defaultGoal,
    learnedToday: 0,
    dueReviewsCount: 0,
    streak: fallbackStreak,
    doneToday: false,
    loading: true,
  })

  const fetchSummary = useCallback(async () => {
    if (authLoading) return

    const reqId = ++requestIdRef.current

    if (!user) {
      if (!mountedRef.current || reqId !== requestIdRef.current) return
      setState({
        goal: defaultGoal,
        learnedToday: 0,
        dueReviewsCount: 0,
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
          .eq('user_id', user.id)
          .not('drip_set', 'is', null),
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
        supabase
          .from('profiles')
          .select('streak, daily_goal, daily_track')
          .eq('id', user.id)
          .maybeSingle(),
      ])

      if (!mountedRef.current || reqId !== requestIdRef.current) return

      const profRow = profileRes.data as ProfileSummaryRow | null
      const baseGoal = profRow?.daily_goal || defaultGoal
      const streak = profRow?.streak ?? fallbackStreak
      const activeTrack = getVocabTrack(profRow?.daily_track || fallbackTrack).id

      const allDripRows = (dripRes.data as DripProgressRow[] | null) || []
      const dripRows = allDripRows.filter(r => matchesVocabTrackSource(r.source, activeTrack))
      let learnedToday = 0
      let goal = baseGoal

      if (dripRows.length > 0) {
        const maxSet = Math.max(...dripRows.map(r => r.drip_set ?? 1))
        const inSet = dripRows.filter(r => r.drip_set === maxSet)
        learnedToday = inSet.filter(r => r.is_seen).length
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
        goal,
        learnedToday,
        dueReviewsCount,
        streak,
        doneToday,
        loading: false,
      })
    } catch (err) {
      console.error('Error loading daily summary:', err)
      if (!mountedRef.current || reqId !== requestIdRef.current) return
      setState(prev => ({ ...prev, loading: false }))
    }
  }, [authLoading, user, defaultGoal, fallbackStreak, fallbackTrack])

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
    const handleRefreshEvent = (event: Event) => {
      const customEvent = event as CustomEvent<{ originId?: string }>
      if (customEvent.detail?.originId === instanceId) return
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
  }, [fetchSummary, instanceId])

  const refresh = useCallback(async () => {
    await fetchSummary()
    window.dispatchEvent(
      new CustomEvent<{ originId: string }>(DAILY_SUMMARY_REFRESH_EVENT, {
        detail: { originId: instanceId },
      })
    )
  }, [fetchSummary, instanceId])

  return {
    ...state,
    refresh,
  }
}
