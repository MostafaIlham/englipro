-- ============================================================================
-- EngliPro Step 1/4: 100% Idempotent Revision & Multi-Source Word Origins SQL
-- ============================================================================

-- 1. Dhaka Date Helper
CREATE OR REPLACE FUNCTION public.dhaka_today()
RETURNS date
LANGUAGE sql
STABLE
AS $$
  SELECT (now() AT TIME ZONE 'Asia/Dhaka')::date;
$$;

-- 2. Persist Full FSRS-6 Card State on user_words
ALTER TABLE public.user_words
  ADD COLUMN IF NOT EXISTS fsrs_card jsonb;

-- 3. Multi-Source Word Origins Table + RLS
CREATE TABLE IF NOT EXISTS public.user_word_origins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  word_id uuid NOT NULL REFERENCES public.dictionary(id) ON DELETE CASCADE,
  origin_type text NOT NULL CHECK (origin_type IN ('book', 'newspaper', 'journal', 'passage', 'wotd')),
  origin_id text NOT NULL,
  origin_title text NOT NULL,
  publication text,
  context_sentence text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_word_origins ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own word origins" ON public.user_word_origins;
CREATE POLICY "Users can read own word origins"
  ON public.user_word_origins FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

REVOKE INSERT, UPDATE, DELETE ON public.user_word_origins FROM anon, authenticated;

ALTER TABLE public.user_word_origins
  DROP CONSTRAINT IF EXISTS user_word_origins_user_id_word_id_origin_id_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'user_word_origins_user_word_type_origin_key'
  ) THEN
    ALTER TABLE public.user_word_origins
      ADD CONSTRAINT user_word_origins_user_word_type_origin_key
      UNIQUE (user_id, word_id, origin_type, origin_id);
  END IF;
END $$;

-- 4. Immutable Review Log (Idempotent event_id prevents double-tap bugs)
CREATE TABLE IF NOT EXISTS public.review_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  word_id uuid NOT NULL REFERENCES public.dictionary(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  session_id uuid,
  rating text NOT NULL CHECK (rating IN ('again', 'hard', 'good', 'easy')),
  prev_box smallint,
  next_box smallint,
  prev_next_review date,
  next_review date,
  latency_ms integer,
  reviewed_dhaka_date date NOT NULL DEFAULT public.dhaka_today(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, event_id)
);

ALTER TABLE public.review_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own review_log" ON public.review_log;
CREATE POLICY "Users can read own review_log"
  ON public.review_log FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

REVOKE INSERT, UPDATE, DELETE ON public.review_log FROM anon, authenticated;

-- 5. Targeted Performance Indexes
CREATE INDEX IF NOT EXISTS idx_user_words_due_seen_v2
  ON public.user_words (user_id, next_review, leitner_box, word_id)
  WHERE is_seen = true;

CREATE INDEX IF NOT EXISTS idx_uwo_user_type_origin_word
  ON public.user_word_origins (user_id, origin_type, origin_id, word_id);

CREATE INDEX IF NOT EXISTS idx_uwo_word_id
  ON public.user_word_origins (word_id);

CREATE INDEX IF NOT EXISTS idx_uwo_user_pub
  ON public.user_word_origins (user_id, origin_type, publication, origin_id);

CREATE INDEX IF NOT EXISTS idx_review_log_user_date
  ON public.review_log (user_id, reviewed_dhaka_date);

-- 6. RPC #1: save_word_from_reading (Flood Control 15/day Tomorrow + Placeholder Fix + Guardian Guardrail)
CREATE OR REPLACE FUNCTION public.save_word_from_reading(
  p_word_id uuid,
  p_origin_type text,
  p_origin_id text,
  p_origin_title text,
  p_publication text DEFAULT NULL,
  p_context_sentence text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := public.dhaka_today();
  v_tomorrow date := v_today + 1;
  v_norm_origin_id text := btrim(coalesce(p_origin_id, ''));
  v_norm_pub text := NULLIF(btrim(coalesce(p_publication, '')), '');
  v_safe_ctx text := NULLIF(btrim(coalesce(p_context_sentence, '')), '');
  v_existing record;
  v_saved_today integer;
  v_due_date date;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_origin_type NOT IN ('book', 'newspaper', 'journal', 'passage', 'wotd') THEN
    RAISE EXCEPTION 'Invalid origin_type: %', p_origin_type;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('save_word_' || v_uid::text));

  IF v_norm_pub IS NOT NULL AND lower(v_norm_pub) LIKE '%guardian%' THEN
    v_safe_ctx := NULL;
  END IF;

  SELECT is_seen, drip_set, last_reviewed_at
    INTO v_existing
  FROM public.user_words
  WHERE user_id = v_uid AND word_id = p_word_id
  FOR UPDATE;

  IF NOT FOUND THEN
    SELECT count(*) INTO v_saved_today
    FROM public.user_words
    WHERE user_id = v_uid
      AND source = 'article'
      AND drip_set IS NULL
      AND (saved_at AT TIME ZONE 'Asia/Dhaka')::date = v_today;

    v_due_date := v_tomorrow + (v_saved_today / 15);

    INSERT INTO public.user_words (
      user_id, word_id, source, is_saved, is_seen, seen_at,
      drip_set, leitner_box, next_review, note, saved_at
    ) VALUES (
      v_uid, p_word_id, 'article', true, true, now(),
      NULL, 1, v_due_date, NULLIF(btrim(coalesce(p_note, '')), ''), now()
    );
  ELSE
    IF v_existing.is_seen = false AND v_existing.drip_set IS NULL AND v_existing.last_reviewed_at IS NULL THEN
      SELECT count(*) INTO v_saved_today
      FROM public.user_words
      WHERE user_id = v_uid
        AND source = 'article'
        AND drip_set IS NULL
        AND (saved_at AT TIME ZONE 'Asia/Dhaka')::date = v_today;

      v_due_date := v_tomorrow + (v_saved_today / 15);

      UPDATE public.user_words
      SET is_saved = true,
          is_seen = true,
          seen_at = COALESCE(seen_at, now()),
          leitner_box = 1,
          next_review = v_due_date,
          note = COALESCE(NULLIF(btrim(coalesce(p_note, '')), ''), note),
          saved_at = now()
      WHERE user_id = v_uid AND word_id = p_word_id;
    ELSE
      UPDATE public.user_words
      SET is_saved = true,
          note = COALESCE(NULLIF(btrim(coalesce(p_note, '')), ''), note)
      WHERE user_id = v_uid AND word_id = p_word_id;
    END IF;
  END IF;

  INSERT INTO public.user_word_origins (
    user_id, word_id, origin_type, origin_id, origin_title, publication, context_sentence
  ) VALUES (
    v_uid, p_word_id, p_origin_type, v_norm_origin_id, btrim(coalesce(p_origin_title, 'Unknown')), v_norm_pub, v_safe_ctx
  )
  ON CONFLICT (user_id, word_id, origin_type, origin_id)
  DO UPDATE SET
    origin_title = EXCLUDED.origin_title,
    publication = COALESCE(EXCLUDED.publication, public.user_word_origins.publication),
    context_sentence = COALESCE(EXCLUDED.context_sentence, public.user_word_origins.context_sentence);
END;
$$;

REVOKE ALL ON FUNCTION public.save_word_from_reading(uuid, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_word_from_reading(uuid, text, text, text, text, text, text) TO authenticated;

-- 7. RPC #2: unsave_word_from_reading (Multi-Source Safe)
CREATE OR REPLACE FUNCTION public.unsave_word_from_reading(
  p_word_id uuid,
  p_origin_type text DEFAULT NULL,
  p_origin_id text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_remaining integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_origin_type IS NOT NULL AND p_origin_id IS NOT NULL THEN
    DELETE FROM public.user_word_origins
    WHERE user_id = v_uid
      AND word_id = p_word_id
      AND origin_type = p_origin_type
      AND origin_id = btrim(p_origin_id);
  ELSE
    DELETE FROM public.user_word_origins
    WHERE user_id = v_uid AND word_id = p_word_id;
  END IF;

  SELECT count(*) INTO v_remaining
  FROM public.user_word_origins
  WHERE user_id = v_uid AND word_id = p_word_id;

  IF v_remaining = 0 THEN
    UPDATE public.user_words
    SET is_saved = false,
        is_seen = CASE
          WHEN source = 'article' AND drip_set IS NULL AND last_reviewed_at IS NULL THEN false
          ELSE is_seen
        END,
        next_review = CASE
          WHEN source = 'article' AND drip_set IS NULL AND last_reviewed_at IS NULL THEN NULL
          ELSE next_review
        END
    WHERE user_id = v_uid AND word_id = p_word_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.unsave_word_from_reading(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unsave_word_from_reading(uuid, text, text) TO authenticated;

-- 8. RPC #3: grade_word (Atomic Idempotent 4-Rating FSRS-6 Save)
CREATE OR REPLACE FUNCTION public.grade_word(
  p_word_id uuid,
  p_rating text,
  p_event_id uuid,
  p_fsrs_card jsonb,
  p_leitner_box smallint,
  p_next_review date,
  p_session_id uuid DEFAULT NULL,
  p_latency_ms integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row record;
  v_inserted uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_rating NOT IN ('again', 'hard', 'good', 'easy') THEN
    RAISE EXCEPTION 'Invalid rating: %', p_rating;
  END IF;

  SELECT leitner_box, next_review INTO v_row
  FROM public.user_words
  WHERE user_id = v_uid AND word_id = p_word_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Word not found for user';
  END IF;

  INSERT INTO public.review_log (
    user_id, word_id, event_id, session_id, rating,
    prev_box, next_box, prev_next_review, next_review, latency_ms, reviewed_dhaka_date
  ) VALUES (
    v_uid, p_word_id, p_event_id, p_session_id, p_rating,
    v_row.leitner_box, p_leitner_box, v_row.next_review, p_next_review, p_latency_ms, public.dhaka_today()
  )
  ON CONFLICT (user_id, event_id) DO NOTHING
  RETURNING id INTO v_inserted;

  IF v_inserted IS NULL THEN
    RETURN jsonb_build_object('applied', false, 'duplicate', true);
  END IF;

  UPDATE public.user_words
  SET fsrs_card = p_fsrs_card,
      leitner_box = GREATEST(1, LEAST(5, p_leitner_box)),
      next_review = p_next_review,
      last_reviewed = public.dhaka_today(),
      last_reviewed_at = now()
  WHERE user_id = v_uid AND word_id = p_word_id;

  RETURN jsonb_build_object('applied', true, 'duplicate', false);
END;
$$;

REVOKE ALL ON FUNCTION public.grade_word(uuid, text, uuid, jsonb, smallint, date, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.grade_word(uuid, text, uuid, jsonb, smallint, date, uuid, integer) TO authenticated;

-- 9. RPC #4: get_due_words_for_revision (EXISTS Semi-Join — Zero Duplicate Slots)
CREATE OR REPLACE FUNCTION public.get_due_words_for_revision(
  p_scope_type text DEFAULT 'all',
  p_origin_id text DEFAULT NULL,
  p_publication text DEFAULT NULL,
  p_limit integer DEFAULT 10
)
RETURNS TABLE (
  word_id uuid,
  leitner_box smallint,
  next_review date,
  fsrs_card jsonb,
  note text,
  word text,
  phonetic text,
  part_of_speech text,
  bangla_meaning text,
  synonyms text[],
  example_en text,
  origin_type text,
  origin_title text,
  publication text,
  context_sentence text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    uw.word_id,
    uw.leitner_box::smallint,
    uw.next_review,
    uw.fsrs_card,
    uw.note,
    d.word,
    d.phonetic,
    d.part_of_speech,
    d.bangla_meaning,
    d.synonyms,
    d.example_en,
    latest_o.origin_type,
    latest_o.origin_title,
    latest_o.publication,
    latest_o.context_sentence
  FROM public.user_words uw
  JOIN public.dictionary d ON d.id = uw.word_id
  LEFT JOIN LATERAL (
    SELECT o.origin_type, o.origin_title, o.publication, o.context_sentence
    FROM public.user_word_origins o
    WHERE o.user_id = uw.user_id AND o.word_id = uw.word_id
    ORDER BY o.created_at DESC
    LIMIT 1
  ) latest_o ON true
  WHERE uw.user_id = auth.uid()
    AND uw.is_seen = true
    AND uw.next_review <= public.dhaka_today()
    AND (
      p_scope_type = 'all'
      OR EXISTS (
        SELECT 1 FROM public.user_word_origins o2
        WHERE o2.user_id = uw.user_id
          AND o2.word_id = uw.word_id
          AND o2.origin_type = p_scope_type
          AND (p_origin_id IS NULL OR o2.origin_id = p_origin_id)
          AND (p_publication IS NULL OR lower(btrim(coalesce(o2.publication, ''))) = lower(btrim(p_publication)))
      )
    )
  ORDER BY uw.next_review ASC, uw.leitner_box ASC, uw.word_id ASC
  LIMIT GREATEST(1, LEAST(30, coalesce(p_limit, 10)));
$$;

REVOKE ALL ON FUNCTION public.get_due_words_for_revision(text, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_due_words_for_revision(text, text, text, integer) TO authenticated;

-- 10. RPC #5: get_word_origin_summary (Server-Side Aggregation for /words Hub)
CREATE OR REPLACE FUNCTION public.get_word_origin_summary()
RETURNS TABLE (
  origin_type text,
  origin_id text,
  origin_title text,
  publication text,
  total_count bigint,
  due_count bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    o.origin_type,
    CASE
      WHEN o.origin_type = 'newspaper' THEN COALESCE(NULLIF(btrim(o.publication), ''), o.origin_id)
      ELSE o.origin_id
    END AS origin_id,
    CASE
      WHEN o.origin_type = 'newspaper' THEN COALESCE(NULLIF(btrim(MAX(o.publication)), ''), MAX(o.origin_title))
      ELSE MAX(o.origin_title)
    END AS origin_title,
    NULLIF(btrim(MAX(o.publication)), '') AS publication,
    COUNT(DISTINCT o.word_id) AS total_count,
    COUNT(DISTINCT o.word_id) FILTER (
      WHERE uw.is_seen = true AND uw.next_review <= public.dhaka_today()
    ) AS due_count
  FROM public.user_word_origins o
  JOIN public.user_words uw
    ON uw.user_id = o.user_id AND uw.word_id = o.word_id
  WHERE o.user_id = auth.uid()
    AND uw.is_saved = true
  GROUP BY
    o.origin_type,
    CASE
      WHEN o.origin_type = 'newspaper' THEN COALESCE(NULLIF(btrim(o.publication), ''), o.origin_id)
      ELSE o.origin_id
    END
  ORDER BY due_count DESC, total_count DESC, origin_title ASC;
$$;

REVOKE ALL ON FUNCTION public.get_word_origin_summary() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_word_origin_summary() TO authenticated;

-- 11. Staggered Legacy Backfill (10 words/day starting tomorrow Dhaka)
WITH legacy AS (
  SELECT
    user_id,
    word_id,
    ROW_NUMBER() OVER (
      PARTITION BY user_id
      ORDER BY COALESCE(saved_at, now()) ASC, word_id ASC
    ) - 1 AS rn
  FROM public.user_words
  WHERE is_saved = true
    AND is_seen = false
    AND drip_set IS NULL
)
UPDATE public.user_words uw
SET is_seen = true,
    seen_at = COALESCE(uw.seen_at, uw.saved_at, now()),
    leitner_box = COALESCE(uw.leitner_box, 1),
    next_review = public.dhaka_today() + 1 + (legacy.rn / 10)::integer
FROM legacy
WHERE uw.user_id = legacy.user_id
  AND uw.word_id = legacy.word_id;
