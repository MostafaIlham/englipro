import { supabase } from './supabase'
import { addDhakaDaysISO, getDhakaTodayISO } from './dhakaDate'

interface ProfileStreakRow {
  streak: number | null
  last_streak_date: string | null
}

/**
 * Single owner of `profiles.streak` writes.
 * Idempotent within the same Asia/Dhaka calendar day via `last_streak_date`.
 */
export async function recordStreakIfEligible(userId: string): Promise<number | null> {
  try {
    const today = getDhakaTodayISO()
    const yesterday = addDhakaDaysISO(today, -1)

    const { data, error } = await supabase
      .from('profiles')
      .select('streak, last_streak_date')
      .eq('id', userId)
      .maybeSingle()

    if (error || !data) return null

    const row = data as ProfileStreakRow
    const currentStreak = row.streak ?? 0

    if (row.last_streak_date === today) {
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
      console.error('Error updating streak:', updateErr)
      return null
    }

    return nextStreak
  } catch (err) {
    console.error('Error recording streak:', err)
    return null
  }
}
