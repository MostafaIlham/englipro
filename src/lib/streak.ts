import { supabase } from './supabase'
import { addDhakaDaysISO, getDhakaTodayISO } from './dhakaDate'

interface ProfileStreakRow {
  streak: number | null
  last_streak_date: string | null
}

async function fallbackUpdateStreak(userId: string, today: string): Promise<number | null> {
  const yesterday = addDhakaDaysISO(today, -1)
  const { data, error } = await supabase
    .from('profiles')
    .select('streak, last_streak_date')
    .eq('id', userId)
    .maybeSingle()

  if (error || !data) {
    console.error('Fallback streak read error:', error)
    return null
  }

  const row = data as ProfileStreakRow
  const currentStreak = row.streak ?? 0
  if (row.last_streak_date === today && currentStreak > 0) {
    return currentStreak
  }

  const nextStreak = row.last_streak_date === yesterday ? currentStreak + 1 : 1
  const { error: updateErr } = await supabase
    .from('profiles')
    .update({
      streak: nextStreak,
      last_streak_date: today,
    })
    .eq('id', userId)

  if (updateErr) {
    console.error('Fallback streak update error:', updateErr)
    return null
  }

  return nextStreak
}

/**
 * Single owner of `profiles.streak` writes.
 * Calls the atomic `record_daily_streak` RPC first, falling back to a direct guarded update on `profiles`.
 */
export async function recordStreakIfEligible(userId: string): Promise<number | null> {
  if (!userId) return null
  const today = getDhakaTodayISO()

  try {
    const { data, error } = await supabase.rpc('record_daily_streak', {
      p_local_date: today,
    })

    if (error) {
      console.error('record_daily_streak error:', error)
      return await fallbackUpdateStreak(userId, today)
    }

    if (typeof data === 'number' && data > 0) {
      return data
    }

    return await fallbackUpdateStreak(userId, today)
  } catch (err) {
    console.error('record_daily_streak error:', err)
    return await fallbackUpdateStreak(userId, today)
  }
}
