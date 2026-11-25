import { createClient } from '@supabase/supabase-js'

// These two values are safe to be in the front-end code.
// The anon key is a PUBLIC key — Supabase Row Level Security
// controls what each user can actually see and do.
// SECRET keys (Gemini API, service_role key) NEVER go here.
const supabaseUrl  = import.meta.env.VITE_SUPABASE_URL  as string
const supabaseAnon = import.meta.env.VITE_SUPABASE_ANON_KEY as string

if (!supabaseUrl || !supabaseAnon) {
  // This shows during local dev if .env.local is missing.
  // Safe to show — these are not secret values.
  console.warn(
    '[EngliPro] Supabase env vars not set. ' +
    'Copy .env.local.example to .env.local and fill in your values.'
  )
}

export const supabase = createClient(supabaseUrl, supabaseAnon)
