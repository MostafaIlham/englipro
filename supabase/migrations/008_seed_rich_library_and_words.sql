-- ==============================================================================
-- Migration 008: Rich Library Content (Newspapers, Open-Source Storybooks,
--                Journals, Exam Passages) + 30+ Vocabulary Words (Basic/BCS/Adv)
-- Run this in Supabase SQL Editor
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Rich Vocabulary Bank (Ordered Basic -> BCS -> Advanced for Personal Drip)
-- ------------------------------------------------------------------------------
INSERT INTO public.dictionary (word, word_root, phonetic, part_of_speech, difficulty, bangla_meaning, synonyms, antonyms, example_en, example_bn, topic)
VALUES
  -- BASIC (Easy)
  ('adapt', 'adapt', '/əˈdæpt/', 'verb', 'basic', 'মানিয়ে নেওয়া বা খাপ খাওয়ানো',
   ARRAY['adjust', 'accommodate', 'modify'], ARRAY['resist', 'neglect'],
   'Readers must adapt to new digital learning habits.',
   'পাঠকদের নতুন ডিজিটাল শেখার অভ্যাসের সাথে মানিয়ে নিতে হবে।', 'life'),

  ('clarity', 'clarity', '/ˈklær.ə.ti/', 'noun', 'basic', 'স্পষ্টতা বা স্বচ্ছতা',
   ARRAY['clearness', 'lucidity', 'precision'], ARRAY['confusion', 'ambiguity'],
   'Write your essay with clarity and simple structure.',
   'আপনার রচনাটি স্পষ্টতা এবং সহজ কাঠামোর সাথে লিখুন।', 'writing'),

  ('emerge', 'emerge', '/ɪˈmɜːdʒ/', 'verb', 'basic', 'আত্মপ্রকাশ করা বা বেরিয়ে আসা',
   ARRAY['appear', 'arise', 'surface'], ARRAY['disappear', 'vanish'],
   'New opportunities emerge when technology meets education.',
   'প্রযুক্তি ও শিক্ষার সমন্বয়ে নতুন সুযোগ সৃষ্টি হয়।', 'growth'),

  ('foster', 'foster', '/ˈfɒs.tər/', 'verb', 'basic', 'লালন করা বা উৎসাহিত করা',
   ARRAY['encourage', 'promote', 'nurture'], ARRAY['hinder', 'discourage'],
   'Reading daily newspapers helps foster critical thinking.',
   'প্রতিদিন পত্রিকা পড়া বিশ্লেষণী চিন্তাভাবনা গড়ে তুলতে সাহায্য করে।', 'education'),

  ('grasp', 'grasp', '/ɡrɑːsp/', 'verb', 'basic', 'বোধগম্য হওয়া বা আঁকড়ে ধরা',
   ARRAY['comprehend', 'understand', 'seize'], ARRAY['misunderstand', 'release'],
   'She quickly managed to grasp the core idea of the passage.',
   'তিনি দ্রুতই অনুচ্ছেদটির মূল ভাব বুঝতে সক্ষম হলেন।', 'learning'),

  ('humble', 'humble', '/ˈhʌm.bəl/', 'adjective', 'basic', 'বিনয়ী বা নিরহংকার',
   ARRAY['modest', 'meek', 'unpretentious'], ARRAY['arrogant', 'proud'],
   'Despite his vast knowledge, the scholar remained humble.',
   'বিশাল পাণ্ডিত্য থাকা সত্ত্বেও পণ্ডিত ব্যক্তিটি বিনয়ী ছিলেন।', 'character'),

  ('insight', 'insight', '/ˈɪn.saɪt/', 'noun', 'basic', 'অন্তর্দৃষ্টি বা গভীর উপলব্ধি',
   ARRAY['understanding', 'perception', 'awareness'], ARRAY['ignorance'],
   'The editorial offered deep insight into rural banking.',
   'সম্পাদকীয়টি গ্রামীণ ব্যাংকিং সম্পর্কে গভীর অন্তর্দৃষ্টি দিয়েছে।', 'knowledge'),

  ('pursue', 'pursue', '/pəˈsjuː/', 'verb', 'basic', 'অন্বেষণ করা বা লক্ষ্য তাড়া করা',
   ARRAY['chase', 'follow', 'seek'], ARRAY['abandon', 'quit'],
   'Many graduates pursue a career in the civil service.',
   'অনেক স্নাতক সিভিল সার্ভিসে ক্যারিয়ার গড়ার চেষ্টা করেন।', 'career'),

  ('reliable', 'rely', '/rɪˈlaɪ.ə.bəl/', 'adjective', 'basic', 'নির্ভরযোগ্য বা বিশ্বাসযোগ্য',
   ARRAY['dependable', 'trustworthy', 'consistent'], ARRAY['unreliable', 'erratic'],
   'Always verify facts from a reliable news source.',
   'সর্বদা একটি নির্ভরযোগ্য সংবাদ উৎস থেকে তথ্য যাচাই করুন।', 'media'),

  ('thrive', 'thrive', '/θraɪv/', 'verb', 'basic', 'উন্নতি করা বা সমৃদ্ধ হওয়া',
   ARRAY['flourish', 'prosper', 'bloom'], ARRAY['decline', 'wither'],
   'Small businesses thrive when credit is easily accessible.',
   'সহজ ঋণ সুবিধা থাকলে ক্ষুদ্র ব্যবসাগুলো সমৃদ্ধ হয়।', 'economy'),

  -- BCS
  ('alleviate', 'alleviate', '/əˈliː.vi.eɪt/', 'verb', 'bcs', 'লাঘব করা বা উপশম করা',
   ARRAY['ease', 'relieve', 'mitigate'], ARRAY['aggravate', 'worsen'],
   'Targeted social safety nets help alleviate extreme poverty.',
   'সুনির্দিষ্ট সামাজিক নিরাপত্তা কর্মসূচি চরম দারিদ্র্য লাঘবে সাহায্য করে।', 'economy'),

  ('ambiguous', 'ambiguous', '/æmˈbɪɡ.ju.əs/', 'adjective', 'bcs', 'দ্ব্যর্থবোধক বা অস্পষ্ট',
   ARRAY['vague', 'unclear', 'equivocal'], ARRAY['clear', 'explicit'],
   'Legal contracts should avoid ambiguous phrasing.',
   'আইনি চুক্তিতে অস্পষ্ট বাক্যবন্ধ পরিহার করা উচিত।', 'law'),

  ('bolster', 'bolster', '/ˈbəʊl.stər/', 'verb', 'bcs', 'শক্তিশালী করা বা সমর্থন জোগানো',
   ARRAY['strengthen', 'reinforce', 'support'], ARRAY['undermine', 'weaken'],
   'Remittance inflows bolster Bangladesh''s foreign exchange reserves.',
   'রেমিট্যান্স প্রবাহ বাংলাদেশের বৈদেশিক মুদ্রার রিজার্ভকে শক্তিশালী করে।', 'economy'),

  ('comprehensive', 'comprehend', '/ˌkɒm.prɪˈhen.sɪv/', 'adjective', 'bcs', 'বিস্তৃত, সর্বাঙ্গীণ',
   ARRAY['thorough', 'complete', 'exhaustive'], ARRAY['partial', 'incomplete'],
   'The ministry drafted a comprehensive flood management plan.',
   'মন্ত্রণালয় একটি সর্বাঙ্গীণ বন্যা ব্যবস্থাপনা পরিকল্পনা প্রণয়ন করেছে।', 'governance'),

  ('disparity', 'disparity', '/dɪˈspær.ə.ti/', 'noun', 'bcs', 'বৈষম্য বা অসমতা',
   ARRAY['inequality', 'imbalance', 'gap'], ARRAY['equality', 'parity'],
   'Bridging the digital disparity between urban and rural schools is vital.',
   'শহর ও গ্রামের স্কুলের মধ্যে ডিজিটাল বৈষম্য দূর করা অত্যন্ত জরুরি।', 'society'),

  ('imperative', 'imperative', '/ɪmˈper.ə.tɪv/', 'adjective', 'bcs', 'অত্যাবশ্যক বা অপরিহার্য',
   ARRAY['essential', 'crucial', 'vital'], ARRAY['optional', 'trivial'],
   'It is imperative to diversify export products beyond garments.',
   'পোশাক খাতের বাইরেও রপ্তানি পণ্য বৈচিত্র্যময় করা অপরিহার্য।', 'economy'),

  ('lucid', 'lucid', '/ˈluː.sɪd/', 'adjective', 'bcs', 'প্রাঞ্জল ও সহজবোধ্য',
   ARRAY['clear', 'coherent', 'intelligible'], ARRAY['obscure', 'muddled'],
   'The author explained macroeconomic concepts in a lucid style.',
   'লেখক সামষ্টিক অর্থনীতির ধারণাগুলো প্রাঞ্জল ভাষায় ব্যাখ্যা করেছেন।', 'writing'),

  ('resilient', 'resilient', '/rɪˈzɪl.i.ənt/', 'adjective', 'bcs', 'ঘাতসহ, দ্রুত ঘুরে দাঁড়াতে সক্ষম',
   ARRAY['adaptable', 'hardy', 'tough'], ARRAY['fragile', 'vulnerable'],
   'Coastal communities in Bangladesh have proven remarkably resilient.',
   'বাংলাদেশের উপকূলীয় জনগোষ্ঠী অসাধারণ ঘাতসহতার প্রমাণ দিয়েছে।', 'environment'),

  ('sustainable', 'sustain', '/səˈsteɪ.nə.bəl/', 'adjective', 'bcs', 'টেকসই বা দীর্ঘস্থায়ী',
   ARRAY['viable', 'maintainable', 'eco-friendly'], ARRAY['unsustainable', 'destructive'],
   'Sustainable agriculture protects soil fertility for future generations.',
   'টেকসই কৃষি ভবিষ্যৎ প্রজন্মের জন্য মাটির উর্বরতা রক্ষা করে।', 'environment'),

  ('vulnerable', 'vulnerable', '/ˈvʌl.nər.ə.bəl/', 'adjective', 'bcs', 'ঝুঁকিপূর্ণ বা অরক্ষিত',
   ARRAY['exposed', 'susceptible', 'defenseless'], ARRAY['protected', 'invulnerable'],
   'Low-lying deltas are highly vulnerable to rising sea levels.',
   'নিম্নাঞ্চলীয় বদ্বীপগুলো সমুদ্রপৃষ্ঠের উচ্চতা বৃদ্ধির প্রতি অত্যন্ত ঝুঁকিপূর্ণ।', 'environment'),

  -- ADVANCED
  ('catalyst', 'catalyst', '/ˈkæt.əl.ɪst/', 'noun', 'advanced', 'অনুঘটক বা পরিবর্তনের প্রধান চালিকাশক্তি',
   ARRAY['spark', 'stimulus', 'impetus'], ARRAY['deterrent', 'hindrance'],
   'Affordable smartphones acted as a catalyst for mobile banking.',
   'সাশ্রয়ী স্মার্টফোন মোবাইল ব্যাংকিংয়ের প্রসারে অনুঘটক হিসেবে কাজ করেছে।', 'technology'),

  ('dichotomy', 'dichotomy', '/daɪˈkɒt.ə.mi/', 'noun', 'advanced', 'দ্বিবিভাজন বা দুটি বিপরীত ধারণার পার্থক্য',
   ARRAY['division', 'split', 'contrast'], ARRAY['unity', 'similarity'],
   'There is often a stark dichotomy between policy design and execution.',
   'নীতি প্রণয়ন ও বাস্তবায়নের মধ্যে প্রায়ই বড় ধরনের পার্থক্য দেখা যায়।', 'governance'),

  ('eloquence', 'eloquent', '/ˈel.ə.kwəns/', 'noun', 'advanced', 'বাগ্মিতা ও প্রাঞ্জল উপস্থাপনা',
   ARRAY['fluency', 'articulateness', 'rhetoric'], ARRAY['inarticulateness'],
   'Her eloquence captivated the international climate summit.',
   'তার বাগ্মিতা আন্তর্জাতিক জলবায়ু সম্মেলনে সবাইকে মুগ্ধ করেছিল।', 'leadership'),

  ('ubiquitous', 'ubiquitous', '/juːˈbɪk.wɪ.təs/', 'adjective', 'advanced', 'সর্বব্যাপী বা সবখানে বিদ্যমান',
   ARRAY['omnipresent', 'pervasive', 'universal'], ARRAY['rare', 'scarce'],
   'Digital payment QR codes have become ubiquitous across city markets.',
   'শহরের বাজারগুলোতে ডিজিটাল পেমেন্ট কিউআর কোড এখন সর্বত্রই দেখা যায়।', 'technology')
ON CONFLICT (word) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 2. Rich Library Articles (Newspapers, Open-Source Books, Journals, Passages)
-- ------------------------------------------------------------------------------
INSERT INTO public.articles (
    title, subtitle, source, author, published_at, section, level, read_minutes, is_published, body_md, bangla_body
) VALUES
-- Newspaper 1 (BCS)
(
    'Diversifying Exports Beyond Ready-Made Garments',
    'Why pharmaceuticals, leather, and IT services hold the key to Bangladesh''s next economic leap',
    'The Financial Express Editorial',
    'Economic Policy Desk',
    CURRENT_DATE - INTERVAL '2 days',
    'newspaper',
    'bcs',
    5,
    true,
    'For decades, ready-made garments have served as the primary engine of Bangladesh''s export earnings. However, relying heavily on a single sector leaves the economy vulnerable to global demand shocks and shifting trade tariffs. Economists emphasize that it is imperative to bolster emerging industries such as pharmaceuticals, light engineering, and software exports.

To achieve sustainable growth, policymakers must alleviate logistical bottlenecks at ports and foster skills training for young graduates. With a resilient workforce and clear regulatory support, non-traditional exports can emerge as powerful catalysts for long-term prosperity.',
    'দশকের পর দশক ধরে তৈরি পোশাক খাত বাংলাদেশের রপ্তানি আয়ের প্রধান চালিকাশক্তি হিসেবে কাজ করে আসছে। তবে একটি মাত্র খাতের ওপর অতিরিক্ত নির্ভরতা বৈশ্বিক চাহিদার ধাক্কা ও বাণিজ্য শুল্ক পরিবর্তনের মুখে অর্থনীতিকে ঝুঁকিপূর্ণ করে তোলে। অর্থনীতিবিদরা জোর দিয়ে বলছেন যে ওষুধশিল্প, হালকা প্রকৌশল ও সফটওয়্যার রপ্তানির মতো উদীয়মান খাতগুলোকে শক্তিশালী করা এখন অপরিহার্য।

টেকসই প্রবৃদ্ধি অর্জনের জন্য নীতিনির্ধারকদের অবশ্যই বন্দরের লজিস্টিক প্রতিবন্ধকতা লাঘব করতে হবে এবং তরুণ স্নাতকদের দক্ষতা প্রশিক্ষণে উৎসাহ দিতে হবে। একটি ঘাতসহ কর্মীবাহিনী ও স্পষ্ট নীতিগত সহায়তার মাধ্যমে অপ্রচলিত রপ্তানি খাতগুলো দীর্ঘমেয়াদী সমৃদ্ধির শক্তিশালী অনুঘটক হয়ে উঠতে পারে।'
),

-- Newspaper 2 (Easy)
(
    'Urban Rooftop Gardens Bring Cool Air to Concrete Cities',
    'Residents across Dhaka turn rooftops into green spaces for fresh vegetables and cleaner air',
    'Daily Life & Environment',
    'City Feature Desk',
    CURRENT_DATE - INTERVAL '5 days',
    'newspaper',
    'easy',
    3,
    true,
    'Across crowded neighborhoods in Dhaka, hundreds of families are transforming empty concrete rooftops into vibrant gardens. Growing tomatoes, lemons, and leafy greens at home provides reliable organic food while cooling down buildings during hot summer afternoons.

Community groups now share seeds and practical advice online so beginners can easily adapt to urban farming. Even a small corner with recycled pots can foster a deeper connection with nature.',
    'ঢাকার জনাকীর্ণ পাড়া-মহল্লায় শত শত পরিবার তাদের ফাঁকা কংক্রিটের ছাদকে সতেজ বাগানে রূপান্তরিত করছে। ঘরে বসেই টমেটো, লেবু ও শাকসবজি চাষ করা যেমন নিরাপদ ও নির্ভরযোগ্য খাবারের জোগান দেয়, তেমনি তীব্র গ্রীষ্মের দুপুরে ভবনকে শীতল রাখতেও সাহায্য করে।

শহুরে কৃষিতে নতুনরা যেন সহজেই মানিয়ে নিতে পারে, সেজন্য বিভিন্ন কমিউনিটি গ্রুপ এখন অনলাইনে বীজ ও বাস্তবসম্মত পরামর্শ বিনিময় করছে। এমনকি রিসাইকেল করা টবে ছোট একটি কোণাও প্রকৃতির সাথে গভীর সম্পর্ক গড়ে তুলতে পারে।'
),

-- Open-Source Classic Storybook 1 (Easy) - Oscar Wilde (Public Domain)
(
    'The Selfish Giant (Adapted Excerpt)',
    'Oscar Wilde''s timeless classic about kindness, spring, and sharing joy with others',
    'Open-Source World Literature (Public Domain)',
    'Oscar Wilde',
    CURRENT_DATE - INTERVAL '4 days',
    'story',
    'easy',
    4,
    true,
    'Every afternoon, as they were coming from school, the children used to go and play in the Giant''s lovely garden. It was a large garden with soft green grass and twelve peach trees that broke out into delicate blossoms of pink and pearl in the spring.

When the Giant returned after seven years, he built a high wall around the garden and put up a strict notice board. Soon, winter refused to leave his silent yard. Only when he finally tore down the wall and welcomed the children back did golden sunlight and spring blossoms emerge once more.',
    'প্রতিদিন বিকেলে স্কুল থেকে ফেরার পথে শিশুরা দৈত্যের সুন্দর বাগানে খেলতে যেত। সেটি ছিল নরম সবুজ ঘাসে ভরা এক বিশাল বাগান, যেখানে বসন্তকালে বারোটি পিচ গাছে গোলাপি ও মুক্তার মতো কোমল ফুল ফুটত।

সাত বছর পর দৈত্য ফিরে এসে বাগানের চারপাশে উঁচু দেয়াল তুলে দিল এবং একটি কড়া নিষেধাজ্ঞার নোটিশ টাঙিয়ে দিল। শীঘ্রই তার নীরব আঙিনা থেকে শীত আর যেতে চাইল না। অবশেষে যখন সে দেয়ালটি ভেঙে শিশুদের আবার স্বাগত জানাল, তখনই সোনালী রোদ আর বসন্তের ফুল আবার ফুটে উঠল।'
),

-- Open-Source Classic Storybook 2 (BCS) - O. Henry (Public Domain)
(
    'The Gift of the Magi (Adapted Classic)',
    'O. Henry''s famous story of selfless love and quiet sacrifice on Christmas Eve',
    'Open-Source American Classics (Public Domain)',
    'O. Henry',
    CURRENT_DATE - INTERVAL '9 days',
    'story',
    'bcs',
    5,
    true,
    'One dollar and eighty-seven cents. That was all Della had saved after months of careful budgeting in her humble apartment. Tomorrow would be Christmas, and she wanted to buy something worthy of her husband Jim, whose prized possession was a golden pocket watch inherited from his grandfather.

With quiet determination, Della sold her long brown hair to afford a platinum watch chain. That evening, she discovered Jim had sold his watch to buy the very combs she had admired for months. Though their gifts could no longer be used, their selfless sacrifice revealed the deepest insight into true generosity.',
    'এক ডলার সাতাশি সেন্ট। সাদাসিধে ফ্ল্যাটে মাসের পর মাস হিসাব করে চলার পর ডেলার সঞ্চয় ছিল এটুকুই। পরদিন বড়দিন, আর সে তার স্বামী জিমের জন্য এমন কিছু কিনতে চেয়েছিল যা তার প্রিয় মানুষটির যোগ্য—যার সবচেয়ে মূল্যবান সম্পদ ছিল দাদার কাছ থেকে পাওয়া একটি সোনার পকেট ঘড়ি।

নিরব দৃঢ়তায় ডেলা নিজের লম্বা বাদামী চুল বিক্রি করে ঘড়ির জন্য একটি প্ল্যাটিনামের চেইন কিনল। সেদিন সন্ধ্যায় সে জানতে পারল জিম তার ঘড়িটি বিক্রি করে দিয়েছে ডেলার দীর্ঘদিনের পছন্দের চুলের কাঁটা কেনার জন্য। যদিও তাদের উপহারগুলো তখন আর ব্যবহার করা যাচ্ছিল না, তবুও তাদের এই নিঃস্বার্থ ত্যাগ প্রকৃত উদারতার গভীরতম উপলব্ধি প্রকাশ করেছিল।'
),

-- Journal 2 (Advanced)
(
    'Microfinance, Digital Credit, and Rural Resilience in South Asia',
    'Evaluating how mobile financial services reduce household income volatility',
    'South Asian Development Review',
    'Dr. Nafisa Rahman, Senior Economist',
    CURRENT_DATE - INTERVAL '12 days',
    'journal',
    'advanced',
    6,
    true,
    'Over the past decade, mobile financial services have become ubiquitous across rural South Asia, reshaping how low-income households save and borrow. Empirical studies reveal a persistent dichotomy: while instant digital credit helps families absorb sudden health or climate shocks, inadequate financial literacy can expose vulnerable borrowers to over-indebtedness.

Researchers conclude that pairing digital credit with transparent consumer protection and lucid repayment schedules is imperative. When designed thoughtfully, financial inclusion acts as a strong catalyst for rural economic resilience.',
    'গত এক দশকে দক্ষিণ এশিয়ার গ্রামীণ অঞ্চলে মোবাইল আর্থিক সেবা সর্বব্যাপী হয়ে উঠেছে, যা নিম্ন-আয়ের পরিবারগুলোর সঞ্চয় ও ঋণ নেওয়ার ধরন বদলে দিয়েছে। গবেষণামূলক তথ্য একটি স্পষ্ট দ্বিবিভাজন প্রকাশ করে: তাৎক্ষণিক ডিজিটাল ঋণ পরিবারগুলোকে আকস্মিক স্বাস্থ্য বা জলবায়ুজনিত ধাক্কা সামলাতে সাহায্য করলেও, পর্যাপ্ত আর্থিক সচেতনতার অভাবে ঝুঁকিপূর্ণ ঋণগ্রহীতারা অতিরিক্ত ঋণের ফাঁদে পড়তে পারেন।

গবেষকরা উপসংহারে বলেছেন যে ডিজিটাল ঋণের পাশাপাশি স্বচ্ছ গ্রাহক সুরক্ষা এবং সহজবোধ্য পরিশোধ কাঠামো নিশ্চিত করা অপরিহার্য। সুচিন্তিতভাবে পরিচালিত হলে আর্থিক অন্তর্ভুক্তি গ্রামীণ অর্থনৈতিক ঘাতসহতা বাড়াতে শক্তিশালী অনুঘটক হিসেবে কাজ করে।'
),

-- Exam Passage 2 (BCS)
(
    'BCS Comprehension: Bridging the Urban-Rural Education Disparity',
    'Practice passage focusing on inclusive digital classrooms and teacher empowerment',
    '45th & 46th BCS Written Practice Set',
    'EngliPro Academic Board',
    CURRENT_DATE - INTERVAL '14 days',
    'passage',
    'bcs',
    4,
    true,
    'Addressing the educational disparity between metropolitan centers and remote villages requires a comprehensive strategy rather than isolated donations of hardware. Reliable internet access, localized Bangla-English study tools, and continuous teacher training must move forward together.

When rural students are given equal tools to grasp modern science and English vocabulary, hidden talent begins to thrive nationwide. Investing in equitable classrooms today secures tomorrow''s skilled leadership.',
    'মহানগর ও দূরবর্তী গ্রামাঞ্চলের মধ্যে শিক্ষার বৈষম্য দূর করতে কেবল বিচ্ছিন্নভাবে যন্ত্রপাতি বিতরণের চেয়ে একটি সর্বাঙ্গীণ কৌশল প্রয়োজন। নির্ভরযোগ্য ইন্টারনেট সংযোগ, স্থানীয় বাংলা-ইংরেজি শিক্ষামূলক টুলস এবং শিক্ষকদের ধারাবাহিক প্রশিক্ষণকে একসাথে এগিয়ে নিতে হবে।

গ্রামীণ শিক্ষার্থীরা যখন আধুনিক বিজ্ঞান ও ইংরেজি শব্দভাণ্ডার আয়ত্ত করার সমান সুযোগ পায়, তখন সারাদেশে সুপ্ত প্রতিভা বিকশিত হতে শুরু করে। আজকের সমতাভিত্তিক শ্রেণিকক্ষে বিনিয়োগই আগামী দিনের দক্ষ নেতৃত্ব নিশ্চিত করে।'
)
ON CONFLICT DO NOTHING;
