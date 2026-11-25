-- ==============================================================================
-- EngliPro Database Schema & Row Level Security (RLS)
-- Migration 001: Initial Schema
-- ==============================================================================

-- Enable UUID extension if not already enabled
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ------------------------------------------------------------------------------
-- 1. Table: admin_users (Security Fix: Separate table for admin authorization)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_users (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    added_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS on admin_users
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

-- Helper security definer function to check if current user is admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1 FROM public.admin_users
        WHERE user_id = auth.uid()
    );
$$;

-- Policy for admin_users: users can only check if they themselves are admin
CREATE POLICY "Admins can view admin_users list"
    ON public.admin_users FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id OR public.is_admin());

-- Notice: NO INSERT/UPDATE/DELETE policy is granted to normal authenticated users.
-- Adding or removing an admin can ONLY be done via Supabase Dashboard SQL Editor.

-- ------------------------------------------------------------------------------
-- 2. Table: profiles (User personal settings & progress)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name TEXT,
    avatar_url TEXT,
    daily_goal INT DEFAULT 10 CHECK (daily_goal IN (5, 10, 20)),
    difficulty TEXT DEFAULT 'bcs' CHECK (difficulty IN ('basic', 'bcs', 'advanced')),
    streak INT DEFAULT 0,
    last_active DATE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Enable RLS on profiles
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Profiles RLS Policies
CREATE POLICY "Users can view their own profile"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (auth.uid() = id);

CREATE POLICY "Users can update their own profile"
    ON public.profiles FOR UPDATE
    TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (auth.uid() = id);

-- Trigger to create profile automatically on auth.users sign-up
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
    INSERT INTO public.profiles (id, display_name, avatar_url)
    VALUES (
        NEW.id,
        COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', SPLIT_PART(NEW.email, '@', 1)),
        NEW.raw_user_meta_data->>'avatar_url'
    );
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ------------------------------------------------------------------------------
-- 3. Table: articles (Newspaper articles uploaded by admin)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.articles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    subtitle TEXT,
    source TEXT,
    author TEXT,
    published_at DATE NOT NULL DEFAULT CURRENT_DATE,
    section TEXT DEFAULT 'editorial',
    body_md TEXT NOT NULL,
    bangla_body TEXT,
    cover_image TEXT,
    extra_images JSONB,
    read_minutes INT DEFAULT 4,
    is_published BOOLEAN DEFAULT false,
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.articles ENABLE ROW LEVEL SECURITY;

-- Articles RLS Policies: Everyone (even anonymous) can read published articles
CREATE POLICY "Published articles are readable by everyone"
    ON public.articles FOR SELECT
    USING (is_published = true OR public.is_admin());

CREATE POLICY "Admins can insert articles"
    ON public.articles FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update articles"
    ON public.articles FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete articles"
    ON public.articles FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 4. Table: article_sentences (Sentence-by-sentence reading mode)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.article_sentences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    article_id UUID NOT NULL REFERENCES public.articles(id) ON DELETE CASCADE,
    position INT NOT NULL,
    english TEXT NOT NULL,
    bangla TEXT NOT NULL
);

ALTER TABLE public.article_sentences ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Sentences readable if article is published"
    ON public.article_sentences FOR SELECT
    USING (
        EXISTS (
            SELECT 1 FROM public.articles
            WHERE id = article_sentences.article_id AND (is_published = true OR public.is_admin())
        )
    );

CREATE POLICY "Admins can manage sentences"
    ON public.article_sentences FOR ALL
    TO authenticated
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 5. Table: dictionary (Word bank with word_root for smart matching)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dictionary (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    word TEXT NOT NULL UNIQUE,
    word_root TEXT, -- Base lemma (e.g. 'mitigate' for 'mitigated')
    phonetic TEXT,
    part_of_speech TEXT,
    difficulty TEXT DEFAULT 'bcs' CHECK (difficulty IN ('basic', 'bcs', 'advanced')),
    bangla_meaning TEXT NOT NULL,
    synonyms TEXT[],
    antonyms TEXT[],
    example_en TEXT,
    example_bn TEXT,
    topic TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Fast lookup indexes
CREATE INDEX IF NOT EXISTS idx_dictionary_word ON public.dictionary (LOWER(word));
CREATE INDEX IF NOT EXISTS idx_dictionary_root ON public.dictionary (LOWER(word_root));

ALTER TABLE public.dictionary ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Dictionary is readable by everyone"
    ON public.dictionary FOR SELECT
    TO public
    USING (true);

CREATE POLICY "Admins can insert dictionary words"
    ON public.dictionary FOR INSERT
    TO authenticated
    WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update dictionary words"
    ON public.dictionary FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete dictionary words"
    ON public.dictionary FOR DELETE
    TO authenticated
    USING (public.is_admin());

-- ------------------------------------------------------------------------------
-- 6. Table: user_words (Unified saved words + daily assignments + Leitner boxes)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_words (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    word_id UUID NOT NULL REFERENCES public.dictionary(id) ON DELETE CASCADE,
    source TEXT DEFAULT 'daily' CHECK (source IN ('daily', 'saved', 'article')),
    is_saved BOOLEAN DEFAULT false,
    note TEXT,
    saved_at TIMESTAMPTZ,
    assigned_date DATE DEFAULT CURRENT_DATE,
    is_seen BOOLEAN DEFAULT false,
    leitner_box INT DEFAULT 1 CHECK (leitner_box BETWEEN 1 AND 5),
    next_review DATE DEFAULT CURRENT_DATE,
    last_reviewed DATE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(user_id, word_id)
);

CREATE INDEX IF NOT EXISTS idx_user_words_user_date ON public.user_words (user_id, assigned_date);
CREATE INDEX IF NOT EXISTS idx_user_words_review ON public.user_words (user_id, next_review);

ALTER TABLE public.user_words ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own words"
    ON public.user_words FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own words"
    ON public.user_words FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own words"
    ON public.user_words FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own saved words"
    ON public.user_words FOR DELETE
    TO authenticated
    USING (auth.uid() = user_id);

-- ------------------------------------------------------------------------------
-- 7. Table: quiz_sessions (One row per quiz attempt)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quiz_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    quiz_type TEXT NOT NULL CHECK (quiz_type IN ('today', 'all', 'saved', 'weak')),
    question_type TEXT DEFAULT 'mixed',
    total_q INT NOT NULL,
    correct INT DEFAULT 0,
    score_pct FLOAT,
    time_secs INT,
    started_at TIMESTAMPTZ DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

ALTER TABLE public.quiz_sessions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own quiz sessions"
    ON public.quiz_sessions FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own quiz sessions"
    ON public.quiz_sessions FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own quiz sessions"
    ON public.quiz_sessions FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own quiz sessions"
    ON public.quiz_sessions FOR DELETE
    TO authenticated
    USING (auth.uid() = user_id);

-- ------------------------------------------------------------------------------
-- 8. Table: quiz_answers (Stores every answer for spaced repetition & weak detection)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.quiz_answers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES public.quiz_sessions(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    word_id UUID REFERENCES public.dictionary(id) ON DELETE SET NULL,
    question_type TEXT NOT NULL,
    user_answer TEXT,
    correct_answer TEXT NOT NULL,
    is_correct BOOLEAN NOT NULL,
    time_secs INT,
    answered_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.quiz_answers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own quiz answers"
    ON public.quiz_answers FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own quiz answers"
    ON public.quiz_answers FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

-- ------------------------------------------------------------------------------
-- 9. Table: streak_log (Daily goal completion logs)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.streak_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    log_date DATE NOT NULL DEFAULT CURRENT_DATE,
    goal_met BOOLEAN DEFAULT false,
    UNIQUE(user_id, log_date)
);

ALTER TABLE public.streak_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own streak logs"
    ON public.streak_log FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert their own streak logs"
    ON public.streak_log FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their own streak logs"
    ON public.streak_log FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- ------------------------------------------------------------------------------
-- 10. Tables for Phase 2 readiness (Grammar questions & AI cache)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.grammar_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    topic TEXT NOT NULL,         -- 'tenses', 'prepositions', etc.
    subtopic TEXT,              -- 'future_perfect', etc.
    question_en TEXT NOT NULL,
    options JSONB NOT NULL,     -- ["Option A", "Option B", ...]
    correct_answer TEXT NOT NULL,
    explanation_en TEXT,
    explanation_bn TEXT,
    difficulty TEXT DEFAULT 'bcs',
    year_tag TEXT,              -- e.g. 'BCS 44th'
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.grammar_questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Grammar questions readable by authenticated users"
    ON public.grammar_questions FOR SELECT
    TO authenticated
    USING (true);

CREATE POLICY "Admins manage grammar questions"
    ON public.grammar_questions FOR ALL
    TO authenticated
    USING (public.is_admin());

CREATE TABLE IF NOT EXISTS public.grammar_answers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    question_id UUID REFERENCES public.grammar_questions(id) ON DELETE CASCADE,
    topic TEXT NOT NULL,
    subtopic TEXT,
    is_correct BOOLEAN NOT NULL,
    answered_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.grammar_answers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can manage their grammar answers"
    ON public.grammar_answers FOR ALL
    TO authenticated
    USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.ai_notes_cache (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    topic TEXT NOT NULL,
    note_md TEXT NOT NULL,
    generated_at TIMESTAMPTZ DEFAULT NOW(),
    expires_at TIMESTAMPTZ
);

ALTER TABLE public.ai_notes_cache ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage their own AI notes cache"
    ON public.ai_notes_cache FOR ALL
    TO authenticated
    USING (auth.uid() = user_id);
