-- ==============================================================================
-- Step 3A: Immediate cleanup for known polluted/misaligned dictionary rows
-- Run in Supabase Dashboard -> SQL Editor
-- ==============================================================================

-- 1. Fix any lingering 'britian' typo rows
DELETE FROM public.dictionary
WHERE LOWER(TRIM(word)) = 'britian'
  AND EXISTS (SELECT 1 FROM public.dictionary WHERE LOWER(TRIM(word)) = 'britain');

UPDATE public.dictionary
SET word = 'britain', word_root = 'britain'
WHERE LOWER(TRIM(word)) = 'britian' OR LOWER(TRIM(word_root)) = 'britian';

-- 2. Fix wrong word_root on 'passages' so it never hijacks 'passed'/'pass'
UPDATE public.dictionary
SET word_root = 'passage'
WHERE LOWER(word) = 'passages';

-- 3. Upsert clean meanings, POS, and synonyms for known broken rows
INSERT INTO public.dictionary (
  word, word_root, part_of_speech, difficulty, bangla_meaning, synonyms, antonyms, example_en, topic
)
VALUES
  ('too', 'too', 'adverb', 'basic', 'খুবই, অতিরিক্ত, আরও, তাও', ARRAY['also', 'excessively'], NULL, 'It is never too late to learn.', 'general'),
  ('obdurate', 'obdurate', 'adjective', 'advanced', 'একগুঁয়ে, জেদী, অনমনীয়, কঠোর', ARRAY['stubborn', 'obstinate', 'unyielding'], ARRAY['compliant', 'flexible'], 'The king remained obdurate despite their pleas.', 'general'),
  ('the', 'the', 'determiner', 'basic', 'টি, টা, খানা, নির্দিষ্ট', NULL, NULL, 'The sun rises in the east.', 'general'),
  ('in', 'in', 'preposition', 'basic', 'ভেতরে, মধ্যে, -এ', ARRAY['inside', 'within'], ARRAY['out', 'outside'], 'She is waiting in the hall.', 'general'),
  ('were', 'be', 'verb', 'basic', 'ছিল, ছিলেন', NULL, NULL, 'They were ready for the journey.', 'general'),
  ('was', 'be', 'verb', 'basic', 'ছিল, ছিলেন', NULL, NULL, 'He was reading by the fire.', 'general'),
  ('who', 'who', 'pronoun', 'basic', 'কে, যিনি, যারা', NULL, NULL, 'Who brought this message?', 'general'),
  ('brightly', 'brightly', 'adverb', 'basic', 'উজ্জ্বলভাবে, প্রফুল্লভাবে', ARRAY['vividly', 'radiantly'], ARRAY['dimly'], 'The fire burned brightly in the grate.', 'general'),
  ('placidly', 'placidly', 'adverb', 'bcs', 'শান্তভাবে, ধীরস্থিরভাবে', ARRAY['calmly', 'serenely'], ARRAY['frantically'], 'She went on knitting placidly.', 'general'),
  ('radical', 'radical', 'adjective', 'bcs', 'আমূল, মৌলিক, চরমপন্থী', ARRAY['fundamental', 'drastic', 'extreme'], ARRAY['moderate', 'conservative'], 'The country underwent radical reforms.', 'general'),
  ('sharp', 'sharp', 'adjective', 'basic', 'তীক্ষ্ণ, ধারালো, প্রখর', ARRAY['keen', 'acute', 'piercing'], ARRAY['blunt', 'dull'], 'He heard a sharp knock at the door.', 'general'),
  ('foundling', 'foundling', 'noun', 'bcs', 'পরিত্যক্ত শিশু, কুড়িয়ে পাওয়া শিশু', ARRAY['waif', 'orphan'], NULL, 'The shepherd raised the foundling as his own.', 'general'),
  ('spell', 'spell', 'noun', 'bcs', 'মন্ত্র, যাদু; বানান করা', ARRAY['charm', 'incantation'], NULL, 'The fakir put a spell on the monkey''s paw.', 'general'),
  ('grave', 'grave', 'adjective', 'bcs', 'গুরুগম্ভীর, সংকটজনক; কবর', ARRAY['serious', 'solemn', 'critical'], ARRAY['trivial', 'lighthearted'], 'He spoke in a grave voice.', 'general'),
  ('summit', 'summit', 'noun', 'bcs', 'শীর্ষ, চূড়া; শীর্ষ সম্মেলন', ARRAY['peak', 'apex', 'conference'], ARRAY['base', 'bottom'], 'Climbers reached the summit at dawn.', 'general')
ON CONFLICT (word) DO UPDATE
SET
  word_root = EXCLUDED.word_root,
  part_of_speech = EXCLUDED.part_of_speech,
  bangla_meaning = EXCLUDED.bangla_meaning,
  synonyms = EXCLUDED.synonyms,
  antonyms = EXCLUDED.antonyms,
  example_en = COALESCE(EXCLUDED.example_en, public.dictionary.example_en);

-- 4. Fix 'foundling' typo in content_glossary if present
UPDATE public.content_glossary
SET bangla_meaning = 'পরিত্যক্ত শিশু'
WHERE word = 'foundling' AND bangla_meaning LIKE '%পরিিত্যক্ত%';
