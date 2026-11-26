-- Migration 005: Add `level` column to articles table for Easy / BCS / Advanced badge
-- Run this in Supabase SQL Editor

ALTER TABLE public.articles
  ADD COLUMN IF NOT EXISTS level TEXT
  CHECK (level IN ('easy', 'bcs', 'advanced'))
  DEFAULT NULL;

-- Back-fill existing articles with sensible defaults
UPDATE public.articles SET level = 'bcs'  WHERE section IN ('newspaper', 'editorial', 'front_page');
UPDATE public.articles SET level = 'easy' WHERE section = 'story';
UPDATE public.articles SET level = 'advanced' WHERE section = 'journal';
UPDATE public.articles SET level = 'bcs'  WHERE section = 'passage';

COMMENT ON COLUMN public.articles.level IS 'Difficulty level badge: easy | bcs | advanced';
