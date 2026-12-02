import { useState, useEffect, useCallback, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  ChevronRight,
  Volume2,
  BookOpen,
  LogIn,
  LogOut,
  User,
  Newspaper,
  GraduationCap,
  BookText,
  Circle,
  Eye,
  Plus,
  ChevronUp,
  Flame,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import type { Article, DictionaryWord } from '../types'
import { useDailySummary } from '../hooks/useDailySummary'
import { recordStreakIfEligible } from '../lib/streak'
import WordPopup from '../components/WordPopup'
import { ProgressRing } from '../components/ui/ProgressRing'
import { Skeleton } from '../components/ui/Skeleton'
import AdminArticlesTab from './admin/AdminArticlesTab'
import AdminBookTab from './admin/AdminBookTab'

const TODAY = new Date().toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

function upgradeCoverUrl(url?: string | null): string | undefined {
  if (!url) return undefined
  if (url.includes('ichef.bbci.co.uk')) {
    return url.replace(/\/(240|320|400|480)\//, '/976/')
  }
  // Keep i.guim.co.uk URLs untouched because they carry a signed `s=` query param
  return url
}

function HeroLevelBadge({ level }: { level?: string | null }) {
  if (!level) return null
  const label =
    level === 'easy'
      ? 'Easy'
      : level === 'bcs'
        ? 'BCS'
        : level === 'advanced'
          ? 'Advanced'
          : level
  return (
    <span className="bg-nav/55 backdrop-blur-md text-white border border-white/15 text-xs font-medium px-3 py-1 rounded-full">
      {label}
    </span>
  )
}

// Category definitions for the "কী পড়তে চান?" section
const READING_CATS = [
  {
    id: 'newspaper',
    label: 'পত্রিকা ও সম্পাদকীয়',
    desc: 'দৈনিক সম্পাদকীয় ও বিশ্লেষণ — BCS ও পেশাদার ইংরেজির জন্য',
    icon: Newspaper,
    iconBg: 'bg-[#E8F5EE]',
    iconColor: 'text-[#08543F]',
    sections: ['newspaper', 'editorial', 'front_page'],
  },
  {
    id: 'story',
    label: 'ইংরেজি গল্পের বই',
    desc: 'ক্লাসিক ও মোটিভেশনাল গল্প — সহজ ইংরেজিতে পড়ার অভ্যাস',
    icon: BookOpen,
    iconBg: 'bg-[#F3F4F6]',
    iconColor: 'text-[#11231D]',
    sections: ['story'],
  },
  {
    id: 'journal',
    label: 'জার্নাল ও আর্টিকেল',
    desc: 'গবেষণামূলক ও বিশ্লেষণধর্মী লেখা — উচ্চতর ইংরেজি দক্ষতা',
    icon: GraduationCap,
    iconBg: 'bg-[#F3F4F6]',
    iconColor: 'text-[#11231D]',
    sections: ['journal'],
  },
  {
    id: 'passage',
    label: 'বিসিএস ও পরীক্ষার প্যাসেজ',
    desc: 'BCS লিখিত ও অনুবাদ অনুশীলনের কিউরেটেড প্যাসেজ',
    icon: BookText,
    iconBg: 'bg-[#FFF5D6]',
    iconColor: 'text-[#92580A]',
    sections: ['passage'],
  },
]

export default function Home() {
  const { user, profile, isAdmin, setViewerMode, signOut } = useAuth()
  const {
    goal,
    learnedToday,
    dueReviewsCount,
    streak,
    doneToday,
    loading: summaryLoading,
    refresh: refreshSummary,
  } = useDailySummary()

  const [article, setArticle] = useState<Article | null>(null)
  const [articleLoading, setArticleLoading] = useState(true)
  const [scrolled, setScrolled] = useState(false)
  const [featuredWord, setFeaturedWord] = useState<DictionaryWord | null>(null)
  const [catCounts, setCatCounts] = useState<Record<string, number>>({})
  const [wotdPopupOpen, setWotdPopupOpen] = useState(false)
  const [wotdContextSentence, setWotdContextSentence] = useState<string | null>(null)
  const streakSyncRef = useRef(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!user || summaryLoading || !doneToday || streak !== 0 || streakSyncRef.current) return
    streakSyncRef.current = true
    void recordStreakIfEligible(user.id).then(updatedStreak => {
      if (updatedStreak !== null) {
        void refreshSummary()
      }
    })
  }, [user, summaryLoading, doneToday, streak, refreshSummary])

  // Inline Admin Quick-Add state
  const [showAdminUploader, setShowAdminUploader] = useState(false)
  const [adminUploadMode, setAdminUploadMode] = useState<'article' | 'book'>('article')

  const loadHomeData = useCallback(async () => {
    try {
      const { data: artData } = await supabase
        .from('articles')
        .select('*')
        .eq('is_published', true)
        .neq('section', 'story')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (artData) setArticle(artData as Article)

      const todayStr = new Date().toISOString().split('T')[0]
      const { data: wotdToday } = await supabase
        .from('word_of_the_day')
        .select('note, word:dictionary(*)')
        .eq('wotd_date', todayStr)
        .maybeSingle()

      let wotdRow: any = wotdToday
      if (!wotdRow) {
        const { data: wotdLatest } = await supabase
          .from('word_of_the_day')
          .select('note, word:dictionary(*)')
          .order('wotd_date', { ascending: false })
          .limit(1)
          .maybeSingle()
        wotdRow = wotdLatest
      }

      if (wotdRow?.word) {
        const w = Array.isArray(wotdRow.word) ? wotdRow.word[0] : wotdRow.word
        if (w) {
          const dictWord = w as DictionaryWord
          setFeaturedWord(dictWord)
          setWotdContextSentence(dictWord.example_en || null)
        } else {
          setWotdContextSentence(null)
        }
      } else {
        setWotdContextSentence(null)
        const { data: dictData } = await supabase
          .from('dictionary')
          .select('*')
          .limit(1)
          .maybeSingle()
        if (dictData) setFeaturedWord(dictData as DictionaryWord)
      }

      const { data: allArts } = await supabase
        .from('articles')
        .select('id, section, source')
        .eq('is_published', true)

      if (allArts) {
        const counts: Record<string, number> = {}
        const seenStoryBooks = new Set<string>()
        allArts.forEach((a: any) => {
          const sec = a.section?.toLowerCase() || 'newspaper'
          if (sec === 'story') {
            const bookKey = (a.source || a.id).trim().toLowerCase()
            if (seenStoryBooks.has(bookKey)) return
            seenStoryBooks.add(bookKey)
            counts.story = (counts.story || 0) + 1
          } else {
            counts[sec] = (counts[sec] || 0) + 1
          }
        })
        setCatCounts(counts)
      }
    } catch (err) {
      console.error('Error fetching live data:', err)
    } finally {
      setArticleLoading(false)
    }
  }, [])

  useEffect(() => {
    loadHomeData()
  }, [loadHomeData])

  useEffect(() => {
    if (!isAdmin) setShowAdminUploader(false)
  }, [isAdmin])

  const playPronunciation = (text: string) => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'en-US'
      utterance.rate = 0.9
      window.speechSynthesis.speak(utterance)
    }
  }

  const countFor = (cat: typeof READING_CATS[0]) =>
    cat.sections.reduce((sum, sec) => sum + (catCounts[sec] || 0), 0)

  return (
    <div className="max-w-lg mx-auto bg-paper px-4 pt-2 pb-28 space-y-6 animate-fade-in">

      {/* ── Top Header (Editorial Wordmark) ───────────────────────────────── */}
      <header
        className={`sticky top-0 z-30 -mx-4 px-4 py-3 flex items-center justify-between gap-2 transition-all duration-200 ${
          scrolled
            ? 'bg-paper/85 backdrop-blur-md border-b border-ink/5'
            : 'bg-transparent border-b border-transparent'
        }`}
      >
        <Link to="/" className="flex items-center gap-2.5 shrink-0 press">
          <div className="w-9 h-9 rounded-xl bg-brand text-white flex items-center justify-center font-serif font-semibold text-lg shadow-e1">
            E
          </div>
          <span className="font-serif font-semibold text-xl tracking-tight text-ink">
            EngliPro
          </span>
        </Link>

        <div className="flex items-center gap-1.5">
          {isAdmin && (
            <div className="inline-flex items-center rounded-full bg-gold-soft border border-gold/25 p-0.5">
              <Link
                to="/admin"
                className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-brand text-white transition-colors"
              >
                Admin
              </Link>
              <button
                type="button"
                onClick={() => setViewerMode(true)}
                title="সাধারণ ইউজার ভিউ দেখুন"
                className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-full text-gold-ink hover:bg-gold/15 transition-colors"
              >
                <Eye size={12} />
                <span>Viewer</span>
              </button>
            </div>
          )}
          {user ? (
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold px-3 py-1.5 rounded-full bg-surface text-brand border border-ink/10 flex items-center gap-1.5 shadow-e1">
                <User size={13} className="text-brand" />
                <span className="max-w-[72px] truncate">
                  {profile?.display_name || user.email?.split('@')[0]}
                </span>
              </span>
              <button
                onClick={() => signOut()}
                title="লগআউট করুন"
                className="p-2 rounded-full border border-ink/10 hover:border-terra/40 text-ink-3 hover:text-terra bg-surface shadow-e1 press transition-colors"
              >
                <LogOut size={14} />
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="text-xs font-semibold px-4 py-2 rounded-full bg-surface text-ink border border-ink/10 hover:border-brand/40 flex items-center gap-1.5 shadow-e1 press transition-colors"
            >
              <LogIn size={13} />
              <span>লগইন</span>
            </Link>
          )}
        </div>
      </header>

      {/* ── Page Greeting ──────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="font-serif text-[26px] sm:text-3xl font-semibold text-ink tracking-tight leading-tight">
          আজ কী পড়বেন?
        </h1>
      </div>

      {/* ── Inline Admin Quick-Add Bar (Hidden in Viewer Mode) ────────── */}
      {isAdmin && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setShowAdminUploader(v => !v)}
            className="w-full py-3 px-4 rounded-card bg-leaf-soft hover:bg-leaf border border-brand/20 text-ink text-xs font-semibold flex items-center justify-between transition-colors shadow-e1 press"
          >
            <span className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-brand text-white flex items-center justify-center">
                {showAdminUploader ? <ChevronUp size={14} /> : <Plus size={14} />}
              </span>
              <span>নতুন পত্রিকা, গল্পের বই বা প্যাসেজ যোগ করুন (Admin)</span>
            </span>
            <span className="text-[11px] font-semibold text-brand">
              {showAdminUploader ? 'বন্ধ করুন' : 'খুলুন'}
            </span>
          </button>

          {showAdminUploader && (
            <div className="space-y-3 animate-fade-in">
              <div className="grid grid-cols-2 gap-1.5 bg-surface p-1.5 rounded-card border border-ink/10 text-xs font-semibold shadow-e1">
                <button
                  type="button"
                  onClick={() => setAdminUploadMode('article')}
                  className={`py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-colors ${
                    adminUploadMode === 'article'
                      ? 'bg-brand text-white'
                      : 'text-ink-2 hover:bg-surface-2'
                  }`}
                >
                  <Newspaper size={14} />
                  <span>পত্রিকা / আর্টিকেল</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAdminUploadMode('book')}
                  className={`py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-colors ${
                    adminUploadMode === 'book'
                      ? 'bg-brand text-white'
                      : 'text-ink-2 hover:bg-surface-2'
                  }`}
                >
                  <BookOpen size={14} />
                  <span>গল্পের বই (.pdf)</span>
                </button>
              </div>

              {adminUploadMode === 'article' ? (
                <AdminArticlesTab compact onPublished={loadHomeData} />
              ) : (
                <AdminBookTab onPublished={loadHomeData} />
              )}
            </div>
          )}
        </div>
      )}

      {/* ── A. Hero Editorial Card ("আজকের সম্পাদকীয়") ───────────────── */}
      {articleLoading && !article ? (
        <div className="rounded-hero overflow-hidden shadow-e2 border border-ink/10 bg-surface p-4 space-y-3.5">
          <Skeleton className="aspect-[16/10] w-full rounded-card" />
          <Skeleton className="h-6 w-4/5" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-10 w-36 rounded-full" />
        </div>
      ) : (
        <article className="group rounded-hero overflow-hidden relative shadow-e2 border border-ink/10 bg-brand-900">
          <div className="relative min-h-[268px] sm:min-h-[290px] aspect-[16/10] w-full overflow-hidden">
            {article?.cover_image && (
              <img
                src={upgradeCoverUrl(article.cover_image)}
                alt={article.title}
                referrerPolicy="no-referrer"
                onError={e => {
                  e.currentTarget.style.display = 'none'
                }}
                className="w-full h-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]"
                loading="lazy"
              />
            )}

            {/* Bottom legibility gradient */}
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-brand-900/95 via-brand-900/45 to-brand-900/10 pointer-events-none"
            />

            {/* Top-left glass badges */}
            <div className="absolute top-3.5 left-3.5 right-3.5 flex items-center gap-2 flex-wrap z-10">
              <span className="bg-nav/55 backdrop-blur-md text-white border border-white/15 text-xs font-medium px-3 py-1 rounded-full">
                আজকের সম্পাদকীয়
              </span>
              <HeroLevelBadge level={article?.level} />
            </div>

            {/* Bottom overlaid editorial headline, meta & cream CTA pill */}
            <div className="absolute inset-x-0 bottom-0 p-4 sm:p-5 z-10 flex flex-col gap-2">
              <h2 className="font-serif font-semibold text-[24px] sm:text-[26px] leading-[1.25] text-white line-clamp-3">
                {article?.title || "Bangladesh's Digital Transformation & Global Competitiveness"}
              </h2>

              <p className="text-xs text-white/75">
                {article?.author || 'Academic Feature Desk'} ·{' '}
                {article?.published_at
                  ? new Date(article.published_at).toLocaleDateString('en-GB', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })
                  : TODAY}
              </p>

              <div className="pt-1">
                <Link
                  to={article?.id ? `/article/${article.id}` : '/article/today'}
                  className="bg-surface text-brand-900 font-semibold text-sm rounded-full px-5 py-2.5 shadow-e1 press inline-flex items-center gap-1.5"
                >
                  <span>পড়া শুরু করুন</span>
                  <ChevronRight size={16} strokeWidth={2.4} />
                </Link>
              </div>
            </div>
          </div>
        </article>
      )}

      {/* ── B. 2-Column Bento Grid ─────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3.5 sm:gap-4 items-stretch">
        {/* Column 1 (row-span-2): Daily Goal Card — Signature Dark Emerald Tile */}
        <div className="row-span-2 bg-gradient-to-br from-brand to-brand-800 text-white rounded-hero p-4 sm:p-5 shadow-e2 flex flex-col justify-between min-w-0">
          <div className="space-y-3">
            <p className="text-xs font-medium text-white/85">
              আজকের শব্দ লক্ষ্য
            </p>

            <div className="flex justify-center py-1">
              <ProgressRing
                value={summaryLoading ? 0 : learnedToday}
                max={goal || 10}
                size={96}
                strokeWidth={8}
                trackClassName="text-white/20 stroke-white/20"
                progressClassName="text-leaf stroke-leaf"
              >
                {summaryLoading ? (
                  <Skeleton className="w-12 h-6 bg-white/20 rounded-md" />
                ) : (
                  <div className="flex items-baseline justify-center leading-none">
                    <span className="font-sans font-bold tabular-nums text-2xl sm:text-[28px] text-white">
                      {learnedToday}
                    </span>
                    <span className="font-sans font-semibold tabular-nums text-xs text-white/75 ml-0.5">
                      /{goal}
                    </span>
                  </div>
                )}
              </ProgressRing>
            </div>

            <div className="space-y-1 text-center">
              <p className="text-xs text-white/80 leading-relaxed">
                শব্দ শেখা হয়েছে
              </p>
              {summaryLoading ? (
                <Skeleton className="w-24 h-3.5 bg-white/20 mx-auto" />
              ) : (
                <p className="text-[11px] font-medium text-white/75">
                  {doneToday
                    ? 'আজকের শব্দ লক্ষ্য সম্পন্ন! ✓'
                    : `আর ${Math.max(0, goal - learnedToday)}টি শব্দ বাকি`}
                </p>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-2">
            {!summaryLoading && dueReviewsCount > 0 && (
              <span className="bg-gold-soft text-gold-ink text-xs font-medium px-2.5 py-1 rounded-full text-center">
                আগের {dueReviewsCount}টি শব্দ রিভিশন বাকি
              </span>
            )}
            <Link
              to="/daily-words"
              className="bg-leaf text-brand-900 font-semibold text-sm rounded-full py-2.5 px-4 w-full press shadow-e1 text-center block"
            >
              {!summaryLoading && dueReviewsCount > 0
                ? `রিভিশন করুন (${Math.min(dueReviewsCount, 10)}টি)`
                : !summaryLoading && doneToday
                  ? 'আজকের লক্ষ্য সম্পন্ন ✓'
                  : 'শব্দ শুরু করুন'}
            </Link>
          </div>
        </div>

        {/* Column 2 Top: Streak Card */}
        <Link
          to="/progress"
          className="bg-gold-soft border border-gold/20 rounded-hero p-4 card-elevated press flex flex-col justify-between min-w-0"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-ink-2">ধারাবাহিকতা</p>
            <span
              className={`w-8 h-8 rounded-full bg-gold/20 text-gold-ink flex items-center justify-center shrink-0 ${
                !summaryLoading && doneToday ? 'streak-done' : ''
              }`}
            >
              <Flame size={16} />
            </span>
          </div>

          {summaryLoading ? (
            <div className="space-y-2 mt-2">
              <Skeleton className="h-8 w-20 bg-gold/20" />
              <Skeleton className="h-5 w-24 rounded-full bg-gold/20" />
            </div>
          ) : (
            <>
              <div className="mt-2 flex items-baseline gap-1.5">
                <span className="font-sans font-bold tabular-nums text-2xl sm:text-3xl text-ink leading-none">
                  {streak}
                </span>
                <span className="text-sm font-semibold text-ink-2">দিন</span>
              </div>

              <div className="mt-2.5">
                {doneToday ? (
                  <span className="bg-leaf text-brand-900 text-xs font-semibold px-2.5 py-1 rounded-full w-fit inline-block">
                    আজ সম্পন্ন ✓
                  </span>
                ) : (
                  <span className="bg-surface-2 text-ink-3 text-xs font-medium px-2.5 py-1 rounded-full w-fit inline-block">
                    আজকের কাজ বাকি
                  </span>
                )}
              </div>
            </>
          )}
        </Link>

        {/* Column 2 Bottom: Word of the Day Card */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => setWotdPopupOpen(true)}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              setWotdPopupOpen(true)
            }
          }}
          className="bg-surface border border-ink/10 rounded-hero p-4 card-elevated press flex flex-col justify-between cursor-pointer text-left min-w-0"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-3">
              WORD OF THE DAY
            </span>
            {featuredWord && (
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation()
                  playPronunciation(featuredWord.word)
                }}
                title="উচ্চারণ শুনুন"
                aria-label="উচ্চারণ শুনুন"
                className="w-9 h-9 rounded-full bg-brand-50 text-brand flex items-center justify-center press shrink-0"
              >
                <Volume2 size={16} />
              </button>
            )}
          </div>

          <div className="mt-1.5 min-w-0">
            {articleLoading && !featuredWord ? (
              <div className="space-y-2">
                <Skeleton className="h-6 w-24" />
                <Skeleton className="h-4 w-full" />
              </div>
            ) : (
              <>
                <p className="font-serif font-semibold text-xl sm:text-2xl leading-tight text-ink break-words">
                  {featuredWord?.word || 'eloquent'}
                </p>
                <p className="text-sm font-medium text-ink-2 leading-[1.6] mt-1 line-clamp-2">
                  {featuredWord?.bangla_meaning || 'বাগ্মী, প্রাঞ্জল ও সুবক্তা'}
                </p>
              </>
            )}
          </div>

          <span className="text-xs font-semibold text-brand mt-2 inline-flex items-center gap-1">
            বিস্তারিত →
          </span>
        </div>
      </div>

      {/* ── C. Other Sections ("অন্যান্য বিভাগ") ──────────────────────── */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-serif font-semibold text-lg text-ink leading-snug">
              অন্যান্য বিভাগ
            </h3>
            <p className="text-xs text-ink-3">আপনার পছন্দের বিষয় বেছে নিন</p>
          </div>
          <Link
            to="/articles"
            className="text-xs font-semibold text-brand hover:underline inline-flex items-center gap-0.5 shrink-0"
          >
            <span>সব লেখা</span>
            <ChevronRight size={14} />
          </Link>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:gap-3.5">
          {READING_CATS.map(cat => {
            const Icon = cat.icon
            const count = countFor(cat)

            if (count === 0 && !isAdmin) {
              return (
                <div
                  key={cat.id}
                  className="bg-surface border border-ink/10 rounded-card p-4 card-elevated opacity-60 flex flex-col justify-between gap-3 min-w-0"
                >
                  <div className="w-10 h-10 rounded-full bg-brand-50 text-brand flex items-center justify-center shrink-0">
                    <Icon size={19} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-ink leading-[1.5]">
                      {cat.label}
                    </p>
                    <p className="text-xs text-ink-3 mt-0.5">শীঘ্রই</p>
                  </div>
                </div>
              )
            }

            return (
              <Link
                key={cat.id}
                to={`/articles?category=${cat.id}`}
                className="bg-surface border border-ink/10 rounded-card p-4 card-elevated press flex flex-col justify-between gap-3 min-w-0 group"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="w-10 h-10 rounded-full bg-brand-50 text-brand flex items-center justify-center shrink-0">
                    <Icon size={19} />
                  </div>
                  <ChevronRight size={15} className="text-ink-3 group-hover:text-brand group-hover:translate-x-0.5 transition-all shrink-0" />
                </div>
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold text-ink leading-[1.5] group-hover:text-brand transition-colors">
                    {cat.label}
                  </p>
                  <p className="text-xs text-ink-3 mt-0.5">
                    {count === 0
                      ? '+ যোগ করুন'
                      : cat.id === 'story'
                        ? `${count}টি বই`
                        : `${count}টি লেখা`}
                  </p>
                </div>
              </Link>
            )
          })}
        </div>
      </section>

      {/* ── Today's Plan Checklist ────────────────────────────────────── */}
      <div className="bg-surface rounded-hero border border-ink/10 card-elevated p-5">
        <div className="flex items-center justify-between mb-3.5">
          <span className="text-xs font-semibold uppercase tracking-wider text-brand">
            আজকের পরিকল্পনা
          </span>
          <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-paper text-ink-2 border border-ink/10">
            {new Date().toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}
          </span>
        </div>
        <div className="space-y-2.5">
          {[
            { label: 'আজকের সম্পাদকীয় পড়ুন', sub: "Read today's article", to: '/article/today' },
            { label: 'নতুন শব্দ শিখুন', sub: `${goal}টি শব্দ · Daily words`, to: '/daily-words' },
            { label: 'IELTS ভোকাবুলারি', sub: 'IELTS Academic Word Bank · Daily Target', to: '/ielts' },
            { label: "Barron's 800 High Frequency Word", sub: "GRE / BCS High-Frequency Word Bank · PDF Importer", to: '/barrons-800' },
            { label: 'কুইজ দিন', sub: "Take today's quiz", to: '/quiz' },
          ].map(task => (
            <Link
              key={task.label}
              to={task.to}
              className="flex items-center gap-3 p-3 rounded-card border border-ink/10 bg-paper/70 hover:border-brand/40 hover:bg-brand-50/60 transition-all group press"
            >
              <div className="w-6 h-6 rounded-full border-2 border-ink/20 group-hover:border-brand flex items-center justify-center shrink-0 transition-colors">
                <Circle size={9} className="text-ink-3/50 group-hover:text-brand" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-ink">{task.label}</p>
                <p className="text-[11px] text-ink-3">{task.sub}</p>
              </div>
              <ChevronRight size={15} className="text-ink-3 group-hover:text-brand shrink-0 transition-colors" />
            </Link>
          ))}
        </div>
      </div>

      <WordPopup
        word={featuredWord?.word || 'eloquent'}
        contextSentence={wotdContextSentence || featuredWord?.example_en || null}
        isOpen={wotdPopupOpen}
        onClose={() => setWotdPopupOpen(false)}
        onWordSaved={() => {
          void refreshSummary()
        }}
      />

    </div>
  )
}
