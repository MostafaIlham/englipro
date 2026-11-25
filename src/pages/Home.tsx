import { Zap, TrendingUp, ChevronRight, Volume2, BookOpen, CheckCircle2 } from 'lucide-react'
import Logo from '../components/Logo'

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

      {/* ── Official Top Header (Using EngliPro Logo) ────────────────────── */}
      <header className="flex items-center justify-between pt-1 pb-2">
        <div className="flex items-center gap-3">
          <Logo className="h-10 w-auto" />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#ECFDF5] text-[#0A5C46] border border-[#A7F3D0] font-ui flex items-center gap-1.5 shadow-sm">
            <span className="w-2 h-2 rounded-full bg-[#0A5C46] animate-pulse"></span>
            BCS ও সরকারি চাকরি
          </span>
        </div>
      </header>

      {/* ── Soft Hero Pill Badges (Apar's Classroom Modern Style) ─────────── */}
      <div className="flex items-center justify-center gap-2 flex-wrap py-1">
        <span className="pill-badge bg-emerald-50 text-emerald-800 border border-emerald-200">
          <span className="w-1.5 h-1.5 rounded-full bg-[#0A5C46]"></span>
          দৈনিক সম্পাদকীয় পত্রিকা
        </span>
        <span className="pill-badge bg-blue-50 text-blue-800 border border-blue-200">
          <span className="w-1.5 h-1.5 rounded-full bg-blue-600"></span>
          স্মার্ট শব্দভাণ্ডার
        </span>
        <span className="pill-badge bg-purple-50 text-purple-800 border border-purple-200">
          <span className="w-1.5 h-1.5 rounded-full bg-purple-600"></span>
          ডেইলি কুইজ ও প্র্যাকটিস
        </span>
      </div>

      {/* ── Feature 1: Today's Article (Soft Emerald Brand Card) ──────────── */}
      <div className="card-pastel-green relative overflow-hidden">
        {/* Soft header banner */}
        <div className="flex items-center justify-between mb-3">
          <span className="pill-badge bg-[#0A5C46] text-white font-bold">
            {DEMO_ARTICLE.edition}
          </span>
          <span className="text-xs font-semibold text-slate-500 font-ui">
            {TODAY}
          </span>
        </div>

        {/* Headline */}
        <h2 className="font-display text-2xl sm:text-3xl font-black text-[#0B2A22] leading-tight">
          {DEMO_ARTICLE.title}
        </h2>

        <p className="font-ui text-sm text-slate-600 font-medium mt-2">
          {DEMO_ARTICLE.subtitle}
        </p>

        <div className="flex items-center gap-2 text-xs text-slate-500 font-ui mt-3 pt-3 border-t border-emerald-200/80">
          <span className="font-medium">{DEMO_ARTICLE.author}</span>
          <span>•</span>
          <span>{DEMO_ARTICLE.readMin} মিনিট পঠন (4 min read)</span>
        </div>

        <p className="font-body text-[16px] text-slate-700 mt-3 leading-relaxed">
          {DEMO_ARTICLE.excerpt}
        </p>

        <button className="btn-primary w-full mt-5">
          <span>Start Reading · পড়া শুরু করুন</span>
          <ChevronRight size={18} />
        </button>
      </div>

      {/* ── Feature 2: Daily Target & Progress (Soft Blue Card) ───────────── */}
      <div className="card-pastel-blue">
        <div className="flex items-start gap-4">
          <div className="p-3 rounded-2xl bg-[#0A5C46] text-white shadow-md shadow-emerald-700/20 shrink-0">
            <Zap size={24} strokeWidth={2.4} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#0A5C46] font-ui">
                আজকের শব্দ লক্ষ্য (Daily Vocabulary)
              </span>
              <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 border border-emerald-200">
                ১০টি শব্দ
              </span>
            </div>

            <p className="font-display text-xl font-bold text-[#0B2A22] mt-1">
              ০ / ১০ <span className="text-sm font-normal text-slate-600 font-ui">শব্দ শেখা হয়েছে</span>
            </p>

            <div className="progress-track mt-3">
              <div className="progress-fill" style={{ width: '0%' }} />
            </div>
          </div>
        </div>

        <button className="btn-secondary w-full mt-4 text-[#0A5C46] border-emerald-300 hover:border-[#0A5C46]">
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
            <span className="text-xs font-bold uppercase tracking-wider text-amber-800 font-ui">
              ধারাবাহিকতা (Study Streak)
            </span>
            <p className="font-display text-lg sm:text-xl font-bold text-[#0B2A22] mt-0.5">
              🔥 ০ দিন <span className="text-xs font-normal text-slate-600 font-ui"> — আজ প্রথম দিন শুরু করুন!</span>
            </p>
          </div>
        </div>
        <div className="shrink-0">
          <span className="pill-badge bg-amber-100 text-amber-900 border border-amber-300 font-bold">
            প্রতিদিন রিভিশন
          </span>
        </div>
      </div>

      {/* ── Feature 4: Interactive Word Card (Soft Purple Card) ────────────── */}
      <div className="card-pastel-purple relative">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-bold uppercase tracking-wider text-purple-800 font-ui">
            শব্দ কার্ড নমুনা · Tap-to-Inspect Card
          </span>
          <span className="pill-badge bg-purple-100 text-purple-900 border border-purple-300 font-bold">
            BCS High Frequency
          </span>
        </div>

        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-3xl font-black text-[#0B2A22] tracking-tight">
              {DEMO_WORD.word}
            </h3>
            <p className="text-slate-500 text-sm font-ui mt-0.5 flex items-center gap-2">
              <span>{DEMO_WORD.phonetic}</span>
              <button 
                title="উচ্চারণ শুনুন" 
                className="p-1 rounded-lg bg-purple-100 text-purple-700 inline-flex items-center justify-center transition-colors hover:scale-105 active:scale-95"
              >
                <Volume2 size={16} />
              </button>
            </p>
          </div>
          <span className="px-3 py-1 text-xs font-bold rounded-full bg-[#0A5C46] text-white font-ui shadow-sm">
            {DEMO_WORD.pos}
          </span>
        </div>

        {/* Soft Bangla Meaning Box */}
        <div className="mt-3 p-3.5 rounded-2xl bg-white border border-purple-200 shadow-sm">
          <p className="text-xs font-bold text-[#0A5C46] font-ui mb-0.5">
            বাংলা অর্থ (Bangla Meaning):
          </p>
          <p className="bn font-bold text-[#0B2A22]">
            {DEMO_WORD.bangla}
          </p>
        </div>

        {/* Example Sentence */}
        <div className="mt-3.5 space-y-1">
          <p className="text-xs font-bold text-slate-500 uppercase tracking-wider font-ui">
            Example Sentence (বাক্যে প্রয়োগ):
          </p>
          <p className="font-body text-[16px] text-slate-700 leading-relaxed italic border-l-3 border-[#0A5C46] pl-3">
            "{DEMO_WORD.example}"
          </p>
        </div>

        {/* Synonyms */}
        <div className="mt-3.5 flex items-center gap-2 flex-wrap">
          <span className="text-xs font-bold text-slate-500 font-ui">Synonyms:</span>
          {DEMO_WORD.synonyms.map(s => (
            <span 
              key={s} 
              className="text-xs px-2.5 py-1 rounded-full bg-white text-purple-900 font-semibold font-ui border border-purple-200"
            >
              {s}
            </span>
          ))}
        </div>

        {/* Font test */}
        <div className="mt-4 pt-3.5 border-t border-purple-200">
          <p className="bn text-slate-700 leading-relaxed">
            <span className="font-bold text-[#0B2A22]">বাংলা ফন্ট যাচাই:</span> বিসিএস ও প্রতিযোগিতামূলক পরীক্ষার জন্য প্রতিদিন নিয়মিত ইংরেজি সম্পাদকীয় পড়া এবং অজানা শব্দগুলো সেভ করে রিভিশন দেওয়াই সাফল্যের সেরা উপায়।
          </p>
        </div>
      </div>

      {/* ── Soft Footer note ── */}
      <footer className="text-center py-4 text-xs text-slate-500 font-ui space-y-1">
        <p className="flex items-center justify-center gap-1 font-medium text-slate-700">
          <CheckCircle2 size={15} className="text-[#0A5C46]" />
          <span>EngliPro — আধুনিক ও সহজ উপায়ে ইংরেজি চর্চা</span>
        </p>
        <p className="text-[11px] text-slate-400">
          Newspaper Reader · Leitner Spaced Repetition · Smart Vocabulary
        </p>
      </footer>

    </div>
  )
}
