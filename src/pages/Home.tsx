import { Zap, TrendingUp, ChevronRight } from 'lucide-react'

// ── Sample data (replaced by real data in later steps) ────────────────────
const TODAY = new Date().toLocaleDateString('en-GB', {
  weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
})

const DEMO_ARTICLE = {
  title:   "Bangladesh's Digital Future",
  section: 'BCS Edition',
  readMin: 4,
  excerpt: "Bangladesh is rapidly emerging as one of South Asia's most dynamic digital economies…",
}

const DEMO_WORD = {
  word:    'Eloquent',
  phonetic:'/ˈeləkwənt/',
  pos:     'adjective',
  bangla:  'বাগ্মী, সুবক্তা',
  example: 'She gave an eloquent speech at the assembly.',
}

// ── Colour palette swatches (delete this section before launch) ───────────
const SWATCHES = [
  { name: 'bg',      color: '#1a1612', border: true },
  { name: 'surface', color: '#231e18', border: true },
  { name: 'raised',  color: '#2d2620', border: true },
  { name: 'accent',  color: '#c9933a' },
  { name: 'light',   color: '#e8b56a' },
  { name: 'success', color: '#4caf7d' },
  { name: 'error',   color: '#e05c5c' },
]

// ──────────────────────────────────────────────────────────────────────────
export default function Home() {
  return (
    <div className="max-w-lg mx-auto px-4 py-6 space-y-5 animate-fade-in">

      {/* ── Masthead ─────────────────────────────── */}
      <header className="text-center pt-2 pb-1">
        <h1 className="font-display text-4xl font-black text-ep-accent tracking-wide select-none">
          EngliPro
        </h1>
        <p className="text-ep-muted text-xs mt-1 font-ui">
          {TODAY} · BCS Edition
        </p>
        <div className="masthead-rule mt-3" />
      </header>

      {/* ── Today's article card ──────────────────── */}
      <section className="card p-5 animate-slide-up border-l-2 border-l-ep-accent">
        <p className="section-label mb-1">Today's Article</p>
        <h2 className="font-display text-xl text-ep-primary leading-snug mt-1">
          {DEMO_ARTICLE.title}
        </h2>
        <p className="text-ep-muted text-xs mt-1 font-ui">
          {DEMO_ARTICLE.section} · {DEMO_ARTICLE.readMin} min read
        </p>
        <p className="font-body text-ep-muted text-sm mt-3 leading-relaxed line-clamp-2">
          {DEMO_ARTICLE.excerpt}
        </p>
        <button className="btn-primary w-full mt-4">
          Start Reading <ChevronRight size={16} />
        </button>
      </section>

      {/* ── Daily words card ─────────────────────── */}
      <section className="card p-5">
        <div className="flex items-start gap-4">
          <div className="bg-ep-accent/10 p-3 rounded-lg shrink-0">
            <Zap size={22} className="text-ep-accent" strokeWidth={1.5} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="section-label mb-1">Daily Words</p>
            <p className="font-display text-lg text-ep-primary">0 / 10 learned today</p>
            <div className="progress-track mt-2">
              <div className="progress-fill" style={{ width: '0%' }} />
            </div>
          </div>
        </div>
        <button className="btn-ghost w-full mt-4">
          See Today's Words <ChevronRight size={16} />
        </button>
      </section>

      {/* ── Streak card ──────────────────────────── */}
      <section className="card p-5">
        <div className="flex items-center gap-4">
          <div className="bg-ep-accent/10 p-3 rounded-lg shrink-0">
            <TrendingUp size={22} className="text-ep-accent" strokeWidth={1.5} />
          </div>
          <div>
            <p className="section-label mb-1">Your Streak</p>
            <p className="font-display text-lg text-ep-primary">🔥 0 days — start today!</p>
          </div>
        </div>
      </section>

      {/* ── Sample word card (shows Bangla font) ─── */}
      <section className="card p-5">
        <p className="section-label mb-3">Sample Word Card · Bangla Font Check</p>
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-display text-2xl text-ep-primary">{DEMO_WORD.word}</p>
            <p className="text-ep-muted text-xs font-ui mt-0.5">{DEMO_WORD.phonetic}</p>
          </div>
          <span className="text-xs font-ui px-2 py-1 rounded-full bg-ep-accent/15 text-ep-accent shrink-0">
            {DEMO_WORD.pos}
          </span>
        </div>
        {/* Bangla text — this line verifies Noto Sans Bengali loaded correctly */}
        <p className="bn text-ep-accent text-base mt-2 leading-relaxed">
          {DEMO_WORD.bangla}
        </p>
        <p className="font-body text-ep-muted text-sm mt-2 italic leading-relaxed">
          "{DEMO_WORD.example}"
        </p>
        {/* Longer Bangla paragraph test */}
        <p className="bn text-ep-muted text-xs mt-3 leading-relaxed border-t pt-3" style={{ borderColor: 'var(--ep-border)' }}>
          বাংলা ফন্ট পরীক্ষা: আজকের শব্দ শিখুন এবং আপনার ইংরেজি দক্ষতা বাড়ান।
          BCS পরীক্ষার প্রস্তুতিতে EngliPro আপনার সেরা সঙ্গী।
        </p>
      </section>

      {/* ── Design token swatches (remove before launch) ── */}
      <section className="card p-4">
        <p className="section-label mb-3">Design Tokens ✓ (remove before launch)</p>
        <div className="flex gap-2 flex-wrap">
          {SWATCHES.map(s => (
            <div key={s.name} className="text-center">
              <div
                className="w-9 h-9 rounded-lg"
                style={{
                  background:  s.color,
                  border:      s.border ? '1px solid rgba(201,147,58,0.3)' : undefined,
                }}
              />
              <p className="text-ep-muted text-xs mt-1 font-ui">{s.name}</p>
            </div>
          ))}
        </div>

        {/* Font specimens */}
        <div className="mt-4 space-y-2 border-t pt-3" style={{ borderColor: 'var(--ep-border)' }}>
          <p className="font-display text-ep-primary text-lg">Playfair Display — headline font ✓</p>
          <p className="font-body text-ep-muted text-sm">System serif — article body font ✓</p>
          <p className="font-ui text-ep-muted text-sm">System sans — UI font ✓</p>
          <p className="bn text-ep-primary text-sm">নোটো সান্স বাংলা — Bangla font ✓</p>
        </div>
      </section>

    </div>
  )
}
