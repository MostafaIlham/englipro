-- ==============================================================================
-- Context-aware reading glossary
-- One row per (article/chapter, word form, sentence) holding the meaning of that
-- word IN THAT SENTENCE. Generated once by admin prewarm (Gemini), read by everyone.
-- Run in Supabase Dashboard -> SQL Editor
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.content_glossary (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    content_key TEXT NOT NULL,          -- 'article:<uuid>' or 'chapter:<uuid>'
    word TEXT NOT NULL,                 -- tapped surface form, lowercase (e.g. 'clamps')
    lemma TEXT,                         -- dictionary headword (e.g. 'clamp')
    sentence_key TEXT NOT NULL,         -- normalized sentence prefix used for matching
    sentence TEXT NOT NULL,
    part_of_speech TEXT,
    bangla_meaning TEXT NOT NULL,
    english_definition TEXT,
    phrase TEXT,                        -- e.g. 'clamp down on'
    phrase_bangla TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    CONSTRAINT content_glossary_unique UNIQUE (content_key, word, sentence_key)
);

CREATE INDEX IF NOT EXISTS idx_content_glossary_lookup
    ON public.content_glossary (content_key, word);

ALTER TABLE public.content_glossary ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Glossary is readable by everyone" ON public.content_glossary;
CREATE POLICY "Glossary is readable by everyone"
    ON public.content_glossary FOR SELECT
    TO public
    USING (true);

DROP POLICY IF EXISTS "Admins can insert glossary" ON public.content_glossary;
CREATE POLICY "Admins can insert glossary"
    ON public.content_glossary FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can update glossary" ON public.content_glossary;
CREATE POLICY "Admins can update glossary"
    ON public.content_glossary FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can delete glossary" ON public.content_glossary;
CREATE POLICY "Admins can delete glossary"
    ON public.content_glossary FOR DELETE
    TO authenticated
    USING (public.is_admin());

GRANT SELECT ON public.content_glossary TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.content_glossary TO authenticated;
