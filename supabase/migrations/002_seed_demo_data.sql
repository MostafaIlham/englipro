-- ==============================================================================
-- EngliPro Database Seed Data
-- Migration 002: Seed Demo Articles & BCS High-Frequency Vocabulary
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Seed Dictionary Words (BCS & Job Prep High-Frequency Words with word_root)
-- ------------------------------------------------------------------------------
INSERT INTO public.dictionary (word, word_root, phonetic, part_of_speech, difficulty, bangla_meaning, synonyms, antonyms, example_en, example_bn, topic)
VALUES
  ('eloquent', 'eloquent', '/ˈel.ə.kwənt/', 'adjective', 'bcs', 'বাগ্মী, প্রাঞ্জল ও সুবক্তা', 
   ARRAY['articulate', 'fluent', 'expressive'], 
   ARRAY['inarticulate', 'hesitant'], 
   'An eloquent speaker easily commands the attention of an examination board.', 
   'একজন প্রাঞ্জল বক্তা সহজেই ভাইভা বোর্ডের দৃষ্টি আকর্ষণ করতে পারেন।', 
   'personality'),

  ('mitigate', 'mitigate', '/ˈmɪt.ɪ.ɡeɪt/', 'verb', 'bcs', 'উপশম করা বা তীব্রতা হ্রাস করা', 
   ARRAY['alleviate', 'lessen', 'diminish'], 
   ARRAY['aggravate', 'intensify'], 
   'Effective planning can mitigate the adverse effects of natural disasters in Bangladesh.', 
   'কার্যকর পরিকল্পনা বাংলাদেশে প্রাকৃতিক দুর্যোগের ক্ষতিকর প্রভাব হ্রাস করতে পারে।', 
   'environment'),

  ('tenacious', 'tenacious', '/təˈneɪ.ʃəs/', 'adjective', 'bcs', 'দৃঢ়প্রতিজ্ঞ, সহজে হাল না ছাড়া', 
   ARRAY['persistent', 'determined', 'resolute'], 
   ARRAY['irresolute', 'yielding'], 
   'His tenacious efforts eventually secured him a top position in the civil service.', 
   'তার দৃঢ় প্রচেষ্টার ফলেই তিনি অবশেষে সিভিল সার্ভিসে শীর্ষ স্থান অর্জন করেন।', 
   'character'),

  ('pragmatic', 'pragmatic', '/præɡˈmæt.ɪk/', 'adjective', 'bcs', 'বাস্তবধর্মী বা বাস্তবসম্মত', 
   ARRAY['practical', 'realistic', 'sensible'], 
   ARRAY['idealistic', 'impractical'], 
   'The government adopted a pragmatic policy to control inflation.', 
   'মুদ্রাস্ফীতি নিয়ন্ত্রণে সরকার একটি বাস্তবসম্মত নীতি গ্রহণ করেছে।', 
   'economy'),

  ('verbose', 'verbose', '/vɚˈboʊs/', 'adjective', 'bcs', 'শব্দাড়ম্বরপূর্ণ বা অতিরিক্ত বাক্যবহুল', 
   ARRAY['wordy', 'prolix', 'rambling'], 
   ARRAY['concise', 'succinct', 'terse'], 
   'Avoid verbose answers in written examinations to save precious time.', 
   'লিখিত পরীক্ষায় মূল্যবান সময় বাঁচাতে বাহুল্যপূর্ণ উত্তর পরিহার করুন।', 
   'writing'),

  ('acquire', 'acquire', '/əˈkwaɪ.ɚ/', 'verb', 'basic', 'অর্জন করা বা লাভ করা', 
   ARRAY['obtain', 'gain', 'attain'], 
   ARRAY['lose', 'forfeit'], 
   'Students must acquire proficiency in English grammar.', 
   'শিক্ষার্থীদের ইংরেজি ব্যাকরণে দক্ষতা অর্জন করতে হবে।', 
   'education'),

  ('benevolent', 'benevolent', '/bəˈnev.əl.ənt/', 'adjective', 'bcs', 'পরোপকারী বা দয়ালু', 
   ARRAY['kind', 'compassionate', 'charitable'], 
   ARRAY['malevolent', 'cruel'], 
   'A benevolent leader always considers the welfare of the ordinary citizens.', 
   'একজন পরোপকারী নেতা সর্বদা সাধারণ নাগরিকদের কল্যাণের কথা ভাবেন।', 
   'leadership'),

  ('candid', 'candid', '/ˈkæn.dɪd/', 'adjective', 'basic', 'অকপট, সরল ও স্পষ্টবাদী', 
   ARRAY['frank', 'honest', 'forthright'], 
   ARRAY['deceitful', 'guarded'], 
   'The interviewer appreciated his candid remarks during the interview.', 
   'সাক্ষাৎকার গ্রহণকারী সাক্ষাৎকারের সময় তার অকপট বক্তব্যের প্রশংসা করেছিলেন।', 
   'personality'),

  ('diligence', 'diligence', '/ˈdɪl.ə.dʒəns/', 'noun', 'basic', 'অধ্যবসায় ও কঠোর পরিশ্রম', 
   ARRAY['perseverance', 'industriousness', 'dedication'], 
   ARRAY['laziness', 'negligence'], 
   'Success in competitive exams is a result of consistent diligence.', 
   'প্রতিযোগিতামূলক পরীক্ষায় সাফল্য হলো নিরন্তর অধ্যবসায়ের ফল।', 
   'success'),

  ('ephemeral', 'ephemeral', '/əˈfem.ər.əl/', 'adjective', 'advanced', 'ক্ষণস্থায়ী বা স্বল্পকালীন', 
   ARRAY['transient', 'fleeting', 'short-lived'], 
   ARRAY['permanent', 'eternal', 'perpetual'], 
   'Fame gained on social media is often ephemeral.', 
   'সামাজিক যোগাযোগ মাধ্যমে পাওয়া খ্যাতি প্রায়শই ক্ষণস্থায়ী হয়।', 
   'philosophy'),

  ('meticulous', 'meticulous', '/məˈtɪk.jə.ləs/', 'adjective', 'bcs', 'খুঁটিনাটি বিষয়ে সতর্ক ও নির্ভুল', 
   ARRAY['thorough', 'painstaking', 'precise'], 
   ARRAY['careless', 'sloppy'], 
   'He conducted a meticulous review of the audit report.', 
   'তিনি অডিট রিপোর্টের একটি নিখুঁত পর্যালোচনা পরিচালনা করেন।', 
   'work'),

  ('scrutinize', 'scrutinize', '/ˈskruː.t̬ən.aɪz/', 'verb', 'bcs', 'সূক্ষ্মভাবে পরীক্ষা বা পর্যবেক্ষণ করা', 
   ARRAY['examine', 'inspect', 'analyze'], 
   ARRAY['ignore', 'glance'], 
   'The commission will scrutinize all examination papers thoroughly.', 
   'কমিশন প্রতিটি পরীক্ষার খাতা অত্যন্ত সূক্ষ্মভাবে পরীক্ষা করবে।', 
   'examination')
ON CONFLICT (word) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 2. Seed Demo Article
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    art_id UUID;
BEGIN
    INSERT INTO public.articles (
        title,
        subtitle,
        source,
        author,
        published_at,
        section,
        read_minutes,
        is_published,
        body_md,
        bangla_body
    ) VALUES (
        'Bangladesh''s Digital Transformation & Global Competitiveness',
        'How emerging tech literacy and language agility are reshaping employment horizons',
        'The Daily Star Editorial',
        'Academic Feature Desk',
        CURRENT_DATE,
        'editorial',
        4,
        true,
        'In an era of rapid technological convergence, linguistic agility in English paired with analytical skills has become the cornerstone for public service and competitive examinations. Bangladesh is taking pragmatic steps toward modernizing its administration, where civil servants must communicate effectively with international development partners.',
        'দ্রুত প্রযুক্তিগত অগ্রগতির এই যুগে, বিশ্লেষণী দক্ষতার পাশাপাশি ইংরেজিতে সাবলীলতা সিভিল সার্ভিস ও প্রতিযোগিতামূলক পরীক্ষার প্রধান ভিত্তি হয়ে উঠেছে। বাংলাদেশ তার প্রশাসনকে আধুনিকায়নে বাস্তবসম্মত পদক্ষেপ নিচ্ছে, যেখানে সরকারি কর্মকর্তাদের আন্তর্জাতিক উন্নয়ন সহযোগীদের সাথে কার্যকরভাবে যোগাযোগ করতে হয়।'
    )
    RETURNING id INTO art_id;

    -- Seed sentences for sentence-by-sentence reading mode
    INSERT INTO public.article_sentences (article_id, position, english, bangla)
    VALUES
    (art_id, 1, 
     'In an era of rapid technological convergence, linguistic agility in English paired with analytical skills has become the cornerstone for public service and competitive examinations.',
     'দ্রুত প্রযুক্তিগত অগ্রগতির এই যুগে, বিশ্লেষণী দক্ষতার পাশাপাশি ইংরেজিতে সাবলীলতা সিভিল সার্ভিস ও প্রতিযোগিতামূলক পরীক্ষার প্রধান ভিত্তি হয়ে উঠেছে।'),
    (art_id, 2, 
     'Bangladesh is taking pragmatic steps toward modernizing its administration, where civil servants must communicate effectively with international development partners.',
     'বাংলাদেশ তার প্রশাসনকে আধুনিকায়নে বাস্তবসম্মত পদক্ষেপ নিচ্ছে, যেখানে সরকারি কর্মকর্তাদের আন্তর্জাতিক উন্নয়ন সহযোগীদের সাথে কার্যকরভাবে যোগাযোগ করতে হয়।');
END $$;
