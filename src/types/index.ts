// ──────────────────────────────────────────────────────────────────
// EngliPro — TypeScript types that mirror the database schema.
// Add more fields here as we build each step.
// ──────────────────────────────────────────────────────────────────

export interface Profile {
  id:           string
  display_name: string | null
  avatar_url:   string | null
  daily_goal:   5 | 10 | 20
  difficulty:   'basic' | 'bcs' | 'advanced'
  streak:       number
  last_streak_date?: string | null
  daily_track?: string | null
  last_active:  string | null   // ISO date string
  created_at:   string
}

export interface Article {
  id:           string
  title:        string
  subtitle?:    string | null
  source:       string | null
  author:       string | null
  published_at: string          // ISO date string
  section:      string          // 'front_page' | 'editorial' | 'newspaper' | 'story' | 'journal' | 'passage' etc.
  level?:       'easy' | 'bcs' | 'advanced' | null
  body_md:      string
  bangla_body:  string | null
  cover_image:  string | null
  extra_images: { url: string; caption: string; placement: string }[] | null
  read_minutes?: number
  is_published: boolean
  created_by?:  string
  created_at:   string
}

export interface ArticleSentence {
  id:         string
  article_id: string
  position:   number
  english:    string
  bangla:     string
}

export interface DictionaryWord {
  id:             string
  word:           string
  word_root:      string | null
  phonetic:       string | null
  part_of_speech: string | null
  difficulty:     'basic' | 'bcs' | 'advanced'
  bangla_meaning: string
  synonyms:       string[] | null
  antonyms:       string[] | null
  example_en:     string | null
  example_bn:     string | null
  topic:          string | null
  created_at:     string
}

export interface UserWord {
  id:            string
  user_id:       string
  word_id:       string
  source:        string | null
  source_title?: string | null
  source_type?:  string | null
  context_sentence?: string | null
  is_saved:      boolean
  note:          string | null
  saved_at:      string | null
  assigned_date: string | null
  drip_set?:     number | null
  is_seen:       boolean
  leitner_box:   1 | 2 | 3 | 4 | 5
  next_review:   string        // ISO date string
  last_reviewed: string | null
  created_at:    string
  // Joined
  word?:         DictionaryWord
}

export interface WordOfTheDay {
  wotd_date:  string
  word_id:    string
  note:       string | null
  created_at: string
  word?:      DictionaryWord
}

export interface QuizSession {
  id:             string
  user_id:        string
  quiz_type:      'today' | 'all' | 'saved' | 'weak'
  question_type:  'meaning' | 'synonym' | 'fill_blank' | 'mixed'
  total_q:        number
  correct:        number
  score_pct:      number | null
  time_secs:      number | null
  started_at:     string
  completed_at:   string | null
}

export interface QuizAnswer {
  id:             string
  session_id:     string
  user_id:        string
  word_id:        string
  question_type:  'meaning' | 'synonym' | 'fill_blank'
  user_answer:    string | null
  correct_answer: string
  is_correct:     boolean
  time_secs:      number | null
  answered_at:    string
  // Joined
  word?:          DictionaryWord
}
