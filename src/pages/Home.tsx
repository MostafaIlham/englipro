import { Zap, TrendingUp, ChevronRight, Volume2, BookOpen, Sparkles } from 'lucide-react'
import ThemeToggle from '../components/ThemeToggle'

const TODAY = new Date().toLocaleDateString('en-GB', {
  weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
})

const DEMO_ARTICLE = {
  title:   "Bangladesh's Digital Transformation & Global Competitiveness",
  subtitle: "How emerging tech literacy is reshaping employment horizons for youth",
  edition: "BCS & Career Edition · Vol. 24",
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

      {/* ── Newspaper Masthead ─────────────────────────────── */}
      <header className="pt-2 pb-2">
        <div className="flex items-center justify-between pb-2">
          <div className="flex items-center gap-2 text-xs font-ui tracking-wide text-ep-muted">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
            <span>BCS & Job Prep Daily</span>
          </div>
          {/* Theme switcher */}
          <ThemeToggle />
        </div>

        {/* Paper Header Title */}
        <div className="text-center py-2">
          <h1 className="font-display text-4xl sm:text-5xl font-black tracking-tight text-ep-primary select-none">
            EngliPro
          </h1>
          <p className="font-ui text-xs text-ep-muted tracking-widest uppercase mt-1">
            The Daily Reader for English Mastery · ইংরেজি অনুশীলন পত্রিকা
          </p>
          <div className="flex items-center justify-center gap-2 text-xs text-ep-secondary font-ui mt-1.5">
            <span>{TODAY}</span>
            <span>•</span>
            <span className="font-semibold text-ep-accent">ঢাকা সংস্করণ</span>
          </div>
        </div>

        <div className="masthead-rule mt-2" />
      </header>

      {/* ── Today's Article Feature Card (Newspaper Style) ──── */}
      <article className="card p-5 sm:p-6 border-t-4 border-t-ep-accent">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="section-label">Editorial of the Day · আজকের সম্পাদকীয়</span>
          <span className="tag">BCS Prelim & Written</span>
        </div>

        <h2 className="font-display text-2xl sm:text-3xl font-bold text-ep-primary leading-tight mt-1">
          {DEMO_ARTICLE.title}
        </h2>
        
        <p className="font-display italic text-sm text-ep-secondary mt-1">
          {DEMO_ARTICLE.subtitle}
        </p>

        <div className="flex items-center gap-2 text-xs text-ep-muted font-ui mt-2 pb-3 border-b border-ep-border">
          <span>{DEMO_ARTICLE.author}</span>
          <span>•</span>
          <span>{DEMO_ARTICLE.readMin} মিনিট পঠন (4 min read)</span>
        </div>

        <p className="font-body text-base sm:text-[17px] text-ep-secondary mt-3.5 leading-relaxed">
          {DEMO_ARTICLE.excerpt}
        </p>

        <button className="btn-primary w-full mt-5">
          <span>Start Reading · পড়া শুরু করুন</span>
          <ChevronRight size={18} />
        </button>
      </article>

      {/* ── Daily Vocabulary Progress ──────────────────────── */}
      <section className="card p-5">
        <div className="flex items-start gap-3.5">
          <div className="p-2.5 rounded-xl bg-ep-accent-subtle text-ep-accent shrink-0 mt-0.5">
            <Zap size={24} strokeWidth={2} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between">
              <span className="section-label">Daily Vocabulary Target</span>
              <span className="text-xs font-semibold font-ui text-ep-accent">লক্ষ্য: ১০টি শব্দ</span>
            </div>
            
            <p className="font-display text-xl font-bold text-ep-primary mt-1">
              0 <span className="text-sm font-normal text-ep-muted">/ 10 words learned today</span>
            </p>
            
            {/* Progress track */}
            <div className="progress-track mt-2.5">
              <div className="progress-fill" style={{ width: '0%' }} />
            </div>
          </div>
        </div>

        <button className="btn-ghost w-full mt-4">
          <BookOpen size={17} className="text-ep-accent" />
          <span>See Today's Words · আজকের শব্দগুলো দেখুন</span>
          <ChevronRight size={16} />
        </button>
      </section>

      {/* ── Active Streak Card ────────────────────────────── */}
      <section className="card p-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="p-2.5 rounded-xl bg-amber-500/10 text-amber-500 shrink-0">
            <TrendingUp size={24} strokeWidth={2} />
          </div>
          <div>
            <span className="section-label">Consistency Streak · ধারাবাহিকতা</span>
            <p className="font-display text-lg sm:text-xl font-bold text-ep-primary mt-0.5">
              🔥 0 Days <span className="text-xs font-normal text-ep-muted font-ui"> — আজ প্রথম দিন শুরু করুন!</span>
            </p>
          </div>
        </div>
        <div className="text-right shrink-0">
          <span className="tag text-xs font-medium">Daily Goal</span>
        </div>
      </section>

      {/* ── Interactive Word Card Prototype (Bangla & Font Check) ─ */}
      <section className="card p-5 sm:p-6 relative overflow-hidden">
        <div className="flex items-center justify-between mb-3">
          <span className="section-label">Tap-to-Inspect Card · শব্দ কার্ড নমুনা</span>
          <span className="tag">BCS High Frequency</span>
        </div>

        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-display text-3xl font-bold text-ep-primary tracking-tight">
              {DEMO_WORD.word}
            </h3>
            <p className="text-ep-muted text-sm font-ui mt-0.5 flex items-center gap-2">
              <span>{DEMO_WORD.phonetic}</span>
              <button 
                title="Listen Pronunciation" 
                className="p-1 rounded hover:bg-ep-accent-subtle text-ep-accent inline-flex items-center justify-center transition-colors"
              >
                <Volume2 size={16} />
              </button>
            </p>
          </div>
          <span className="px-2.5 py-1 text-xs font-semibold rounded-md border border-ep-border text-ep-secondary font-ui">
            {DEMO_WORD.pos}
          </span>
        </div>

        {/* High-visibility Bangla Translation (18px, comfortable reading) */}
        <div className="mt-3 p-3 rounded-lg bg-ep-accent-subtle border border-ep-border/60">
          <p className="text-xs font-medium text-ep-muted font-ui mb-0.5">বাংলা অর্থ (Bangla Meaning):</p>
          <p className="bn font-semibold text-ep-primary">
            {DEMO_WORD.bangla}
          </p>
        </div>

        {/* Example Sentence with highlighted English */}
        <div className="mt-3.5 space-y-1">
          <p className="text-xs font-semibold text-ep-muted uppercase tracking-wider font-ui">Example Sentence:</p>
          <p className="font-body text-[16.5px] text-ep-secondary leading-relaxed italic border-l-2 border-ep-accent pl-3">
            "{DEMO_WORD.example}"
          </p>
        </div>

        {/* Synonyms */}
        <div className="mt-3.5 flex items-center gap-2 flex-wrap">
          <span className="text-xs font-semibold text-ep-muted font-ui">Synonyms:</span>
          {DEMO_WORD.synonyms.map(s => (
            <span key={s} className="text-xs px-2 py-0.5 rounded bg-ep-raised text-ep-secondary font-ui">
              {s}
            </span>
          ))}
        </div>

        {/* Font rendering validation paragraph */}
        <div className="mt-4 pt-3.5 border-t border-ep-border">
          <p className="bn text-ep-secondary leading-relaxed">
            <span className="font-semibold text-ep-primary">বাংলা ফন্ট যাচাই:</span> বিসিএস ও যেকোনো প্রতিযোগিতামূলক চাকরির জন্য সঠিক শব্দভাণ্ডার আয়ত্ত করা অত্যন্ত জরুরি। নিয়মিত পত্রিকা পাঠ ও রিভিশনের মাধ্যমে ইংরেজিভীতি কাটিয়ে উঠুন।
          </p>
        </div>
      </section>

      {/* ── Educational Platform Note ──────────────────────── */}
      <footer className="text-center py-4 text-xs text-ep-muted font-ui space-y-1">
        <p className="flex items-center justify-center gap-1">
          <Sparkles size={14} className="text-ep-accent" />
          <span>EngliPro — Built for Bangladeshi Exam Candidates</span>
        </p>
        <p className="text-[11px] opacity-75">
          Newspaper Reader · Spaced Repetition · Bangla Vocabulary Bank
        </p>
      </footer>

    </div>
  )
}
