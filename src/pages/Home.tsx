import { lazy, Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDown,
  BookOpen,
  BookmarkPlus,
  Brain,
  Check,
  ChevronUp,
  Eye,
  Languages,
  Layers,
  LogIn,
  LogOut,
  MousePointerClick,
  Newspaper,
  Plus,
  Sparkles,
  Target,
  Trophy,
  User,
  Volume2,
  Zap,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import {
  readStoryBookProgress,
  readStudioBookProgress,
} from '../lib/bookProgressStorage'
import type { Article, DictionaryWord } from '../types'
import { useDailySummary } from '../hooks/useDailySummary'
import { recordStreakIfEligible } from '../lib/streak'
import { LEITNER_INTERVAL_DAYS } from '../lib/dailyDrip'
import {
  addDhakaDaysISO,
  dhakaDayStartISO,
  getDhakaTodayISO,
} from '../lib/dhakaDate'
import { VOCAB_TRACKS } from '../lib/vocabTracks'
import HomeSmartCabinet, {
  type CabinetBookItem,
} from '../components/home/HomeSmartCabinet'
import WordPopup from '../components/WordPopup'
import { Skeleton } from '../components/ui/Skeleton'
const AdminArticlesTab = lazy(() => import('./admin/AdminArticlesTab'))
const AdminBookTab = lazy(() => import('./admin/AdminBookTab'))

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d)
}

const BN_WEEKDAYS = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি']

function upgradeCoverUrl(url?: string | null): string | undefined {
  if (!url) return undefined
  if (url.includes('ichef.bbci.co.uk')) {
    return url.replace(/\/(240|320|400|480)\//, '/976/')
  }
  return url
}

interface WotdJoinRow {
  note: string | null
  word: DictionaryWord | DictionaryWord[] | null
}

interface PublishedBookRow {
  id: string
  title: string
  author: string | null
  cover_url: string | null
}

interface PublishedChapterRef {
  book_id: string
}

interface StoryArticleBookRow {
  id: string
  title: string
  source: string | null
  author: string | null
  cover_image: string | null
  published_at: string
}

interface QuickCheckQuestion {
  id: string
  word: string
  options: string[]
  correctIndex: number
}

function buildQuickCheckQuestions(
  pool: Array<Pick<DictionaryWord, 'id' | 'word' | 'bangla_meaning'>>,
): QuickCheckQuestion[] {
  const valid = pool.filter(
    (w) => w.word && w.bangla_meaning && w.bangla_meaning.trim().length > 0,
  )
  if (valid.length < 4) return []

  const questions: QuickCheckQuestion[] = []
  const maxQ = Math.min(5, valid.length)

  for (let i = 0; i < maxQ; i++) {
    const target = valid[i]
    const distractors: string[] = []
    for (let j = 1; j < valid.length && distractors.length < 3; j++) {
      const candidate = valid[(i + j) % valid.length].bangla_meaning.trim()
      if (
        candidate !== target.bangla_meaning.trim() &&
        !distractors.includes(candidate)
      ) {
        distractors.push(candidate)
      }
    }
    if (distractors.length < 3) continue

    const correctIndex = i % 4
    const options = [...distractors]
    options.splice(correctIndex, 0, target.bangla_meaning.trim())

    questions.push({
      id: target.id,
      word: target.word,
      options,
      correctIndex,
    })
  }

  return questions
}

function toDhakaDateKey(isoStr: string): string | null {
  const d = new Date(isoStr)
  if (Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(d)
}

function getDhakaWeekdayShort(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  return BN_WEEKDAYS[utc.getUTCDay()] ?? ''
}

export default function Home() {
  const { user, profile, isAdmin, setViewerMode, signOut, refreshProfile } = useAuth()
  const {
    goal,
    learnedToday,
    dueReviewsCount,
    streak,
    doneToday,
    loading: summaryLoading,
    refresh: refreshSummary,
  } = useDailySummary()

  const [articles, setArticles] = useState<Article[]>([])
  const [books, setBooks] = useState<CabinetBookItem[]>([])
  const [totalDictCount, setTotalDictCount] = useState<number | null>(null)
  const [totalArticleCount, setTotalArticleCount] = useState<number | null>(null)
  const [savedWordsCount, setSavedWordsCount] = useState(0)
  const [activeDatesSet, setActiveDatesSet] = useState<Set<string>>(() => new Set())
  const [quizPool, setQuizPool] = useState<
    Array<Pick<DictionaryWord, 'id' | 'word' | 'bangla_meaning'>>
  >([])
  const [homeLoading, setHomeLoading] = useState(true)
  const [scrolled, setScrolled] = useState(false)
  const [featuredWord, setFeaturedWord] = useState<DictionaryWord | null>(null)
  const [wotdPopupOpen, setWotdPopupOpen] = useState(false)
  const [wotdContextSentence, setWotdContextSentence] = useState<string | null>(null)

  // Quick 1-question check local state (presentational only, zero SRS mutation)
  const [quickIdx, setQuickIdx] = useState(0)
  const [quickChoice, setQuickChoice] = useState<number | null>(null)

  // Goal quick switcher state
  const [updatingGoal, setUpdatingGoal] = useState(false)
  const [goalFeedback, setGoalFeedback] = useState<string | null>(null)

  const streakSyncRef = useRef(false)

  // Inline Admin Quick-Add state
  const [showAdminUploader, setShowAdminUploader] = useState(false)
  const [adminUploadMode, setAdminUploadMode] = useState<'article' | 'book'>('article')

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    window.addEventListener('scroll', onScroll, { passive: true })
    onScroll()
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  useEffect(() => {
    if (!user || summaryLoading || !doneToday || streak !== 0 || streakSyncRef.current) return
    streakSyncRef.current = true
    void recordStreakIfEligible(user.id).then((updatedStreak) => {
      if (updatedStreak !== null) {
        void refreshSummary()
      }
    })
  }, [user, summaryLoading, doneToday, streak, refreshSummary])

  const loadHomeData = useCallback(async () => {
    try {
      const todayStr = getDhakaTodayISO()
      const sevenDaysAgoISO = addDhakaDaysISO(todayStr, -6)
      const sevenDaysStart = dhakaDayStartISO(sevenDaysAgoISO)

      const [artsRes, storyArtsRes, booksRes, chapsRes, wotdTodayRes, dictPoolRes, articleCountRes] = await Promise.all([
        supabase
          .from('articles')
          .select('*')
          .eq('is_published', true)
          .neq('section', 'story')
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(3),
        supabase
          .from('articles')
          .select('id, title, source, author, cover_image, published_at')
          .eq('is_published', true)
          .eq('section', 'story')
          .order('published_at', { ascending: true }),
        supabase
          .from('books')
          .select('id, title, author, cover_url')
          .eq('status', 'published')
          .order('updated_at', { ascending: false })
          .limit(6),
        supabase
          .from('book_chapters')
          .select('book_id')
          .not('published_at', 'is', null),
        supabase
          .from('word_of_the_day')
          .select('note, word:dictionary(*)')
          .eq('wotd_date', todayStr)
          .maybeSingle(),
        supabase
          .from('dictionary')
          .select('id, word, bangla_meaning', { count: 'exact' })
          .limit(16),
        supabase
          .from('articles')
          .select('id', { count: 'exact', head: true })
          .eq('is_published', true)
          .neq('section', 'story'),
      ])

      if (typeof dictPoolRes.count === 'number') {
        setTotalDictCount(dictPoolRes.count)
      }
      if (typeof articleCountRes.count === 'number') {
        setTotalArticleCount(articleCountRes.count)
      }

      if (artsRes.data) {
        setArticles(artsRes.data as Article[])
      }

      const chapterCounts: Record<string, number> = {}
      for (const ch of (chapsRes.data ?? []) as PublishedChapterRef[]) {
        chapterCounts[ch.book_id] = (chapterCounts[ch.book_id] ?? 0) + 1
      }

      const studioBooks: CabinetBookItem[] = (
        (booksRes.data ?? []) as PublishedBookRow[]
      ).map((b) => {
        const chapCount = chapterCounts[b.id] ?? 0
        const prog = readStudioBookProgress(b.id)
        return {
          id: b.id,
          title: b.title,
          author: b.author,
          cover_url: b.cover_url,
          chapterCount: chapCount,
          readChaptersCount: Math.min(chapCount, prog.completedIdxs.length),
          href: `/book/${b.id}`,
        }
      })

      const storyGroups = new Map<string, StoryArticleBookRow[]>()
      for (const art of (storyArtsRes.data ?? []) as StoryArticleBookRow[]) {
        const key = (art.source || art.title).trim().toLowerCase()
        const list = storyGroups.get(key)
        if (list) {
          list.push(art)
        } else {
          storyGroups.set(key, [art])
        }
      }

      const storyBooks: CabinetBookItem[] = []
      for (const group of storyGroups.values()) {
        const first = group[0]
        const bookTitle = (first.source || first.title).trim()
        const firstCover =
          group.find((item) => Boolean(item.cover_image))?.cover_image ?? null

        const storyProg = readStoryBookProgress(bookTitle)
        const resumeChapterId = storyProg.chapterId
        const readChaptersCount = Math.min(
          group.length,
          storyProg.readChapterIds.length,
        )

        storyBooks.push({
          id: first.id,
          title: bookTitle,
          author: first.author,
          cover_url: firstCover,
          chapterCount: group.length,
          readChaptersCount,
          href: first.source
            ? `/book/story/${encodeURIComponent(bookTitle)}`
            : `/article/${resumeChapterId || first.id}`,
        })
      }

      setBooks([...studioBooks, ...storyBooks])

      let wotdRow = wotdTodayRes.data as WotdJoinRow | null
      if (!wotdRow) {
        const { data: wotdLatest } = await supabase
          .from('word_of_the_day')
          .select('note, word:dictionary(*)')
          .order('wotd_date', { ascending: false })
          .limit(1)
          .maybeSingle()
        wotdRow = wotdLatest as WotdJoinRow | null
      }

      if (wotdRow?.word) {
        const w = Array.isArray(wotdRow.word) ? wotdRow.word[0] : wotdRow.word
        if (w) {
          setFeaturedWord(w)
          setWotdContextSentence(w.example_en || null)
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

      if (dictPoolRes.data) {
        setQuizPool(
          dictPoolRes.data as Array<Pick<DictionaryWord, 'id' | 'word' | 'bangla_meaning'>>,
        )
      }

      if (user) {
        const [savedCountRes, recentActivityRes] = await Promise.all([
          supabase
            .from('user_words')
            .select('id', { count: 'exact', head: true })
            .eq('user_id', user.id)
            .eq('is_saved', true),
          supabase
            .from('user_words')
            .select('last_reviewed_at, saved_at')
            .eq('user_id', user.id)
            .gte('last_reviewed_at', sevenDaysStart),
        ])

        setSavedWordsCount(savedCountRes.count ?? 0)

        const activeDays = new Set<string>()
        for (const row of (recentActivityRes.data ?? []) as Array<{
          last_reviewed_at: string | null
          saved_at: string | null
        }>) {
          if (row.last_reviewed_at) {
            const key = toDhakaDateKey(row.last_reviewed_at)
            if (key) activeDays.add(key)
          }
          if (row.saved_at) {
            const key = toDhakaDateKey(row.saved_at)
            if (key) activeDays.add(key)
          }
        }
        setActiveDatesSet(activeDays)
      } else {
        setSavedWordsCount(0)
        setActiveDatesSet(new Set())
      }
    } catch (err) {
      console.error('Error fetching live data:', err)
    } finally {
      setHomeLoading(false)
    }
  }, [user])

  useEffect(() => {
    void loadHomeData()
  }, [loadHomeData])

  useEffect(() => {
    if (!isAdmin) setShowAdminUploader(false)
  }, [isAdmin])

  const playPronunciation = (text: string) => {
    if ('speechSynthesis' in window && text) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'en-US'
      utterance.rate = 0.9
      window.speechSynthesis.speak(utterance)
    }
  }

  const handleQuickDailyGoalChange = async (nextGoal: 5 | 10 | 20) => {
    if (!user || updatingGoal || nextGoal === (profile?.daily_goal || 10)) return
    setUpdatingGoal(true)
    setGoalFeedback(null)
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ daily_goal: nextGoal })
        .eq('id', user.id)
      if (error) throw error
      await Promise.all([refreshProfile(), refreshSummary()])
      setGoalFeedback(`দৈনিক লক্ষ্য প্রতিদিন ${toBnDigits(nextGoal)}টি শব্দ সেট হয়েছে`)
      setTimeout(() => setGoalFeedback(null), 3000)
    } catch (err) {
      console.error('Error updating daily goal:', err)
    } finally {
      setUpdatingGoal(false)
    }
  }

  const featuredArticle = articles[0] ?? null

  const quickQuestions = useMemo(() => buildQuickCheckQuestions(quizPool), [quizPool])
  const currentQuickQ =
    quickQuestions.length > 0 ? quickQuestions[quickIdx % quickQuestions.length] : null

  const weeklyDays = useMemo(() => {
    const todayIso = getDhakaTodayISO()
    return Array.from({ length: 7 }, (_, i) => {
      const dateIso = addDhakaDaysISO(todayIso, i - 6)
      const isToday = dateIso === todayIso
      const active = activeDatesSet.has(dateIso) || (isToday && doneToday)
      return {
        dateIso,
        label: getDhakaWeekdayShort(dateIso),
        isToday,
        active,
      }
    })
  }, [activeDatesSet, doneToday])

  const activeDaysCount = weeklyDays.filter((d) => d.active).length
  const leitnerIntervalText = useMemo(
    () =>
      Object.keys(LEITNER_INTERVAL_DAYS)
        .map(Number)
        .sort((a, b) => a - b)
        .map((box) => toBnDigits(LEITNER_INTERVAL_DAYS[box]))
        .join(' → '),
    [],
  )

  const currentDailyGoal = profile?.daily_goal || goal || 10
  const revisionRemaining = Math.max(0, dueReviewsCount)

  const heroFeaturedBook = books[0] ?? null

  return (
    <div className="w-full bg-[#FAF6F0] animate-fade-in">
      {/* ── Mobile Top Header ─────────────────────────────────────────────── */}
      <header
        className={`md:hidden sticky top-0 z-30 px-4 py-3 flex items-center justify-between gap-2 transition-all duration-200 ${
          scrolled
            ? 'bg-[#FAF6F0]/90 backdrop-blur-md border-b border-[#3B2416]/10'
            : 'bg-transparent border-b border-transparent'
        }`}
      >
        <Link to="/" className="flex items-center gap-2.5 shrink-0 press">
          <div className="w-9 h-9 rounded-xl bg-[#1B6B5A] text-white flex items-center justify-center shadow-sm">
            <BookOpen size={18} />
          </div>
          <div>
            <span className="font-sans font-extrabold text-lg tracking-tight text-[#1F1A17] leading-none block">
              EngliPro
            </span>
            <span className="text-[11px] text-[#6E6259] font-medium block leading-tight">
              ইংরেজি শেখার আধুনিক সঙ্গী
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-1.5">
          {isAdmin && (
            <div className="inline-flex items-center rounded-full bg-gold-soft border border-gold/25 p-0.5">
              <Link
                to="/admin"
                className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#1B6B5A] text-white transition-colors"
              >
                Admin
              </Link>
              <button
                type="button"
                onClick={() => setViewerMode(true)}
                title="সাধারণ ইউজার ভিউ দেখুন"
                className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-full text-gold-ink hover:bg-gold/15 transition-colors"
              >
                <Eye size={12} />
              </button>
            </div>
          )}
          {user ? (
            <div className="flex items-center gap-1.5">
              <Link
                to="/more"
                className="text-xs font-semibold px-3 py-1.5 rounded-full bg-[#181817] text-white flex items-center gap-1.5 shadow-sm press"
              >
                <User size={13} />
                <span className="max-w-[78px] truncate">
                  {profile?.display_name || user.email?.split('@')[0]}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => void signOut()}
                title="লগআউট করুন"
                aria-label="লগআউট করুন"
                className="p-2 rounded-full border border-[#3B2416]/15 hover:border-terra/40 text-ink-3 hover:text-terra bg-white shadow-sm press transition-colors"
              >
                <LogOut size={14} />
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="text-xs font-semibold px-3.5 py-1.5 rounded-full bg-[#181817] text-white flex items-center gap-1.5 shadow-sm press transition-colors"
            >
              <LogIn size={13} />
              <span>অ্যাকাউন্ট</span>
            </Link>
          )}
        </div>
      </header>

      {/* ── 1. HERO SECTION (Classic Broadsheet Newsprint Canvas, max-w-7xl) */}
      <section className="hero-newsprint-bg border-b border-[#3B2416]/15 pt-8 pb-14 sm:pt-12 sm:pb-20 overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
          {/* Inline Admin Quick-Add Bar (Hidden in Viewer Mode) */}
          {isAdmin && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => setShowAdminUploader((v) => !v)}
                className="w-full py-3 px-4 rounded-2xl bg-leaf-soft hover:bg-leaf border border-brand/20 text-ink text-xs font-semibold flex items-center justify-between transition-colors shadow-sm press"
              >
                <span className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-full bg-[#1B6B5A] text-white flex items-center justify-center shrink-0">
                    {showAdminUploader ? <ChevronUp size={14} /> : <Plus size={14} />}
                  </span>
                  <span>নতুন পত্রিকা, গল্পের বই বা প্যাসেজ যোগ করুন (Admin)</span>
                </span>
                <span className="text-xs font-semibold text-[#1B6B5A] shrink-0">
                  {showAdminUploader ? 'বন্ধ করুন' : 'খুলুন'}
                </span>
              </button>

              {showAdminUploader && (
                <div className="space-y-3 animate-fade-in">
                  <div className="grid grid-cols-2 gap-1.5 bg-white p-1.5 rounded-2xl border border-[#3B2416]/10 text-xs font-semibold shadow-sm">
                    <button
                      type="button"
                      onClick={() => setAdminUploadMode('article')}
                      className={`py-2 px-3 rounded-xl flex items-center justify-center gap-1.5 transition-colors ${
                        adminUploadMode === 'article'
                          ? 'bg-[#1B6B5A] text-white'
                          : 'text-ink-2 hover:bg-[#FAF6F0]'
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
                          ? 'bg-[#1B6B5A] text-white'
                          : 'text-ink-2 hover:bg-[#FAF6F0]'
                      }`}
                    >
                      <BookOpen size={14} />
                      <span>গল্পের বই (.pdf)</span>
                    </button>
                  </div>

                  <Suspense fallback={<Skeleton className="h-40 w-full rounded-2xl" />}>
                    {adminUploadMode === 'article' ? (
                      <AdminArticlesTab compact onPublished={loadHomeData} />
                    ) : (
                      <AdminBookTab onPublished={loadHomeData} />
                    )}
                  </Suspense>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
            {/* Left Column: Clean Eyebrow, Cannon Headline, CTAs & Live Stats */}
            <div className="lg:col-span-6 space-y-6">
              <div className="flex items-center gap-3">
                <div className="inline-flex items-center gap-2 text-sm font-bold text-[#E14B4B] tracking-wide">
                  <span className="w-2 h-2 rounded-full bg-[#E14B4B]" />
                  <span>পড়া, শোনা ও অনুশীলন — সম্পূর্ণ বাংলায়</span>
                </div>
              </div>

              <div className="relative pt-4">
                {/* Playful Mini Cannon & Firing Ball (fires across to "জীবন্ত!") */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none hidden sm:flex items-center absolute -top-3 left-1 z-20"
                >
                  <div className="relative flex items-center">
                    <svg
                      viewBox="0 0 46 30"
                      className="w-10 h-7 cannon-recoil drop-shadow-sm"
                    >
                      {/* Cannon barrel angled slightly up */}
                      <path
                        d="M12 15 L36 7 L38 14 L14 21 Z"
                        fill="#1F1A17"
                      />
                      <circle cx="13" cy="18" r="4.5" fill="#3B2416" />
                      {/* Gold rim */}
                      <line
                        x1="35"
                        y1="7"
                        x2="37.5"
                        y2="14.5"
                        stroke="#F4B41A"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                      />
                      {/* Wooden wheel */}
                      <circle cx="20" cy="22" r="6" fill="#7D4E2D" stroke="#3B2416" strokeWidth="2" />
                      <circle cx="20" cy="22" r="2" fill="#F4B41A" />
                    </svg>

                    {/* Muzzle flash */}
                    <span className="cannon-flash absolute -right-2 top-0.5 w-4 h-4 rounded-full bg-[#F4B41A] blur-[1px]" />

                    {/* Flying Cannonball */}
                    <span className="cannonball-flight absolute left-8 top-1 w-3 h-3 rounded-full bg-[#1F1A17] ring-2 ring-[#F4B41A]/70 shadow-md" />
                  </div>
                </div>

                <h1 className="text-4xl sm:text-5xl lg:text-[56px] font-bold leading-[1.15] tracking-tight text-[#1F1A17]">
                  ইংরেজি পড়া এখন{' '}
                  <span className="relative inline-block">
                    <span
                      aria-hidden="true"
                      className="cannon-impact-burst pointer-events-none absolute -top-2 -left-2 w-10 h-10 rounded-full border-2 border-[#F4B41A] bg-[#E14B4B]/20"
                    />
                    <span className="jibonto-hit text-[#E14B4B]">জীবন্ত!</span>
                  </span>
                </h1>
              </div>

              <p className="text-base sm:text-lg text-[#5C5047] leading-relaxed max-w-xl">
                ক্লাসিক বই আর দৈনিক ইংরেজি পত্রিকার প্রতিটি পাতা এখানে হয়ে ওঠে সহজ ও আনন্দময়।
                অজানা শব্দে ট্যাপ করলেই বাংলা অর্থ, সাথে Leitner ফ্ল্যাশকার্ড আর স্মার্ট কুইজ — মুখস্থ নয়, বুঝে শেখো।
              </p>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-3.5 pt-1">
                <a
                  href="#bookshelf"
                  className="press px-7 py-3.5 rounded-full bg-[#1B6B5A] hover:bg-[#145547] text-white font-bold text-base shadow-lg shadow-[#1B6B5A]/25 inline-flex items-center gap-2 transition-all"
                >
                  <span>বইয়ের তাক খুলে দেখো</span>
                  <ArrowDown size={16} />
                </a>
                <a
                  href="#daily-quiz"
                  className="press px-6 py-3.5 rounded-full bg-white hover:bg-[#F2EAE0] text-[#1F1A17] border-2 border-[#3B2416]/15 font-bold text-base transition-all"
                >
                  আজকের কুইজ
                </a>
              </div>

              {/* Real Live DB Stats Row */}
              <div className="pt-6 border-t border-[#3B2416]/10 flex flex-wrap items-center gap-8 sm:gap-10">
                <div>
                  <div className="text-2xl sm:text-3xl font-bold text-[#1B6B5A] tabular-nums">
                    {totalDictCount !== null ? `${toBnDigits(totalDictCount)}+` : '...'}
                  </div>
                  <div className="text-xs sm:text-sm font-medium text-[#6E6259]">টি শব্দ</div>
                </div>
                <div>
                  <div className="text-2xl sm:text-3xl font-bold text-[#1B6B5A] tabular-nums">
                    {homeLoading && books.length === 0 ? '...' : toBnDigits(books.length)}
                  </div>
                  <div className="text-xs sm:text-sm font-medium text-[#6E6259]">টি ক্লাসিক বই</div>
                </div>
                <div>
                  <div className="text-2xl sm:text-3xl font-bold text-[#1B6B5A] tabular-nums">
                    {totalArticleCount !== null ? `${toBnDigits(totalArticleCount)}+` : '...'}
                  </div>
                  <div className="text-xs sm:text-sm font-medium text-[#6E6259]">টি পত্রিকা পাঠ</div>
                </div>
              </div>
            </div>

            {/* Right Column: Illustrated Standing Book Spines + Tilted Real Book on Wood Ledge */}
            <div className="lg:col-span-6 relative flex justify-center items-center py-4">
              <div className="relative w-full max-w-[480px] pt-8 pb-4 px-4">
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-tr from-amber-200/35 via-teal-100/25 to-rose-200/30 rounded-full blur-3xl pointer-events-none"
                />

                {/* Badge 1: Tap-to-Translate */}
                <div className="float-badge-1 absolute top-0 left-2 sm:left-4 z-20 bg-white/95 backdrop-blur-md px-3.5 py-2 rounded-2xl shadow-lg border border-[#3B2416]/10 flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center shrink-0">
                    <Languages size={16} />
                  </div>
                  <div className="text-xs font-bold text-[#1F1A17] leading-tight">
                    ট্যাপ-টু-
                    <br />
                    ট্রান্সলেট
                  </div>
                </div>

                {/* Badge 2: Audio */}
                <div
                  className="float-badge-2 absolute top-4 right-2 sm:right-4 z-20 bg-white/95 backdrop-blur-md w-11 h-11 rounded-2xl shadow-lg border border-[#3B2416]/10 flex items-center justify-center text-[#1B6B5A]"
                  title="অডিও উচ্চারণ"
                >
                  <Volume2 size={19} />
                </div>

                {/* Badge 3: Quiz */}
                <div className="float-badge-3 absolute -bottom-3 -right-2 sm:-right-4 z-20 bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-2xl shadow-lg border border-[#3B2416]/10 flex items-center gap-2">
                  <div className="w-6 h-6 rounded-lg bg-[#E14B4B]/15 text-[#E14B4B] flex items-center justify-center shrink-0">
                    <Sparkles size={14} />
                  </div>
                  <span className="text-xs font-bold text-[#1F1A17]">স্মার্ট কুইজ</span>
                </div>

                {/* Classic Animated Broadsheet Newspaper + Standing Book Spines + Tilted Book */}
                <div className="flex items-end justify-center gap-2 sm:gap-2.5 px-2 pr-8 sm:pr-12 relative z-10">
                  {/* Animated Folded Classic English Newspaper */}
                  <Link
                    to={featuredArticle?.id ? `/article/${featuredArticle.id}` : '/articles?category=newspaper'}
                    title={featuredArticle?.title || 'দৈনিক ইংরেজি পত্রিকা পড়ুন'}
                    className="newspaper-breeze w-28 sm:w-32 h-36 sm:h-40 rounded-t-lg rounded-b-sm bg-[#FCF8EC] border border-[#3B2416]/20 shadow-xl p-2.5 flex flex-col justify-between text-left shrink-0 relative overflow-hidden"
                  >
                    <div>
                      <div className="border-t-2 border-b border-[#1F1A17] py-0.5 text-center">
                        <span className="font-serif font-bold text-[8px] sm:text-[9px] tracking-[0.14em] uppercase text-[#1F1A17] block truncate">
                          {featuredArticle?.source || 'THE CHRONICLE'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[7px] font-sans font-bold uppercase tracking-wider text-[#6E6259] border-b border-[#3B2416]/15 py-0.5 mt-0.5">
                        <span>DAILY EDITION</span>
                        <span className="text-[#E14B4B]">LIVE</span>
                      </div>
                      <p className="font-serif font-bold text-[9px] sm:text-[10px] leading-[1.2] text-[#1F1A17] line-clamp-3 mt-1.5">
                        {featuredArticle?.title || 'Fears mount over global climate targets'}
                      </p>
                    </div>

                    {/* Miniature 2-Column Newsprint Lines + CTA */}
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-2 gap-1.5 opacity-40" aria-hidden="true">
                        <div className="space-y-1">
                          <div className="h-0.5 bg-[#1F1A17] rounded-full w-full" />
                          <div className="h-0.5 bg-[#1F1A17] rounded-full w-5/6" />
                          <div className="h-0.5 bg-[#1F1A17] rounded-full w-full" />
                        </div>
                        <div className="space-y-1">
                          <div className="h-0.5 bg-[#1F1A17] rounded-full w-4/5" />
                          <div className="h-0.5 bg-[#1F1A17] rounded-full w-full" />
                          <div className="h-0.5 bg-[#1F1A17] rounded-full w-3/4" />
                        </div>
                      </div>
                      <span className="block text-center text-[9px] font-bold bg-[#1B6B5A] text-white rounded-full py-0.5 px-1.5">
                        পত্রিকা পড়ুন →
                      </span>
                    </div>
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 bottom-0 h-3 bg-gradient-to-t from-[#3B2416]/12 to-transparent"
                    />
                  </Link>

                  <div className="w-7 sm:w-9 h-36 sm:h-40 rounded-t-md bg-gradient-to-b from-[#3B82F6] to-[#1D4ED8] shadow-md relative overflow-hidden">
                    <div className="w-full h-2 bg-amber-300/60 absolute top-5" />
                    <div className="w-full h-2 bg-amber-300/60 absolute bottom-6" />
                  </div>
                  <div className="w-7 sm:w-8 h-32 sm:h-36 rounded-t-md bg-gradient-to-b from-[#8B5CF6] to-[#6D28D9] shadow-md relative overflow-hidden">
                    <div className="w-full h-1.5 bg-white/25 absolute top-6" />
                  </div>
                  <div className="w-6 sm:w-8 h-28 sm:h-32 rounded-t-md bg-gradient-to-b from-[#1B6B5A] to-[#114B3F] shadow-md relative overflow-hidden">
                    <div className="w-full h-1.5 bg-[#F4B41A]/60 absolute top-4" />
                  </div>

                  <Link
                    to={heroFeaturedBook?.href || '/articles?category=story'}
                    className="ml-2 sm:ml-3 -rotate-6 hover:rotate-0 hover:-translate-y-2 transition-all duration-300 w-36 sm:w-44 h-52 sm:h-60 rounded-r-xl rounded-l-sm shadow-2xl relative overflow-hidden border border-black/15 block shrink-0 bg-gradient-to-br from-[#B93822] via-[#8C2314] to-[#5C131F]"
                  >
                    {heroFeaturedBook?.cover_url ? (
                      <img
                        src={upgradeCoverUrl(heroFeaturedBook.cover_url)}
                        alt={heroFeaturedBook.title}
                        className="w-full h-full object-cover block"
                      />
                    ) : (
                      <div className="w-full h-full p-4 flex flex-col justify-between text-center">
                        <span className="text-[9px] font-bold uppercase tracking-widest text-amber-200">
                          ENGLIPRO LIBRARY
                        </span>
                        <div className="my-auto space-y-1.5">
                          <p className="font-serif text-xs sm:text-sm font-bold text-amber-50 leading-tight line-clamp-3">
                            {heroFeaturedBook?.title || 'The Apology of Socrates'}
                          </p>
                          <div className="w-8 h-[2px] bg-amber-300/70 mx-auto rounded-full" />
                        </div>
                        <span className="text-[9px] font-semibold text-amber-100/90 truncate">
                          {heroFeaturedBook?.author || 'Plato'}
                        </span>
                      </div>
                    )}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 w-2.5 bg-gradient-to-r from-black/40 to-transparent"
                    />
                    <span className="absolute bottom-2 inset-x-2 text-center text-[10px] font-bold bg-black/50 backdrop-blur-sm text-amber-100 rounded-full py-0.5 px-2">
                      পড়তে ক্লিক করো →
                    </span>
                  </Link>
                </div>

                {/* 3D Beveled Wooden Ledge */}
                <div className="wood-ledge w-full h-5 rounded-full relative z-10 -mt-1" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── 2. 3-STEP FLOW SECTION (Warm Cream, max-w-7xl) ───────────────── */}
      <section className="py-16 sm:py-20 bg-[#FAF6F0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="mb-10 sm:mb-12">
            <div className="text-sm font-bold text-[#E14B4B] mb-1.5">কীভাবে শিখবে</div>
            <h2 className="text-3xl sm:text-4xl font-bold text-[#1F1A17] tracking-tight">
              তিন ধাপে সব শেখা কানেক্টেড
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8">
            <Link to="/articles" className="warm-card p-6 sm:p-7 relative block group">
              <div className="absolute -top-3.5 -right-3 w-9 h-9 rounded-full bg-[#E8A317] text-white font-bold text-base flex items-center justify-center shadow-md">
                ১
              </div>
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mb-5">
                <BookOpen size={24} />
              </div>
              <h3 className="text-xl font-bold text-[#1F1A17] group-hover:text-[#1B6B5A] transition-colors mb-2">
                বই বা পত্রিকা বাছো
              </h3>
              <p className="text-sm sm:text-[15px] text-[#5C5047] leading-relaxed">
                তাক থেকে ক্লাসিক বই বা আজকের ইংরেজি পত্রিকা খোলো। পড়ার সময় যেকোনো অজানা শব্দে ট্যাপ করলেই বাংলা অর্থ ভেসে উঠবে।
              </p>
            </Link>

            <Link to="/daily-words" className="warm-card p-6 sm:p-7 relative block group">
              <div className="absolute -top-3.5 -right-3 w-9 h-9 rounded-full bg-[#E8A317] text-white font-bold text-base flex items-center justify-center shadow-md">
                ২
              </div>
              <div className="w-12 h-12 rounded-2xl bg-teal-100 text-[#1B6B5A] flex items-center justify-center mb-5">
                <BookmarkPlus size={24} />
              </div>
              <h3 className="text-xl font-bold text-[#1F1A17] group-hover:text-[#1B6B5A] transition-colors mb-2">
                শব্দ ভল্টে সেভ করো
              </h3>
              <p className="text-sm sm:text-[15px] text-[#5C5047] leading-relaxed">
                এক ক্লিকেই নতুন শব্দ তোমার ব্যক্তিগত ভল্টে জমা হবে। Leitner স্পেসড রিপিটিশন ({leitnerIntervalText} দিন) সঠিক সময়ে মনে করিয়ে দেবে।
              </p>
            </Link>

            <Link to="/quiz" className="warm-card p-6 sm:p-7 relative block group">
              <div className="absolute -top-3.5 -right-3 w-9 h-9 rounded-full bg-[#E8A317] text-white font-bold text-base flex items-center justify-center shadow-md">
                ৩
              </div>
              <div className="w-12 h-12 rounded-2xl bg-rose-100 text-[#E14B4B] flex items-center justify-center mb-5">
                <Trophy size={24} />
              </div>
              <h3 className="text-xl font-bold text-[#1F1A17] group-hover:text-[#1B6B5A] transition-colors mb-2">
                কুইজ খেলো, দক্ষ হও
              </h3>
              <p className="text-sm sm:text-[15px] text-[#5C5047] leading-relaxed">
                প্রতিদিন মাত্র ৫ মিনিটের MCQ, ফ্ল্যাশকার্ড আর রিভিউ সেশনে শব্দগুলো স্থায়ীভাবে আয়ত্ত করে নাও।
              </p>
            </Link>
          </div>
        </div>
      </section>

      {/* ── 3. FEATURE HIGHLIGHTS (Full-Width Warm Sand #F2EAE0) ─────────── */}
      <section className="py-16 sm:py-20 bg-[#F2EAE0]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="mb-10 sm:mb-12">
            <div className="text-sm font-bold text-[#E14B4B] mb-1.5">পাঠে যা থাকে</div>
            <h2 className="text-3xl sm:text-4xl font-bold text-[#1F1A17] tracking-tight">
              প্রতিটি পাঠ যেন একটি ছোট অভিযান
            </h2>
            <p className="text-[#5C5047] mt-2 text-base">
              শুধু শব্দ মুখস্থ নয় — কনটেক্সট, উচ্চারণ আর নিয়মিত অনুশীলনের পূর্ণাঙ্গ অভিজ্ঞতা।
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            <Link
              to={featuredArticle?.id ? `/article/${featuredArticle.id}` : '/articles'}
              className="warm-card p-6 border-t-4 border-t-[#E14B4B] block"
            >
              <div className="w-11 h-11 rounded-xl bg-rose-100 text-[#E14B4B] flex items-center justify-center mb-4">
                <MousePointerClick size={20} />
              </div>
              <h3 className="text-lg font-bold text-[#1F1A17] mb-1.5">ট্যাপ-টু-ট্রান্সলেট</h3>
              <p className="text-sm text-[#5C5047] leading-relaxed">
                পড়ার ছন্দ না হারিয়ে যেকোনো ইংরেজি শব্দে ট্যাপ করলেই তাৎক্ষণিক বাংলা অর্থ, সমার্থক ও উদাহরণ।
              </p>
            </Link>

            <Link
              to="/daily-words?tab=review"
              className="warm-card p-6 border-t-4 border-t-[#4F46E5] block"
            >
              <div className="w-11 h-11 rounded-xl bg-indigo-100 text-[#4F46E5] flex items-center justify-center mb-4">
                <Layers size={20} />
              </div>
              <h3 className="text-lg font-bold text-[#1F1A17] mb-1.5">লেইটনার ফ্ল্যাশকার্ড</h3>
              <p className="text-sm text-[#5C5047] leading-relaxed">
                বৈজ্ঞানিক স্পেসড রিপিটিশন ({leitnerIntervalText} দিন) পদ্ধতিতে ভুলে যাওয়ার আগেই রিভিশন।
              </p>
            </Link>

            <Link
              to="/articles?category=newspaper"
              className="warm-card p-6 border-t-4 border-t-[#1B6B5A] block"
            >
              <div className="w-11 h-11 rounded-xl bg-teal-100 text-[#1B6B5A] flex items-center justify-center mb-4">
                <Newspaper size={20} />
              </div>
              <h3 className="text-lg font-bold text-[#1F1A17] mb-1.5">দৈনিক ইংরেজি পত্রিকা</h3>
              <p className="text-sm text-[#5C5047] leading-relaxed">
                BCS ও IELTS উপযোগী সম্পাদকীয়, সাথে ৪টি শান্ত রিডার থিম ও তোমার জানা শব্দের ম্যাচ হার।
              </p>
            </Link>

            <Link to="/quiz" className="warm-card p-6 border-t-4 border-t-[#9333EA] block">
              <div className="w-11 h-11 rounded-xl bg-purple-100 text-[#9333EA] flex items-center justify-center mb-4">
                <Brain size={20} />
              </div>
              <h3 className="text-lg font-bold text-[#1F1A17] mb-1.5">স্মার্ট কুইজ ইঞ্জিন</h3>
              <p className="text-sm text-[#5C5047] leading-relaxed">
                অর্থ যাচাই, সমার্থক শব্দ ও দুর্বল শব্দের ওপর আলাদা অনুশীলন করে প্রস্তুতি ঝালিয়ে নাও।
              </p>
            </Link>

            <button
              type="button"
              onClick={() => setWotdPopupOpen(true)}
              className="warm-card p-6 border-t-4 border-t-[#10B981] text-left w-full block"
            >
              <div className="w-11 h-11 rounded-xl bg-emerald-100 text-[#10B981] flex items-center justify-center mb-4">
                <Volume2 size={20} />
              </div>
              <h3 className="text-lg font-bold text-[#1F1A17] mb-1.5">অডিও উচ্চারণ ও WOTD</h3>
              <p className="text-sm text-[#5C5047] leading-relaxed">
                প্রতিটি শব্দের সঠিক IPA ও নেটিভ অডিও উচ্চারণ, সাথে আজকের শব্দ ({featuredWord?.word || 'eloquent'})।
              </p>
            </button>

            <Link to="/words" className="warm-card p-6 border-t-4 border-t-[#E8A317] block">
              <div className="w-11 h-11 rounded-xl bg-amber-100 text-[#D97706] flex items-center justify-center mb-4">
                <Target size={20} />
              </div>
              <h3 className="text-lg font-bold text-[#1F1A17] mb-1.5">ব্যক্তিগত শব্দ ভল্ট</h3>
              <p className="text-sm text-[#5C5047] leading-relaxed">
                দৈনিক শব্দ লক্ষ্য আর স্ট্রিক ট্র্যাকারের মাধ্যমে প্রতিদিন একটু একটু করে এগিয়ে যাও।
              </p>
            </Link>
          </div>
        </div>
      </section>

      {/* ── 4. SIGNATURE FULL-WIDTH WOODEN BOOKSHELF ("আমার বইয়ের তাক") ──── */}
      <HomeSmartCabinet
        books={books}
        articles={articles}
        vocabTracks={VOCAB_TRACKS}
        savedWordsCount={savedWordsCount}
        loading={homeLoading}
      />

      {/* ── 5. WARM CREAM SPOTLIGHT & INTERACTIVE DAILY QUIZ ────────────────── */}
      <section id="daily-quiz" className="scroll-mt-16 bg-[#FAF6F0] text-[#1F1A17] py-16 sm:py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left Column: Spotlight Copy, Quote, Real Daily Goal & Weekly Rhythm */}
            <div className="lg:col-span-5 space-y-6">
              <div className="text-xs sm:text-sm font-bold text-[#E14B4B] tracking-wider uppercase">
                প্রতিদিনের অনুশীলন
              </div>
              <h2 className="text-3xl sm:text-4xl font-bold leading-tight text-[#1F1A17]">
                মাত্র ৫ মিনিটের কুইজ, হাজার শব্দের দখল
              </h2>
              <blockquote className="border-l-4 border-[#1B6B5A] pl-4 italic text-[#5C5047] text-base leading-relaxed">
                &ldquo;প্রতিদিন {toBnDigits(currentDailyGoal)}টি নতুন শব্দ কনটেক্সটে পড়া আর ৫ মিনিট রিভিশন — এটাই ইংরেজিতে সাবলীল হওয়ার সবচেয়ে কার্যকর উপায়।&rdquo;
              </blockquote>

              {/* Real Live Daily Word Goal Card (Warm White Card) */}
              <div className="warm-card p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-[#E6F4EF] text-[#1B6B5A] flex items-center justify-center shrink-0">
                      <Target size={19} />
                    </div>
                    <div>
                      <div className="text-xs text-[#6E6259] font-medium">আজকের শব্দ লক্ষ্য</div>
                      <div className="text-lg font-bold tabular-nums text-[#1F1A17]">
                        {toBnDigits(learnedToday)} / {toBnDigits(goal || 10)}টি শব্দ
                      </div>
                    </div>
                  </div>
                  <div className="px-3 py-1 rounded-full bg-amber-100 border border-amber-300/60 text-amber-800 text-xs font-bold tabular-nums">
                    {toBnDigits(streak)} দিন স্ট্রিক
                  </div>
                </div>

                <div className="w-full h-2.5 rounded-full bg-[#F2EAE0] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#1B6B5A] to-[#2BB673] transition-all duration-500"
                    style={{
                      width: `${Math.min(100, Math.round((learnedToday / (goal || 10)) * 100))}%`,
                    }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-[#6E6259]">
                    {doneToday
                      ? 'আজকের দৈনিক লক্ষ্য সম্পন্ন হয়েছে!'
                      : revisionRemaining > 0
                        ? `${toBnDigits(revisionRemaining)}টি শব্দ রিভিশন বাকি আছে`
                        : `আর ${toBnDigits(Math.max(0, (goal || 10) - learnedToday))}টি শব্দ শিখলেই লক্ষ্য পূরণ!`}
                  </p>
                  {user ? (
                    <div className="inline-flex items-center gap-1">
                      {([5, 10, 20] as const).map((val) => {
                        const active = currentDailyGoal === val
                        return (
                          <button
                            key={val}
                            type="button"
                            disabled={updatingGoal}
                            onClick={() => void handleQuickDailyGoalChange(val)}
                            className={`press px-2.5 py-0.5 rounded-full text-[11px] font-bold border transition-colors disabled:opacity-60 ${
                              active
                                ? 'bg-[#1B6B5A] text-white border-[#1B6B5A]'
                                : 'bg-[#FAF6F0] text-[#5C5047] border-[#3B2416]/15 hover:border-[#1B6B5A]/40'
                            }`}
                          >
                            {toBnDigits(val)}টি
                          </button>
                        )
                      })}
                    </div>
                  ) : (
                    <Link to="/more" className="text-xs font-bold text-[#1B6B5A] hover:underline">
                      লক্ষ্য সেট করুন →
                    </Link>
                  )}
                </div>

                {goalFeedback && (
                  <p className="text-xs font-semibold text-[#1B6B5A]">{goalFeedback}</p>
                )}

                {/* Weekly 7-Day Rhythm inside Goal Card */}
                <div className="pt-3 border-t border-[#3B2416]/10">
                  <div className="flex items-center justify-between text-[11px] text-[#6E6259] mb-2">
                    <span className="font-semibold">সাপ্তাহিক চর্চা</span>
                    <span>
                      {user ? `${toBnDigits(activeDaysCount)}/৭ দিন সক্রিয়` : 'লগইন করলে ট্র্যাক হবে'}
                    </span>
                  </div>
                  <div className="grid grid-cols-7 gap-1.5 text-center">
                    {weeklyDays.map((day) => (
                      <div key={day.dateIso} className="flex flex-col items-center gap-1">
                        <span
                          className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                            day.active && day.isToday
                              ? 'bg-[#C6F68D] text-[#1F1A17] ring-2 ring-[#1B6B5A]'
                              : day.active
                                ? 'bg-[#1B6B5A] text-white'
                                : day.isToday
                                  ? 'bg-[#E6F4EF] border-2 border-[#1B6B5A] text-[#1B6B5A]'
                                  : 'bg-[#F2EAE0] text-[#6E6259]'
                          }`}
                        >
                          {day.active ? <Check size={12} strokeWidth={2.6} /> : '–'}
                        </span>
                        <span
                          className={`text-[11px] ${
                            day.isToday ? 'font-bold text-[#1B6B5A]' : 'text-[#6E6259]'
                          }`}
                        >
                          {day.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Interactive Quick MCQ Quiz Widget (Clean White Card) */}
            <div className="lg:col-span-7 space-y-4">
              <div className="bg-white border border-[#3B2416]/10 rounded-3xl p-6 sm:p-8 shadow-xl shadow-[#3B2416]/5">
                <div className="flex items-center justify-between mb-6">
                  <span className="px-3.5 py-1 rounded-full bg-[#E6F4EF] text-[#1B6B5A] text-xs font-bold inline-flex items-center gap-1.5">
                    <Zap size={14} /> দ্রুত শব্দ যাচাই (Quick MCQ)
                  </span>
                  <span className="text-xs font-semibold text-[#6E6259]">
                    ১-মিনিট অনুশীলন
                  </span>
                </div>

                {currentQuickQ ? (
                  <>
                    <div className="flex items-center justify-between gap-4 mb-6">
                      <div>
                        <div className="text-xs text-[#6E6259] mb-1">
                          এই শব্দটির সঠিক বাংলা অর্থ কোনটি?
                        </div>
                        <h3 className="font-serif text-3xl sm:text-4xl font-bold text-[#1F1A17]">
                          {currentQuickQ.word}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => playPronunciation(currentQuickQ.word)}
                        className="w-12 h-12 rounded-2xl bg-[#E6F4EF] hover:bg-[#1B6B5A] text-[#1B6B5A] hover:text-white flex items-center justify-center transition-all active:scale-95"
                        title="উচ্চারণ শোনো"
                        aria-label="উচ্চারণ শুনুন"
                      >
                        <Volume2 size={20} />
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      {currentQuickQ.options.map((opt, idx) => {
                        const answered = quickChoice !== null
                        let btnClass =
                          'bg-[#FAF6F0] hover:bg-[#F2EAE0] border-[#3B2416]/12 text-[#1F1A17]'
                        if (answered) {
                          if (idx === currentQuickQ.correctIndex) {
                            btnClass =
                              'bg-[#E6F4EF] border-[#1B6B5A] text-[#1B6B5A] font-bold'
                          } else if (idx === quickChoice) {
                            btnClass =
                              'bg-rose-50 border-[#E14B4B] text-[#E14B4B] font-bold'
                          } else {
                            btnClass = 'bg-[#FAF6F0] border-[#3B2416]/10 text-[#6E6259] opacity-60'
                          }
                        }

                        return (
                          <button
                            key={`${currentQuickQ.id}_${idx}`}
                            type="button"
                            onClick={() => {
                              if (quickChoice === null) setQuickChoice(idx)
                            }}
                            className={`p-4 rounded-2xl border text-left text-sm sm:text-base font-semibold transition-all flex items-center gap-2.5 ${btnClass}`}
                          >
                            <span
                              className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                                answered && idx === currentQuickQ.correctIndex
                                  ? 'bg-[#1B6B5A] text-white'
                                  : answered && idx === quickChoice
                                    ? 'bg-[#E14B4B] text-white'
                                    : 'bg-white border border-[#3B2416]/15 text-[#5C5047]'
                              }`}
                            >
                              {['ক', 'খ', 'গ', 'ঘ'][idx] ?? idx + 1}
                            </span>
                            <span className="flex-1 leading-snug">{opt}</span>
                          </button>
                        )
                      })}
                    </div>
                  </>
                ) : (
                  <div className="py-8 text-sm text-[#6E6259]">
                    শব্দভাণ্ডার লোড হলেই দ্রুত যাচাই চালু হবে।
                  </div>
                )}

                <div className="mt-6 pt-5 border-t border-[#3B2416]/10 flex flex-wrap items-center justify-between gap-3">
                  <Link
                    to="/quiz"
                    className="text-xs sm:text-sm font-bold text-[#1B6B5A] hover:underline"
                  >
                    পূর্ণ কুইজ ইঞ্জিন খুলুন →
                  </Link>
                  {quickChoice !== null ? (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickIdx((i) => i + 1)
                        setQuickChoice(null)
                      }}
                      className="px-5 py-2 rounded-full bg-[#1B6B5A] hover:bg-[#145547] text-white text-xs sm:text-sm font-bold transition-all active:scale-95"
                    >
                      পরবর্তী প্রশ্ন →
                    </button>
                  ) : (
                    <span className="text-xs sm:text-sm text-[#6E6259]">
                      সঠিক উত্তর বেছে নিন
                    </span>
                  )}
                </div>
              </div>

              {/* 1-Tap Vocab Track Shortcuts */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs font-bold text-[#6E6259] mr-1">ট্র্যাক:</span>
                {VOCAB_TRACKS.map((track) => (
                  <Link
                    key={track.id}
                    to={`/daily-words?track=${encodeURIComponent(track.id)}`}
                    className="px-3.5 py-1.5 rounded-full bg-white hover:bg-[#1B6B5A] border border-[#3B2416]/12 text-xs font-bold text-[#1F1A17] hover:text-white shadow-sm transition-colors"
                  >
                    {track.labelBn}
                  </Link>
                ))}
                <Link
                  to="/words"
                  className="px-3.5 py-1.5 rounded-full bg-amber-100 hover:bg-[#F4B41A] border border-amber-300/60 text-xs font-bold text-amber-900 transition-colors"
                >
                  সেভড ভল্ট ({toBnDigits(savedWordsCount)})
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── 6. FULL-WIDTH DEEP EMERALD 4-COLUMN FOOTER ────────────────────── */}
      <footer className="bg-[#123D33] text-emerald-100/80 py-14 border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10 pb-10 border-b border-white/15">
            <div className="space-y-3">
              <div className="flex items-center gap-2.5 text-white">
                <div className="w-8 h-8 rounded-lg bg-[#F4B41A] text-[#1F1A17] flex items-center justify-center">
                  <BookOpen size={16} />
                </div>
                <span className="font-sans font-extrabold text-lg">EngliPro</span>
              </div>
              <p className="text-sm leading-relaxed text-emerald-100/75">
                বাংলাদেশের শিক্ষার্থীদের জন্য ক্লাসিক সাহিত্য, ইংরেজি পত্রিকা ও Leitner ৫-বক্সে ({leitnerIntervalText} দিন) স্মার্ট ভোকাবুলারি শেখার আধুনিক প্ল্যাটফর্ম।
              </p>
            </div>

            <div>
              <h4 className="text-white font-bold text-sm mb-3.5">প্ল্যাটফর্ম</h4>
              <ul className="space-y-2 text-sm">
                <li>
                  <Link to="/articles?category=story" className="hover:text-white transition-colors">
                    আমার বইয়ের তাক
                  </Link>
                </li>
                <li>
                  <Link to="/articles?category=newspaper" className="hover:text-white transition-colors">
                    দৈনিক পত্রিকা
                  </Link>
                </li>
                <li>
                  <Link to="/quiz" className="hover:text-white transition-colors">
                    কুইজ ইঞ্জিন
                  </Link>
                </li>
                <li>
                  <Link to="/daily-words?tab=review" className="hover:text-white transition-colors">
                    লেইটনার শব্দ ভল্ট
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="text-white font-bold text-sm mb-3.5">প্রস্তুতি</h4>
              <ul className="space-y-2 text-sm">
                <li>
                  <Link to="/ielts" className="hover:text-white transition-colors">
                    IELTS Vocabulary
                  </Link>
                </li>
                <li>
                  <Link to="/barrons-800" className="hover:text-white transition-colors">
                    Barron&apos;s 800 শব্দ
                  </Link>
                </li>
                <li>
                  <Link to="/articles" className="hover:text-white transition-colors">
                    সব পাঠ ও লাইব্রেরি
                  </Link>
                </li>
                <li>
                  <Link to="/revision" className="hover:text-white transition-colors">
                    দৈনিক রিভিশন
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="text-white font-bold text-sm mb-3.5">সহায়তা</h4>
              <ul className="space-y-2 text-sm">
                <li>
                  <Link to="/progress" className="hover:text-white transition-colors">
                    অগ্রগতি ও স্ট্রিক
                  </Link>
                </li>
                <li>
                  <Link to="/words" className="hover:text-white transition-colors">
                    সংরক্ষিত শব্দভাণ্ডার
                  </Link>
                </li>
                <li>
                  <Link to="/more" className="hover:text-white transition-colors">
                    দৈনিক লক্ষ্য ও সেটিংস
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-emerald-100/60">
            <span>© ২০২৬ EngliPro · বাংলায় ইংরেজি শেখার আধুনিক সঙ্গী</span>
            <span>স্বত্ব সংরক্ষিত</span>
          </div>
        </div>
      </footer>

      <WordPopup
        word={featuredWord?.word || 'eloquent'}
        contextSentence={wotdContextSentence || featuredWord?.example_en || null}
        sourceTitle="Word of the Day"
        sourceType="wotd"
        isOpen={wotdPopupOpen}
        onClose={() => setWotdPopupOpen(false)}
        onWordSaved={() => {
          void refreshSummary()
          void loadHomeData()
        }}
      />
    </div>
  )
}
