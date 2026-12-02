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
    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-[#C6F36B] text-[#11231D] tracking-wide">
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
  const [featuredWord, setFeaturedWord] = useState<DictionaryWord | null>(null)
  const [catCounts, setCatCounts] = useState<Record<string, number>>({})
  const [wotdPopupOpen, setWotdPopupOpen] = useState(false)
  const [wotdContextSentence, setWotdContextSentence] = useState<string | null>(null)
  const streakSyncRef = useRef(false)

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

  const progressPct = !summaryLoading && goal > 0
    ? Math.min(100, Math.round((learnedToday / goal) * 100))
    : 0

  return (
    <div className="max-w-lg mx-auto px-4 pt-4 pb-28 space-y-5 animate-fade-in">

      {/* ── Top Header ─────────────────────────────────────────────────── */}
      <header className="flex items-center justify-between gap-2">
        <Link to="/" className="flex items-center gap-2.5 shrink-0">
          <div className="w-9 h-9 rounded-xl bg-[#08543F] text-white flex items-center justify-center font-display font-extrabold text-lg shadow-sm">
            E
          </div>
          <span className="font-display font-extrabold text-lg text-[#11231D] tracking-tight">
            EngliPro
          </span>
        </Link>

        <div className="flex items-center gap-1.5">
          {isAdmin && (
            <div className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 p-0.5">
              <Link
                to="/admin"
                className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-[#08543F] text-white transition-colors"
              >
                Admin
              </Link>
              <button
                type="button"
                onClick={() => setViewerMode(true)}
                title="সাধারণ ইউজার ভিউ দেখুন"
                className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-full text-amber-900 hover:bg-amber-100 transition-colors"
              >
                <Eye size={12} />
                <span>Viewer</span>
              </button>
            </div>
          )}
          {user ? (
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-bold px-2.5 py-1.5 rounded-full bg-white text-[#08543F] border border-[#EAE6DC] flex items-center gap-1.5 shadow-sm">
                <User size={13} className="text-[#08543F]" />
                <span className="max-w-[72px] truncate">
                  {profile?.display_name || user.email?.split('@')[0]}
                </span>
              </span>
              <button
                onClick={() => signOut()}
                title="লগআউট করুন"
                className="p-2 rounded-full border border-[#EAE6DC] hover:border-red-300 text-slate-500 hover:text-red-600 bg-white shadow-sm transition-colors"
              >
                <LogOut size={14} />
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="text-xs font-bold px-4 py-2 rounded-full bg-white text-[#11231D] border border-[#EAE6DC] hover:border-[#08543F] flex items-center gap-1.5 shadow-sm transition-all active:scale-95"
            >
              <LogIn size={13} />
              <span>লগইন</span>
            </Link>
          )}
        </div>
      </header>

      {/* ── Page Greeting ──────────────────────────────────────────────── */}
      <div className="pt-1 flex items-center justify-between gap-2">
        <h1 className="font-display text-[26px] sm:text-3xl font-extrabold text-[#11231D] tracking-tight leading-tight">
          আজ কী পড়বেন?
        </h1>
      </div>

      {/* ── Inline Admin Quick-Add Bar (Hidden in Viewer Mode) ────────── */}
      {isAdmin && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setShowAdminUploader(v => !v)}
            className="w-full py-3 px-4 rounded-2xl bg-[#EEF8D6] hover:bg-[#DCF69A] border border-[#C6F36B] text-[#11231D] text-xs font-extrabold flex items-center justify-between transition-colors shadow-sm"
          >
            <span className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-[#08543F] text-white flex items-center justify-center">
                {showAdminUploader ? <ChevronUp size={14} /> : <Plus size={14} />}
              </span>
              <span>নতুন পত্রিকা, গল্পের বই বা প্যাসেজ যোগ করুন (Admin)</span>
            </span>
            <span className="text-[11px] font-bold text-[#08543F]">
              {showAdminUploader ? 'বন্ধ করুন' : 'খুলুন'}
            </span>
          </button>

          {showAdminUploader && (
            <div className="space-y-3 animate-fade-in">
              <div className="grid grid-cols-2 gap-1.5 bg-white p-1.5 rounded-2xl border border-[#EAE6DC] text-xs font-bold shadow-sm">
                <button
                  type="button"
                  onClick={() => setAdminUploadMode('article')}
                  className={`py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-colors ${
                    adminUploadMode === 'article'
                      ? 'bg-[#08543F] text-white'
                      : 'text-slate-600 hover:bg-slate-50'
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
                      ? 'bg-[#08543F] text-white'
                      : 'text-slate-600 hover:bg-slate-50'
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

      {/* ── Hero Editorial Card (Deep Emerald) ─────────────────────────── */}
      <div className="group bg-[#08543F] rounded-[28px] p-5 sm:p-6 text-white shadow-[0_14px_34px_rgba(8,84,63,0.22)] relative overflow-hidden transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_20px_44px_rgba(8,84,63,0.3)]">
        <div className="flex items-center gap-2 mb-3.5">
          <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-white/15 text-white backdrop-blur-sm">
            আজকের সম্পাদকীয়
          </span>
          <HeroLevelBadge level={article?.level} />
        </div>

        <h2 className="font-display text-[22px] sm:text-[26px] font-extrabold text-white leading-[1.25] tracking-tight">
          {article?.title || "Bangladesh's Digital Transformation & Global Competitiveness"}
        </h2>

        {article?.cover_image && (
          <div className="mt-3.5 rounded-2xl overflow-hidden border border-white/15 bg-black/20 aspect-[16/9]">
            <img
              src={upgradeCoverUrl(article.cover_image)}
              alt={article.title}
              referrerPolicy="no-referrer"
              onError={e => {
                const parent = e.currentTarget.parentElement
                if (parent) parent.style.display = 'none'
              }}
              className="w-full h-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]"
              loading="lazy"
            />
          </div>
        )}

        <p className="text-xs text-white/75 font-medium mt-3">
          {article?.author || 'Academic Feature Desk'} ·{' '}
          {article?.published_at
            ? new Date(article.published_at).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })
            : TODAY}
        </p>

        <Link
          to={article?.id ? `/article/${article.id}` : '/article/today'}
          className="mt-5 w-full py-3.5 px-5 rounded-full bg-[#C6F36B] hover:bg-[#b8ea55] text-[#11231D] font-extrabold text-sm flex items-center justify-center gap-2 shadow-sm transition-all duration-200 hover:shadow-md active:scale-[0.98]"
        >
          <span>পড়া শুরু করুন</span>
          <ChevronRight size={17} strokeWidth={2.5} />
        </Link>
      </div>

      {/* ── 2-Column Bento Grid ────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3.5 items-stretch">
        {/* Left: Daily Word Goal (Lime) */}
        <div className="bg-[#DCF69A] hover:bg-[#d4f387] rounded-[26px] p-4 flex flex-col justify-between transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_12px_26px_rgba(17,35,29,0.1)]">
          <div>
            <p className="text-xs font-bold text-[#11231D]/80">
              আজকের শব্দ লক্ষ্য
            </p>
            <div className="mt-2 flex items-baseline gap-0.5">
              {summaryLoading ? (
                <span className="inline-block w-16 h-9 rounded-lg bg-[#11231D]/10 animate-pulse" />
              ) : (
                <>
                  <span className="font-display text-4xl font-extrabold text-[#11231D] tracking-tight">
                    {learnedToday}
                  </span>
                  <span className="font-display text-lg font-bold text-[#11231D]/70">
                    /{goal}
                  </span>
                </>
              )}
            </div>
            <p className="text-[11px] font-medium text-[#11231D]/70 mt-1">
              শব্দ শেখা হয়েছে
            </p>

            <div className="mt-3.5 h-2 rounded-full bg-[#11231D]/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#08543F] transition-all duration-500"
                style={{ width: `${summaryLoading ? 0 : Math.max(progressPct, 6)}%` }}
              />
            </div>

            {summaryLoading ? (
              <span className="inline-block w-24 h-3.5 rounded bg-[#11231D]/10 animate-pulse mt-2" />
            ) : (
              <p className="text-[11px] font-semibold text-[#11231D]/75 mt-2">
                {doneToday
                  ? 'আজকের শব্দ লক্ষ্য সম্পন্ন! ✓'
                  : `আর ${Math.max(0, goal - learnedToday)}টি শব্দ বাকি`}
              </p>
            )}
          </div>

          <div className="mt-3 flex flex-col gap-2">
            {!summaryLoading && dueReviewsCount > 0 && (
              <span className="inline-block self-start px-2.5 py-0.5 rounded-full bg-[#11231D]/10 text-[#11231D] text-[10px] font-extrabold">
                আগের {dueReviewsCount}টি শব্দ রিভিশন বাকি
              </span>
            )}
            <Link
              to="/daily-words"
              className="w-full py-2.5 px-3 rounded-full bg-[#11231D] hover:bg-[#1a332b] text-white text-xs font-bold text-center transition-all duration-200 hover:scale-[1.02] active:scale-[0.98]"
            >
              {!summaryLoading && dueReviewsCount > 0
                ? `রিভিশন করুন (${Math.min(dueReviewsCount, 10)}টি)`
                : !summaryLoading && doneToday
                  ? 'আজকের লক্ষ্য সম্পন্ন ✓'
                  : 'শব্দ শুরু করুন'}
            </Link>
          </div>
        </div>

        {/* Right: Streak + Word of the Day */}
        <div className="flex flex-col gap-3.5">
          {/* Streak (Warm Amber) */}
          <Link
            to="/progress"
            className="bg-[#FFD466] hover:bg-[#ffcb47] rounded-[24px] p-4 flex-1 flex flex-col justify-center transition-all duration-200 hover:-translate-y-1 hover:shadow-[0_12px_24px_rgba(17,35,29,0.09)] block"
          >
            <div className="flex items-center gap-1.5">
              <Flame size={15} className="text-[#92580A] shrink-0" />
              <p className="text-xs font-bold text-[#11231D]/80">ধারাবাহিকতা</p>
            </div>
            {summaryLoading ? (
              <>
                <span className="inline-block w-16 h-7 rounded-lg bg-[#11231D]/10 animate-pulse mt-1" />
                <span className="inline-block w-20 h-3.5 rounded bg-[#11231D]/10 animate-pulse mt-1.5" />
              </>
            ) : (
              <>
                <p className="font-display text-2xl sm:text-3xl font-extrabold text-[#11231D] mt-1 leading-none">
                  {streak} দিন
                </p>
                <p className="text-[11px] font-semibold text-[#11231D]/70 mt-1.5">
                  {doneToday ? 'আজ সম্পন্ন ✓' : 'আজকের কাজ বাকি'}
                </p>
              </>
            )}
          </Link>

          {/* Word of the Day (Crisp White) */}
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
            className="bg-white rounded-[24px] p-4 border border-[#EAE6DC] hover:border-[#08543F]/40 shadow-sm flex-1 flex flex-col justify-center transition-all duration-200 hover:-translate-y-1 hover:shadow-md cursor-pointer text-left"
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-extrabold tracking-wider uppercase text-slate-400">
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
                  className="p-1 rounded-full bg-[#E8F5EE] text-[#08543F] hover:scale-105 active:scale-95 transition-transform"
                >
                  <Volume2 size={13} />
                </button>
              )}
            </div>
            <p className="font-display text-lg sm:text-xl font-extrabold text-[#11231D] mt-1 truncate">
              {featuredWord?.word || 'eloquent'}
            </p>
            <p className="text-xs text-slate-600 mt-0.5 line-clamp-2 leading-snug">
              {featuredWord?.bangla_meaning || 'বাগ্মী, প্রাঞ্জল ও সুবক্তা'}
            </p>
            <span className="text-[10px] font-bold text-[#08543F] mt-1">
              ট্যাপে বিস্তারিত →
            </span>
          </div>
        </div>
      </div>

      {/* ── কী পড়তে চান? — Category Browser ───────────────────────────── */}
      <div className="bg-white rounded-[26px] border border-[#EAE6DC] shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <div>
            <h3 className="font-display text-base font-extrabold text-[#11231D]">
              অন্যান্য বিভাগ
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">আপনার পছন্দের বিষয় বেছে নিন</p>
          </div>
          <Link
            to="/articles"
            className="text-xs font-bold text-[#08543F] hover:underline flex items-center gap-0.5 shrink-0"
          >
            সব লেখা
            <ChevronRight size={14} />
          </Link>
        </div>

        <div className="divide-y divide-[#F2EFE7]">
          {READING_CATS.map(cat => {
            const Icon = cat.icon
            const count = countFor(cat)

            if (count === 0 && !isAdmin) {
              return (
                <div key={cat.id} className="flex items-center gap-3.5 px-5 py-3.5 opacity-55">
                  <div className={`w-10 h-10 rounded-2xl ${cat.iconBg} flex items-center justify-center shrink-0`}>
                    <Icon size={19} className={cat.iconColor} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-slate-700">{cat.label}</p>
                    <p className="text-xs text-slate-400 mt-0.5 line-clamp-1">{cat.desc}</p>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-400 bg-slate-100 rounded-full px-2.5 py-1 shrink-0 whitespace-nowrap">
                    শীঘ্রই
                  </span>
                </div>
              )
            }

            return (
              <Link
                key={cat.id}
                to={`/articles?category=${cat.id}`}
                className="flex items-center gap-3.5 px-5 py-3.5 hover:bg-[#FAF9F5] transition-colors group"
              >
                <div className={`w-10 h-10 rounded-2xl ${cat.iconBg} flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform`}>
                  <Icon size={19} className={cat.iconColor} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-[#11231D] group-hover:text-[#08543F] transition-colors">
                    {cat.label}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{cat.desc}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {count === 0 ? (
                    <span className="text-[11px] font-bold text-[#11231D] bg-[#DCF69A] rounded-full px-2.5 py-1 whitespace-nowrap">
                      + যোগ করুন
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold text-[#08543F] bg-[#E8F5EE] rounded-full px-2.5 py-1 whitespace-nowrap">
                      {cat.id === 'story' ? `${count}টি বই` : `${count}টি`}
                    </span>
                  )}
                  <ChevronRight size={15} className="text-slate-400 group-hover:text-[#08543F] group-hover:translate-x-0.5 transition-all" />
                </div>
              </Link>
            )
          })}
        </div>
      </div>

      {/* ── Today's Plan Checklist ────────────────────────────────────── */}
      <div className="bg-white rounded-[26px] border border-[#EAE6DC] shadow-sm p-5">
        <div className="flex items-center justify-between mb-3.5">
          <span className="text-xs font-extrabold uppercase tracking-wider text-[#08543F]">
            আজকের পরিকল্পনা
          </span>
          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#FAF9F5] text-slate-600 border border-[#EAE6DC]">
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
              className="flex items-center gap-3 p-3 rounded-2xl border border-[#EAE6DC] bg-[#FAF9F5] hover:border-[#08543F] hover:bg-[#E8F5EE]/50 transition-all group"
            >
              <div className="w-6 h-6 rounded-full border-2 border-slate-300 group-hover:border-[#08543F] flex items-center justify-center shrink-0 transition-colors">
                <Circle size={9} className="text-slate-300 group-hover:text-[#08543F]" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-bold text-[#11231D]">{task.label}</p>
                <p className="text-[11px] text-slate-500">{task.sub}</p>
              </div>
              <ChevronRight size={15} className="text-slate-400 group-hover:text-[#08543F] shrink-0 transition-colors" />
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
