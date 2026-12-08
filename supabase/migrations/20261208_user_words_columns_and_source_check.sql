-- Ensure user_words has seen_at / last_reviewed_at columns and full source CHECK values
ALTER TABLE public.user_words
  ADD COLUMN IF NOT EXISTS seen_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_reviewed_at TIMESTAMPTZ;

DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  SELECT conname INTO v_constraint
  FROM pg_constraint
  WHERE conrelid = 'public.user_words'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) ILIKE '%source%';

  IF v_constraint IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.user_words DROP CONSTRAINT %I', v_constraint);
  END IF;
END $$;

ALTER TABLE public.user_words
  ADD CONSTRAINT user_words_source_check
  CHECK (source IN ('daily', 'saved', 'article', 'quiz', 'manual', 'general', 'ielts', 'barrons800', 'mixed'));
