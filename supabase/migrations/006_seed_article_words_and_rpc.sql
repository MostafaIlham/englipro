-- ==============================================================================
-- Migration 006: Seed key vocabulary from demo articles + safe RPC for saving
--                new words looked up via fallback dictionary API
-- Run this in Supabase SQL Editor
-- ==============================================================================

-- 1. Seed key words used in the demo articles (with Bangla meanings)
INSERT INTO public.dictionary (word, word_root, phonetic, part_of_speech, difficulty, bangla_meaning, synonyms, antonyms, example_en, example_bn, topic)
VALUES
  ('linguistic', 'linguistic', '/lɪŋˈɡwɪs.tɪk/', 'adjective', 'bcs', 'ভাষাগত বা ভাষা-সংক্রান্ত',
   ARRAY['verbal', 'lexical', 'philological'],
   ARRAY['nonverbal'],
   'Linguistic agility in English is essential for global communication.',
   'বৈশ্বিক যোগাযোগের জন্য ইংরেজিতে ভাষাগত দক্ষতা অপরিহার্য।',
   'education'),

  ('convergence', 'converge', '/kənˈvɜː.dʒəns/', 'noun', 'advanced', 'সম্মিলন বা একত্রিত হওয়া',
   ARRAY['merging', 'confluence', 'union'],
   ARRAY['divergence', 'separation'],
   'Technological convergence has transformed how we access information.',
   'প্রযুক্তিগত সম্মিলন আমাদের তথ্য পাওয়ার ধরনকে বদলে দিয়েছে।',
   'technology'),

  ('agility', 'agile', '/əˈdʒɪl.ə.ti/', 'noun', 'bcs', 'চপলতা, দ্রুততা ও নমনীয় দক্ষতা',
   ARRAY['nimbleness', 'quickness', 'fluency'],
   ARRAY['clumsiness', 'stiffness'],
   'Mental agility helps candidates solve complex problems under time pressure.',
   'মানসিক ক্ষিপ্রতা পরীক্ষার্থীদের সময়ের চাপে জটিল সমস্যা সমাধানে সাহায্য করে।',
   'skills'),

  ('analytical', 'analyze', '/ˌæn.əˈlɪt.ɪ.kəl/', 'adjective', 'bcs', 'বিশ্লেষণধর্মী বা যুক্তিবাদী',
   ARRAY['logical', 'diagnostic', 'investigative'],
   ARRAY['unanalytical', 'superficial'],
   'Civil servants need strong analytical skills to evaluate public policies.',
   'জননীতি মূল্যায়নের জন্য সরকারি কর্মকর্তাদের শক্তিশালী বিশ্লেষণী দক্ষতা প্রয়োজন।',
   'skills'),

  ('cornerstone', 'cornerstone', '/ˈkɔː.nə.stəʊn/', 'noun', 'bcs', 'মূল ভিত্তি বা প্রধান স্তম্ভ',
   ARRAY['foundation', 'bedrock', 'pillar'],
   ARRAY['afterthought'],
   'Integrity is the cornerstone of an accountable public administration.',
   'সততা হলো একটি জবাবদিহিতামূলক জনপ্রশাসনের মূল ভিত্তি।',
   'governance'),

  ('modernize', 'modernizing', '/ˈmɒd.ən.aɪz/', 'verb', 'basic', 'আধুনিকায়ন করা বা যুগোপযোগী করা',
   ARRAY['update', 'upgrade', 'revamp'],
   ARRAY['regress', 'outdate'],
   'Bangladesh is modernizing its digital infrastructure rapidly.',
   'বাংলাদেশ দ্রুত তার ডিজিটাল অবকাঠামোর আধুনিকায়ন করছে।',
   'technology'),

  ('dwindling', 'dwindle', '/ˈdwɪnd.lɪŋ/', 'adjective', 'bcs', 'ক্রমে হ্রাসমান বা কমে যাওয়া',
   ARRAY['diminishing', 'shrinking', 'declining'],
   ARRAY['growing', 'expanding'],
   'Dwindling gas reserves have made renewable energy a priority.',
   'গ্যাসের মজুদ কমে যাওয়ায় নবায়নযোগ্য শক্তি অগ্রাধিকার পেয়েছে।',
   'environment'),

  ('escalating', 'escalate', '/ˈes.kə.leɪ.tɪŋ/', 'adjective', 'bcs', 'ক্রমবর্ধমান বা দ্রুত বৃদ্ধি পাওয়া',
   ARRAY['rising', 'soaring', 'intensifying'],
   ARRAY['falling', 'decreasing'],
   'Escalating fuel prices affect global supply chains.',
   'জ্বালানির ক্রমবর্ধমান দাম বৈশ্বিক সরবরাহ ব্যবস্থাকে প্রভাবিত করে।',
   'economy'),

  ('bureaucratic', 'bureaucracy', '/ˌbjʊə.rəˈkræt.ɪk/', 'adjective', 'bcs', 'আমলাতান্ত্রিক',
   ARRAY['administrative', 'official', 'procedural'],
   ARRAY['informal', 'flexible'],
   'Streamlining bureaucratic bottlenecks encourages foreign investment.',
   'আমলাতান্ত্রিক জটিলতা কমালে বিদেশি বিনিয়োগ উৎসাহিত হয়।',
   'governance'),

  ('bottleneck', 'bottlenecks', '/ˈbɒt.əl.nek/', 'noun', 'bcs', 'প্রতিবন্ধকতা বা জট',
   ARRAY['obstacle', 'impediment', 'congestion'],
   ARRAY['breakthrough', 'shortcut'],
   'Policy reforms aim to remove bottlenecks in project implementation.',
   'প্রকল্প বাস্তবায়নের প্রতিবন্ধকতা দূর করাই নীতি সংস্কারের লক্ষ্য।',
   'economy'),

  ('torrential', 'torrential', '/təˈren.ʃəl/', 'adjective', 'advanced', 'প্রবল, মুষলধারে',
   ARRAY['heavy', 'relentless', 'pouring'],
   ARRAY['gentle', 'light', 'drizzling'],
   'Fishermen stayed ashore during the torrential monsoon rains.',
   'মুষলধারে বর্ষার সময় জেলেরা তীরে অবস্থান করছিলেন।',
   'nature'),

  ('steadfast', 'steadfast', '/ˈsted.fɑːst/', 'adjective', 'bcs', 'অবিচল, দৃঢ়প্রতিজ্ঞ',
   ARRAY['resolute', 'unwavering', 'loyal'],
   ARRAY['fickle', 'wavering'],
   'She remained steadfast in her determination despite every setback.',
   'সকল বাধা সত্ত্বেও তিনি তার সংকল্পে অবিচল ছিলেন।',
   'character'),

  ('perseverance', 'persevere', '/ˌpɜː.sɪˈvɪə.rəns/', 'noun', 'bcs', 'অধ্যবসায় ও নিরবচ্ছিন্ন প্রচেষ্টা',
   ARRAY['persistence', 'tenacity', 'determination'],
   ARRAY['surrender', 'apathy'],
   'Perseverance turns difficult goals into achievable milestones.',
   'অধ্যবসায় কঠিন লক্ষ্যকে অর্জনযোগ্য মাইলফলকে পরিণত করে।',
   'success'),

  ('autonomy', 'autonomy', '/ɔːˈtɒn.ə.mi/', 'noun', 'advanced', 'স্বায়ত্তশাসন বা স্বাধিকার',
   ARRAY['independence', 'self-rule', 'sovereignty'],
   ARRAY['dependence', 'subordination'],
   'Central banks require operational autonomy to manage inflation.',
   'মুদ্রাস্ফীতি নিয়ন্ত্রণে কেন্দ্রীয় ব্যাংকের কার্যকর স্বায়ত্তশাসন প্রয়োজন।',
   'economy'),

  ('unyielding', 'unyielding', '/ʌnˈjiːl.dɪŋ/', 'adjective', 'advanced', 'আপসহীন, অনমনীয়',
   ARRAY['inflexible', 'firm', 'adamant'],
   ARRAY['yielding', 'compliant'],
   'A civil servant must show unyielding integrity in public office.',
   'সরকারি দায়িত্বে একজন কর্মকর্তাকে আপসহীন সততা প্রদর্শন করতে হবে।',
   'ethics')
ON CONFLICT (word) DO NOTHING;

-- 2. Secure RPC: allow authenticated users to ensure a fallback word exists
--    in `dictionary` so they can save ANY word from an article to `user_words`.
--    Existing curated words are never overwritten (ON CONFLICT DO NOTHING).
CREATE OR REPLACE FUNCTION public.ensure_dictionary_word(
    p_word TEXT,
    p_phonetic TEXT DEFAULT NULL,
    p_part_of_speech TEXT DEFAULT NULL,
    p_bangla_meaning TEXT DEFAULT '',
    p_synonyms TEXT[] DEFAULT NULL,
    p_antonyms TEXT[] DEFAULT NULL,
    p_example_en TEXT DEFAULT NULL
)
RETURNS SETOF public.dictionary
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_clean TEXT := LOWER(TRIM(p_word));
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required';
    END IF;

    IF v_clean = '' THEN
        RAISE EXCEPTION 'Word cannot be empty';
    END IF;

    INSERT INTO public.dictionary (
        word, word_root, phonetic, part_of_speech,
        difficulty, bangla_meaning, synonyms, antonyms, example_en
    )
    VALUES (
        v_clean, v_clean, p_phonetic, COALESCE(NULLIF(p_part_of_speech, ''), 'word'),
        'bcs', COALESCE(NULLIF(p_bangla_meaning, ''), v_clean),
        p_synonyms, p_antonyms, p_example_en
    )
    ON CONFLICT (word) DO NOTHING;

    RETURN QUERY
    SELECT * FROM public.dictionary WHERE LOWER(word) = v_clean LIMIT 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.ensure_dictionary_word(TEXT, TEXT, TEXT, TEXT, TEXT[], TEXT[], TEXT) TO authenticated;
