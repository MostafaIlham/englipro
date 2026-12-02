import { supabase } from './supabase'
import { getDhakaTodayISO } from './dhakaDate'

/**
 * Single owner of `profiles.streak` writes.
 * Delegates to the atomic PostgreSQL `record_daily_streak` RPC using the Asia/Dhaka date.
 */
export async function recordStreakIfEligible(userId: string): Promise<number | null> {
  if (!userId) return null
  try {
    const today = getDhakaTodayISO()
    const { data, error } = await supabase.rpc('record_daily_streak', {
      p_local_date: today,
    })

    if (error) {
      console.error('Error recording daily streak via RPC:', error)
      return null
    }

    return typeof data === 'number' ? data : null
  } catch (err) {
    console.error('Error recording streak:', err)
    return null
  }
}
