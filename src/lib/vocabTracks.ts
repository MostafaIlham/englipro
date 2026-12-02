export interface VocabTrackConfig {
  id: string
  labelBn: string
  /**
   * Matches `dictionary.topic` in Supabase.
   * - `'general'` draws non-exam general words (`topic` is null or not another track's dedicated `topicFilter`).
   * - `null` draws across all topics (`mixed`).
   * - Any other string (e.g. `'ielts'`, `'barrons800'`, or future `'gre'`, `'bcs'`) filters by `.eq('topic', topicFilter)`.
   */
  topicFilter: string | null
}

export const VOCAB_TRACKS: readonly VocabTrackConfig[] = [
  { id: 'general',    labelBn: 'সাধারণ (General)', topicFilter: 'general' },
  { id: 'ielts',      labelBn: 'IELTS',            topicFilter: 'ielts' },
  { id: 'barrons800', labelBn: "Barron's 800",     topicFilter: 'barrons800' },
  { id: 'mixed',      labelBn: 'মিশ্র (Mixed)',    topicFilter: null },
] as const

export function getVocabTrack(trackId?: string | null): VocabTrackConfig {
  return VOCAB_TRACKS.find(t => t.id === trackId) || VOCAB_TRACKS[0]
}

export function getDedicatedTrackTopics(): string[] {
  return VOCAB_TRACKS.map(t => t.topicFilter).filter(
    (topic): topic is string => Boolean(topic) && topic !== 'general'
  )
}

export function matchesVocabTrackSource(source: string | null | undefined, trackId: string): boolean {
  if (trackId === 'general') {
    return !source || source === 'general' || source === 'daily'
  }
  return source === trackId
}
