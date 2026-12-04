import { useDailySummaryContext, type DailySummary } from '../context/DailySummaryContext'

export type { DailySummary }

export function useDailySummary(): DailySummary {
  return useDailySummaryContext()
}
