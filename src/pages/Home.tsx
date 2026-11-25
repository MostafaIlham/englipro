import { Zap, TrendingUp, ChevronRight, Volume2, BookOpen, GraduationCap, CheckCircle2 } from 'lucide-react'
import ThemeToggle from '../components/ThemeToggle'

const TODAY = new Date().toLocaleDateString('en-GB', {
  weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
})

const DEMO_ARTICLE = {
  title:   "Bangladesh's Digital Transformation & Global Competitiveness",
  subtitle: "How linguistic agility in English opens doors for BCS and international careers",
  edition: "আজকের বিশেষ সম্পাদকীয়",
  readMin: 4,
  author:  "Academic Feature Desk",
  excerpt: "In an era of rapid technological convergence, linguistic agility in English paired with analytical skills has become the cornerstone for public service and competitive examinations...",
}

const DEMO_WORD = {
  word:    'Eloquent',
  phonetic:'/ˈel.ə.kwənt/',
  pos:     'adjective',
  bangla:  'বাগ্মী, প্রাঞ্জল ও সুবক্তা',
  example: 'An eloquent speaker easily commands the attention of an examination board.',
  synonyms: ['articulate', 'expressive', 'fluent'],
}

export default function Home() {
  return (
    <div className="max-w-xl mx-auto px-4 py-5 space-y-5 animate-fade-in">

      {/* ── Top App Bar ── */}
      <header className="flex items-center justify-between pt-1 pb-2">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 to-sky-400 flex items-center justify-center text-white shadow-md shadow-blue-500/20 shrink-0">
            <GraduationCap size={22} strokeWidth={2.3} />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="font-display text-2xl font-black text-ep-primary tracking-tight">
                Engli<span className="text-blue-600 dark:text-sky-400">Pro</span>
              </h1>
              <span className="text-[10px] bg-blue-100 dark:bg-blue-900/60 text-blue-700 dark:text-sky-300 font-bold px-1.5 py-0.5 rounded-full font-ui">
                BCS PRO
              </span>
            </div>
            <p className="text-[11px] text-ep-muted font-ui">
              ইংরেজি শিক্ষার আধুনিক প্ল্যাটফর্ম
            </p>
          </div>
        </div>

        {/* Theme Switcher */}
        <ThemeToggle />
      </header>

      {/* ── Soft Hero Pill Tags ── */}
      <div className="flex items-center justify-center gap-2 flex-wrap py-1">
        <span className="pill-badge bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:border-emerald-700 dark:text-emerald-300">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
          বিসিএস ও সরকারি চাকরি প্রস্তুতি
        </span>
        <span className="pill-badge bg-blue-50 text-blue-800 border border-blue-200 dark:bg-blue-950/60 dark:border-blue-700 dark:text-blue-300">
          <span className="w-1.5 h-1.5 rounded-full bg-blue-500"></span>
          দৈনিক সম্পাদকীয় পত্রিকা
        </span>
        <span className="pill-badge bg-purple-50 text-purple-800 border border-purple-200 dark:bg-purple-950/60 dark:border-purple-700 dark:text-purple-300">
          <span className="w-1.5 h-1.5 rounded-full bg-purple-500"></span>
          স্মার্ট শব্দভাণ্ডার
        </span>
      </div>

      {/* ── Feature 1: Today's Article (Soft Blue Card) ──────────────────── */}
      <div className="card-pastel-blue relative overflow-hidden">
        {/* Soft header banner */}
        <div className="flex items-center justify-between mb-3">
          <span className="pill-badge bg-blue-600 dark:bg-blue-500 text-white font-bold">
            {DEMO_ARTICLE.edition}
          </span>
          <span className="text-xs font-semibold text-ep-muted font-ui">
            {TODAY}
          </span>
        </div>

        {/* Headline: Uses text-ep-primary so it's PURE WHITE in dark mode! */}
        <h2 className="font-display text-2xl sm:text-3xl font-black text-ep-primary leading-tight">
          {DEMO_ARTICLE.title}
        </h2>

        <p className="font-ui text-sm text-ep-secondary font-medium mt-2">
          {DEMO_ARTICLE.subtitle}
        </p>

        <div className="flex items-center gap-2 text-xs text-ep-muted font-ui mt-3 pt-3 border-t border-blue-200/70 dark:border-blue-900/70">
          <span>{DEMO_ARTICLE.author}</span>
          <span>•</span>
          <span>{DEMO_ARTICLE.readMin} মিনিট পঠন (4 min read)</span>
        </div>

        <p className="font-body text-[16px] text-ep-secondary mt-3 leading-relaxed">
          {DEMO_ARTICLE.excerpt}
        </p>

        <button className="btn-primary w-full mt-5">
          <span>Start Reading · পড়া শুরু করুন</span>
          <ChevronRight size={18} />
        </button>
      </div>

      {/* ── Feature 2: Daily Target & Progress (Soft Green Card) ──────────── */}
      <div className="card-pastel-green">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-2xl bg-emerald-500 text-white shadow-md shadow-emerald-500/20 shrink-0">
            <Zap size={24} strokeWidth={2.4} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 font-ui">
                আজকের শব্দ লক্ষ্য (Daily Vocabulary)
              </span>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900 text-emerald-900 dark:text-emerald-100">
                ১০টি শব্দ
              </span>
            </div>

            <p className="font-display text-xl font-bold text-ep-primary mt-1">
              ০ / ১০ <span className="text-sm font-normal text-ep-muted font-ui">শব্দ শেখা হয়েছে</span>
            </p>

            <div className="progress-track mt-3 bg-emerald-100 dark:bg-emerald-950/80">
              <div className="progress-fill bg-emerald-600 dark:bg-emerald-400" style={{ width: '0%' }} />
            </div>
          </div>
        </div>

        <button className="btn-secondary w-full mt-4 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700 hover:border-emerald-500">
          <BookOpen size={17} />
          <span className="font-semibold">See Today's Words · আজকের শব্দগুলো দেখুন</span>
          <ChevronRight size={16} />
        </button>
      </div>

      {/* ── Feature 3: Consistency Streak (Soft Amber Card) ───────────────── */}
      <div className="card-pastel-amber flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="p-3 rounded-2xl bg-amber-500 text-white shadow-md shadow-amber-500/20 shrink-0">
            <TrendingUp size={24} strokeWidth={2.4} />
          </div>
          <div>
            <span className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 font-ui">
              ধারাবাহিকতা (Study Streak)
            </span>
            <p className="font-display text-lg sm:text-xl font-bold text-ep-primary mt-0.5">
              🔥 ০ দিন <span className="text-xs font-normal text-ep-muted font-ui"> — আজ প্রথম দিন শুরু করুন!</span>
            </p>
          </div>
        </div>
        <div className="shrink-0">
          <span className="pill-badge bg-amber-100 dark:bg-amber-900 text-amber-900 dark:text-amber-100 font-bold">
            প্রতিদিন রিভিশন
          </span>
        </div>
      </div>

      {/* ── Feature 4: Interactive Word Card (Soft Purple Card) ────────────── */}
      <div className="card-pastel-purple relative">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-bold uppercase tracking-wider text-purple-800 dark:text-purple-300 font-ui">
            শব্দ কার্ড নমুনা · Tap-to-Inspect Card
          </span>
          <span className="pill-badge bg-purple-100 dark:bg-purple-900 text-purple-900 dark:text-purple-100 font-bold">
            BCS High Frequency
          </span>
        </div>

        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-3xl font-black text-ep-primary tracking-tight">
              {DEMO_WORD.word}
            </h3>
            <p className="text-ep-muted text-sm font-ui mt-0.5 flex items-center gap-2">
              <span>{DEMO_WORD.phonetic}</span>
              <button 
                title="উচ্চারণ শুনুন" 
                className="p-1 rounded-lg bg-purple-100 dark:bg-purple-900 text-purple-700 dark:text-purple-300 inline-flex items-center justify-center transition-colors hover:scale-105 active:scale-95"
              >
                <Volume2 size={16} />
              </button>
            </p>
          </div>
          <span className="px-3 py-1 text-xs font-bold rounded-full bg-purple-600 dark:bg-purple-500 text-white font-ui shadow-sm shadow-purple-600/20">
            {DEMO_WORD.pos}
          </span>
        </div>

        {/* Soft Bangla Meaning Box */}
        <div 
          className="mt-3 p-3.5 rounded-2xl border shadow-sm"
          style={{
            backgroundColor: 'var(--card-inner-box)',
            borderColor:     'var(--card-inner-border)',
          }}
        >
          <p className="text-xs font-bold text-purple-600 dark:text-purple-400 font-ui mb-0.5">
            বাংলা অর্থ (Bangla Meaning):
          </p>
          <p className="bn font-bold text-ep-primary">
            {DEMO_WORD.bangla}
          </p>
        </div>

        {/* Example Sentence */}
        <div className="mt-3.5 space-y-1">
          <p className="text-xs font-bold text-ep-muted uppercase tracking-wider font-ui">
            Example Sentence (বাক্যে প্রয়োগ):
          </p>
          <p className="font-body text-[16px] text-ep-secondary leading-relaxed italic border-l-3 border-purple-500 pl-3">
            "{DEMO_WORD.example}"
          </p>
        </div>

        {/* Synonyms */}
        <div className="mt-3.5 flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-ep-muted font-ui">Synonyms:</span>
          {DEMO_WORD.synonyms.map(s => (
            <span 
              key={s} 
              className="text-xs px-2.5 py-1 rounded-full text-purple-800 dark:text-purple-200 font-semibold font-ui border"
              style={{
                backgroundColor: 'var(--card-inner-box)',
                borderColor:     'var(--card-inner-border)',
              }}
            >
              {s}
            </span>
          ))}
        </div>

        {/* Font test */}
        <div className="mt-4 pt-3.5 border-t border-purple-200/70 dark:border-purple-800/60">
          <p className="bn text-ep-secondary leading-relaxed">
            <span className="font-bold text-ep-primary">বাংলা ফন্ট যাচাই:</span> বিসিএস ও প্রতিযোগিতামূলক পরীক্ষার জন্য প্রতিদিন নিয়মিত ইংরেজি সম্পাদকীয় পড়া এবং অজানা শব্দগুলো সেভ করে রিভিশন দেওয়াই সাফল্যের সেরা উপায়।
          </p>
        </div>
      </div>

      {/* ── Soft Footer note ── */}
      <footer className="text-center py-4 text-xs text-ep-muted font-ui space-y-1">
        <p className="flex items-center justify-center gap-1 font-medium">
          <CheckCircle2 size={15} className="text-emerald-500" />
          <span>EngliPro — আধুনিক ও সহজ উপায়ে ইংরেজি চর্চা</span>
        </p>
        <p className="text-[11px] opacity-75">
          Newspaper Reader · Leitner Spaced Repetition · Smart Vocabulary
        </p>
      </footer>

    </div>
  )
}
