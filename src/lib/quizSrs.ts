import { supabase } from './supabase'
import { addDhakaDaysISO, dhakaDayStartISO, getDhakaTodayISO } from './dhakaDate'
import { scheduleReview } from './fsrsScheduler'

export const QUIZ_MAX_BOX = 3

export interface ApplyQuizResultParams {
  userId: string
  wordId: string
  correct: boolean
  today?: string
}

export interface ApplyQuizResultOutcome {
  updated: boolean
  reviewedDueWord: boolean
  missedAddedToTomorrow: boolean
}

interface ExistingQuizUserWordRow {
  is_seen: boolean | null
  leitner_box: number | null
  next_review: string | null
  last_reviewed_at: string | null
}

/**
 * Connects a first-attempt quiz answer to `user_words` SRS without inflating `learnedToday`.
 * Wrong answers schedule tomorrow (`box 1`, `source: 'quiz'` on insert);
 * correct answers promote ONLY already-due unseen-today-review words capped at `QUIZ_MAX_BOX`.
 */
export async function applyQuizResult({
  userId,
  wordId,
  correct,
  today: providedToday,
}: ApplyQuizResultParams): Promise<ApplyQuizResultOutcome> {
  const today = providedToday ?? getDhakaTodayISO()
  const nowIso = new Date().toISOString()

  try {
    const { data, error } = await supabase
      .from('user_words')
      .select('is_seen, leitner_box, next_review, last_reviewed_at')
      .eq('user_id', userId)
      .eq('word_id', wordId)
      .maybeSingle()

    if (error) {
      console.error('applyQuizResult fetch error:', error)
      return { updated: false, reviewedDueWord: false, missedAddedToTomorrow: false }
    }

    const existingRow = (data as ExistingQuizUserWordRow | null) ?? null
    const wasDueToday =
      existingRow !== null &&
      existingRow.is_seen === true &&
      existingRow.next_review !== null &&
      existingRow.next_review <= today

    if (!correct) {
      const scheduled = await scheduleReview({
        wordId,
        gotIt: false,
        currentBox: existingRow?.leitner_box ?? 1,
        mode: 'flashcard',
      })
      const tomorrow = scheduled.next_review || addDhakaDaysISO(today, 1)

      if (existingRow) {
        const updatePayload: {
          leitner_box: number
          next_review: string
          is_seen: boolean
          last_reviewed?: string
          last_reviewed_at?: string
        } = {
          leitner_box: scheduled.leitner_box,
          next_review: tomorrow,
          is_seen: true,
        }

        if (wasDueToday) {
          updatePayload.last_reviewed = today
          updatePayload.last_reviewed_at = nowIso
        }

        const { error: updateErr } = await supabase
          .from('user_words')
          .update(updatePayload)
          .eq('user_id', userId)
          .eq('word_id', wordId)

        if (updateErr) {
          console.error('applyQuizResult wrong update error:', updateErr)
          return { updated: false, reviewedDueWord: false, missedAddedToTomorrow: false }
        }

        return {
          updated: true,
          reviewedDueWord: wasDueToday,
          missedAddedToTomorrow: true,
        }
      }

      const { error: insertErr } = await supabase.from('user_words').insert({
        user_id: userId,
        word_id: wordId,
        is_seen: true,
        seen_at: nowIso,
        leitner_box: scheduled.leitner_box,
        next_review: tomorrow,
        source: 'quiz',
      })

      if (insertErr) {
        console.error('applyQuizResult wrong insert error:', insertErr)
        return { updated: false, reviewedDueWord: false, missedAddedToTomorrow: false }
      }

      return {
        updated: true,
        reviewedDueWord: false,
        missedAddedToTomorrow: true,
      }
    }

    // Correct answer: promote ONLY if already due today and not yet reviewed today
    const todayStartIso = dhakaDayStartISO(today)
    const notReviewedToday =
      !existingRow?.last_reviewed_at || existingRow.last_reviewed_at < todayStartIso

    if (!existingRow || !wasDueToday || !notReviewedToday) {
      return { updated: false, reviewedDueWord: false, missedAddedToTomorrow: false }
    }

    const scheduled = await scheduleReview({
      wordId,
      gotIt: true,
      currentBox: existingRow.leitner_box,
      mode: 'flashcard',
    })
    const cappedBox = Math.min(QUIZ_MAX_BOX, scheduled.leitner_box)

    const { error: promoteErr } = await supabase
      .from('user_words')
      .update({
        leitner_box: cappedBox,
        next_review: scheduled.next_review,
        last_reviewed: today,
        last_reviewed_at: nowIso,
      })
      .eq('user_id', userId)
      .eq('word_id', wordId)

    if (promoteErr) {
      console.error('applyQuizResult promote error:', promoteErr)
      return { updated: false, reviewedDueWord: false, missedAddedToTomorrow: false }
    }

    return {
      updated: true,
      reviewedDueWord: true,
      missedAddedToTomorrow: false,
    }
  } catch (err) {
    console.error('applyQuizResult unexpected error:', err)
    return { updated: false, reviewedDueWord: false, missedAddedToTomorrow: false }
  }
}
