-- ==============================================================================
-- Migration 007: Personal Drip tracking (drip_set) + Shared Word of the Day
-- Run this in Supabase SQL Editor
-- ==============================================================================

-- 1. Add drip_set column to user_words to track Day 1, Day 2, ... personal sets
ALTER TABLE public.user_words
  ADD COLUMN IF NOT EXISTS drip_set INT DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_user_words_drip
  ON public.user_words (user_id, drip_set);

-- 2. Shared "Word of the Day" table (chosen by admin per date)
CREATE TABLE IF NOT EXISTS public.word_of_the_day (
    wotd_date  DATE PRIMARY KEY DEFAULT CURRENT_DATE,
    word_id    UUID NOT NULL REFERENCES public.dictionary(id) ON DELETE CASCADE,
    note       TEXT,
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.word_of_the_day ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Word of the day is readable by everyone"
    ON public.word_of_the_day FOR SELECT
    TO public
    USING (true);

CREATE POLICY "Admins can manage word of the day"
    ON public.word_of_the_day FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

GRANT SELECT ON public.word_of_the_day TO anon, authenticated;
GRANT ALL ON public.word_of_the_day TO authenticated;

-- Seed a default Word of the Day for today if dictionary has 'eloquent'
INSERT INTO public.word_of_the_day (wotd_date, word_id, note)
SELECT CURRENT_DATE, id, 'আজকের বিশেষ নির্বাচিত শব্দ — বিসিএস ও রিটেন পরীক্ষার জন্য অত্যন্ত গুরুত্বপূর্ণ।'
FROM public.dictionary
WHERE LOWER(word) = 'eloquent'
LIMIT 1
ON CONFLICT (wotd_date) DO NOTHING;
