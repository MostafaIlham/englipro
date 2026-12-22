-- Targeted sense & part_of_speech cleanup for words spotted in live guest/reader testing
-- Run in Supabase Dashboard -> SQL Editor

INSERT INTO public.dictionary (
  word, word_root, part_of_speech, difficulty, bangla_meaning, synonyms, antonyms, example_en, topic
)
VALUES
  (
    'to',
    'to',
    'preposition',
    'basic',
    'প্রতি, দিকে, পর্যন্ত, উদ্দেশ্যে',
    ARRAY['toward', 'until'],
    ARRAY['from'],
    'He walked to the station before sunrise.',
    'general'
  ),
  (
    'frivolous',
    'frivolous',
    'adjective',
    'bcs',
    'তুচ্ছ, হালকা, চপল, গুরুত্বহীন',
    ARRAY['trivial', 'flippant', 'silly'],
    ARRAY['serious', 'important'],
    'They wasted time on frivolous complaints instead of real work.',
    'general'
  ),
  (
    'clamp',
    'clamp',
    'verb',
    'bcs',
    'শক্ত করে আঁকড়ে ধরা, কঠোর নিয়ন্ত্রণ আরোপ করা, চেপে ধরা',
    ARRAY['fasten', 'grip', 'restrain'],
    ARRAY['release', 'loosen'],
    'Authorities moved to clamp down on unlicensed broadcasts.',
    'general'
  ),
  (
    'flood',
    'flood',
    'noun',
    'basic',
    'বন্যা, প্লাবন, ঢল, প্রবল প্রবাহ',
    ARRAY['deluge', 'torrent', 'surge'],
    ARRAY['drought', 'trickle'],
    'A flood of low-quality clips filled the platform.',
    'general'
  )
ON CONFLICT (word) DO UPDATE
SET
  word_root = EXCLUDED.word_root,
  part_of_speech = EXCLUDED.part_of_speech,
  bangla_meaning = EXCLUDED.bangla_meaning,
  synonyms = COALESCE(EXCLUDED.synonyms, public.dictionary.synonyms),
  antonyms = COALESCE(EXCLUDED.antonyms, public.dictionary.antonyms),
  example_en = COALESCE(EXCLUDED.example_en, public.dictionary.example_en);
