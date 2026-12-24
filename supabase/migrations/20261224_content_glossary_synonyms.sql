-- Adds context synonyms, antonyms, and general Bangla meaning to content_glossary
-- Run in Supabase Dashboard -> SQL Editor

ALTER TABLE public.content_glossary
  ADD COLUMN IF NOT EXISTS general_bangla TEXT,
  ADD COLUMN IF NOT EXISTS synonyms TEXT[],
  ADD COLUMN IF NOT EXISTS antonyms TEXT[];
