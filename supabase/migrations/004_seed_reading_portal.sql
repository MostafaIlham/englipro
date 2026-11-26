-- Add seed articles across multiple categories: Newspaper, Journal, Storybook, Exam Passage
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
) VALUES 
-- 1. Newspaper / Editorial
(
    'Green Energy Transition: Bangladesh’s Path to Sustainable Power',
    'Renewable energy integration in national grid accelerates as climate targets approach',
    'Dhaka Tribune Editorial',
    'Energy & Climate Bureau',
    CURRENT_DATE - INTERVAL '1 day',
    'newspaper',
    5,
    true,
    'Transitioning toward renewable energy is no longer an idealistic choice for Bangladesh; it is a pragmatic necessity. With dwindling domestic gas reserves and escalating international fuel prices, solar and wind power must form the bedrock of the country’s future industrial growth. Policy makers are striving to mitigate bureaucratic bottlenecks to attract foreign direct investment in mega solar parks.',
    'নবায়নযোগ্য শক্তির দিকে রূপান্তর বাংলাদেশের জন্য আর কোনো আদর্শিক পছন্দ নয়; এটি এখন এক বাস্তবসম্মত প্রয়োজনীয়তা। অভ্যন্তরীণ গ্যাস মজুদের ঘাটতি এবং আন্তর্জাতিক জ্বালানির দাম বৃদ্ধির প্রেক্ষাপটে সৌর ও বায়ুশক্তিকে দেশের ভবিষ্যৎ শিল্প প্রবৃদ্ধির ভিত্তি হতে হবে। মেগা সোলার পার্কে সরাসরি বিদেশি বিনিয়োগ আকৃষ্ট করতে নীতি নির্ধারকরা আমলাতান্ত্রিক জটিলতা নিরসনে কাজ করছেন।'
),

-- 2. Storybook / Short Story
(
    'The Tenacious Old Fisherman of the Sundarbans',
    'An inspiring tale of perseverance against nature’s fiercest tides',
    'English Classics Adapted for Learners',
    'Literary Heritage Series',
    CURRENT_DATE - INTERVAL '3 days',
    'story',
    4,
    true,
    'Kashem was an old and tenacious fisherman who had navigated the winding channels of the Sundarbans for half a century. Even when younger men abandoned their nets during torrential monsoons, Kashem remained steadfast. "The river teaches patience before it rewards diligence," he would tell his grandson under the gentle amber glow of the evening lantern.',
    'কাশেম ছিলেন একজন বয়োজ্যেষ্ঠ ও দৃঢ়প্রতিজ্ঞ জেলে, যিনি অর্ধশতাব্দী ধরে সুন্দরবনের আঁকাবাঁকা খাঁড়িপথ বেয়ে চলেছেন। যখন তরুণরা প্রবল বর্ষার মুখে জাল গুটিয়ে ফিরত, কাশেম তখনও অবিচল থাকতেন। সান্ধ্য লণ্ঠনের ম্লান সোনালী আলোয় তিনি নাতিকে বলতেন, "নদী অধ্যবসায়ের পুরস্কার দেওয়ার আগে ধৈর্য্যের শিক্ষা দেয়।"'
),

-- 3. Academic Journal / Research
(
    'Fiscal Policy and Inflation Dynamics in South Asia: A Macroeconomic Review',
    'Comparative monetary interventions across developing economies in 2026',
    'Bangladesh Economic Journal',
    'Dr. Farhan Chowdhury, Research Fellow',
    CURRENT_DATE - INTERVAL '7 days',
    'journal',
    6,
    true,
    'Macroeconomic stability in developing South Asian economies hinges upon synchronized monetary and fiscal interventions. A meticulous scrutiny of recent fiscal metrics reveals that supply-side disruptions, rather than excessive domestic credit expansion, have predominantly fueled inflationary pressures. Central banks must acquire greater operational autonomy to deploy targeted interest rate benchmarks.',
    'দক্ষিণ এশিয়ার উন্নয়নশীল অর্থনীতিগুলোতে সামষ্টিক অর্থনৈতিক স্থিতিশীলতা নির্ভর করে সুসমন্বিত আর্থিক ও রাজস্ব ব্যবস্থার ওপর। সাম্প্রতিক আর্থিক সূচকগুলোর একটি সূক্ষ্ম পর্যবেক্ষণ প্রকাশ করে যে, অতিরিক্ত অভ্যন্তরীণ ঋণ বৃদ্ধির চেয়ে সরবরাহ ব্যবস্থার বিঘ্নই মূলত মুদ্রাস্ফীতিকে প্রভাবিত করেছে। কার্যকর সুদের হার বাস্তবায়ন করতে কেন্দ্রীয় ব্যাংকগুলোকে আরও বেশি স্বায়ত্তশাসন অর্জন করতে হবে।'
),

-- 4. Exam Passage (BCS Comprehension Practice)
(
    'BCS Written Passage: The Role of Ethics in Civil Bureaucracy',
    'Model passage for English translation and comprehension practice',
    '44th & 45th BCS Syllabus Reference',
    'Public Service Commission Guidelines',
    CURRENT_DATE - INTERVAL '10 days',
    'passage',
    4,
    true,
    'Ethical governance is the cardinal pillar of an accountable civil service. A civil servant must remain benevolent toward marginalized communities while exhibiting unyielding integrity in administrative decisions. Eloquent rhetoric alone cannot substitute for candid accountability and transparent public resource management.',
    'নৈতিক সুশাসন হলো একটি জবাবদিহিতামূলক সিভিল সার্ভিসের মূল ভিত্তি। প্রশাসনিক সিদ্ধান্তে আপসহীন সততা প্রদর্শনের পাশাপাশি একজন সরকারি কর্মকর্তাকে প্রান্তিক জনগোষ্ঠীর প্রতি সর্বদা পরোপকারী ও সহানুভূতিশীল হতে হবে। কেবল প্রাঞ্জল বাকপটুতা কখনোই অকপট জবাবদিহিতা ও স্বচ্ছ সরকারি সম্পদ ব্যবস্থাপনার বিকল্প হতে পারে না।'
)
ON CONFLICT DO NOTHING;
