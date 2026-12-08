import { lazy, Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import {
  ChevronRight,
  Volume2,
  BookOpen,
  LogIn,
  LogOut,
  User,
  Newspaper,
  Eye,
  Plus,
  ChevronUp,
  Flame,
  Check,
  ArrowRight,
  CircleCheck,
  Target,
  Layers,
  Languages,
  BookOpenCheck,
  MoonStar,
  GraduationCap,
  MousePointerClick,
  CheckSquare,
  Sparkles,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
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
import { ProgressRing } from '../components/ui/ProgressRing'
import { Skeleton } from '../components/ui/Skeleton'
const AdminArticlesTab = lazy(() => import('./admin/AdminArticlesTab'))
const AdminBookTab = lazy(() => import('./admin/AdminBookTab'))

const TODAY = new Date().toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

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
    <span className="bg-leaf text-ink text-xs font-bold px-2.5 py-1 rounded-full">
      {label}
    </span>
  )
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

      const [artsRes, storyArtsRes, booksRes, chapsRes, wotdTodayRes, dictPoolRes] = await Promise.all([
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
          .select('id, word, bangla_meaning')
          .limit(16),
      ])

      if (artsRes.data) {
        setArticles(artsRes.data as Article[])
      }

      const chapterCounts: Record<string, number> = {}
      for (const ch of (chapsRes.data ?? []) as PublishedChapterRef[]) {
        chapterCounts[ch.book_id] = (chapterCounts[ch.book_id] ?? 0) + 1
      }

      const studioBooks: CabinetBookItem[] = (
        (booksRes.data ?? []) as PublishedBookRow[]
      ).map((b) => ({
        id: b.id,
        title: b.title,
        author: b.author,
        cover_url: b.cover_url,
        chapterCount: chapterCounts[b.id] ?? 0,
        readChaptersCount: 0,
        href: `/book/${b.id}`,
      }))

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

        let resumeChapterId: string | null = null
        let readChaptersCount = 0
        try {
          const rawResume = localStorage.getItem(
            `englipro_book_resume_${encodeURIComponent(bookTitle)}`,
          )
          if (rawResume) {
            const parsed = JSON.parse(rawResume) as Partial<{
              chapterId: string
              chapterIndex: number
            }>
            if (typeof parsed.chapterId === 'string' && parsed.chapterId.trim()) {
              resumeChapterId = parsed.chapterId
            }
            if (
              typeof parsed.chapterIndex === 'number' &&
              Number.isFinite(parsed.chapterIndex) &&
              parsed.chapterIndex > 0
            ) {
              readChaptersCount = Math.min(
                group.length,
                Math.trunc(parsed.chapterIndex),
              )
            }
          }
        } catch {
          // Ignore malformed or restricted storage
        }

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

  return (
    <div className="max-w-4xl w-full mx-auto bg-paper px-4 pt-2 pb-28 space-y-6 animate-fade-in">
      {/* ── Single Clean Top Header ───────────────────────────────────────── */}
      <header
        className={`md:hidden sticky top-0 z-30 -mx-4 px-4 py-3 flex items-center justify-between gap-2 transition-all duration-200 ${
          scrolled
            ? 'bg-paper/85 backdrop-blur-md border-b border-ink/5'
            : 'bg-transparent border-b border-transparent'
        }`}
      >
        <Link to="/" className="flex items-center gap-2.5 shrink-0 press">
          <div className="w-9 h-9 rounded-xl bg-brand text-leaf flex items-center justify-center font-serif font-bold text-lg shadow-e1">
            E
          </div>
          <div>
            <span className="font-serif font-semibold text-xl tracking-tight text-ink leading-none block">
              EngliPro
            </span>
            <span className="text-xs text-ink-3 font-medium hidden sm:block leading-tight">
              BCS · IELTS · Reading
            </span>
          </div>
        </Link>

        <div className="flex items-center gap-1.5">
          {isAdmin && (
            <div className="inline-flex items-center rounded-full bg-gold-soft border border-gold/25 p-0.5">
              <Link
                to="/admin"
                className="text-xs font-semibold px-2.5 py-1 rounded-full bg-brand text-white transition-colors"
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
                <span className="hidden sm:inline">Viewer</span>
              </button>
            </div>
          )}
          {user ? (
            <div className="flex items-center gap-1.5">
              <Link
                to="/more"
                className="text-xs font-semibold px-3 py-1.5 rounded-full bg-surface text-brand border border-ink/10 flex items-center gap-1.5 shadow-e1 press"
              >
                <User size={13} className="text-brand" />
                <span className="max-w-[78px] truncate">
                  {profile?.display_name || user.email?.split('@')[0]}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => void signOut()}
                title="লগআউট করুন"
                aria-label="লগআউট করুন"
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

      {/* ── Page Greeting ─────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between gap-2">
        <h1 className="font-serif text-[26px] sm:text-3xl font-semibold text-ink tracking-tight leading-tight">
          আজ কী পড়বেন?
        </h1>
      </div>

      {/* ── Inline Admin Quick-Add Bar (Hidden in Viewer Mode) ────────────── */}
      {isAdmin && (
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => setShowAdminUploader((v) => !v)}
            className="w-full py-3 px-4 rounded-card bg-leaf-soft hover:bg-leaf border border-brand/20 text-ink text-xs font-semibold flex items-center justify-between transition-colors shadow-e1 press"
          >
            <span className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-brand text-white flex items-center justify-center shrink-0">
                {showAdminUploader ? <ChevronUp size={14} /> : <Plus size={14} />}
              </span>
              <span>নতুন পত্রিকা, গল্পের বই বা প্যাসেজ যোগ করুন (Admin)</span>
            </span>
            <span className="text-xs font-semibold text-brand shrink-0">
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

              <Suspense fallback={<Skeleton className="h-40 w-full rounded-card" />}>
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

      {/* ── 1. HERO CARD ("আজকের সম্পাদকীয়") ─────────────────────────────── */}
      {homeLoading && !featuredArticle ? (
        <div className="rounded-[28px] overflow-hidden shadow-e2 border border-ink/10 bg-surface p-4 space-y-3.5">
          <Skeleton className="aspect-[16/9] w-full rounded-card" />
          <Skeleton className="h-6 w-4/5" />
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-10 w-36 rounded-full" />
        </div>
      ) : (
        <Link
          to={featuredArticle?.id ? `/article/${featuredArticle.id}` : '/article/today'}
          className="group press hover-lift block relative rounded-[28px] overflow-hidden shadow-e2 min-h-[265px] sm:min-h-[295px] bg-[#063D2F] border border-brand/20"
        >
          {featuredArticle?.cover_image ? (
            <img
              src={upgradeCoverUrl(featuredArticle.cover_image)}
              alt={featuredArticle.title}
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.style.display = 'none'
              }}
              className="img-zoom absolute inset-0 w-full h-full object-cover object-top"
              loading="lazy"
            />
          ) : (
            <div
              aria-hidden="true"
              className="img-zoom absolute inset-0 bg-gradient-to-br from-[#145341] via-[#0A5C46] to-[#052920]"
            />
          )}

          {/* Editorial Gradient Readability Overlay */}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#052920] via-[#084535]/72 to-[#07362A]/45 pointer-events-none"
          />

          <div className="relative z-10 min-h-[265px] sm:min-h-[295px] p-5 sm:p-6 flex flex-col justify-between">
            {/* Top Badges */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-white/15 text-white border border-white/20 backdrop-blur-sm">
                  আজকের সম্পাদকীয়
                </span>
                <HeroLevelBadge level={featuredArticle?.level} />
              </div>
              <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-black/25 text-white/90 backdrop-blur-sm">
                {toBnDigits(featuredArticle?.read_minutes || 5)} মিনিট পাঠ
              </span>
            </div>

            {/* Bottom Headline + CTA */}
            <div className="pt-8">
              <h2 className="font-serif text-[23px] sm:text-[29px] font-bold text-white leading-[1.22] tracking-tight max-w-2xl line-clamp-3">
                {featuredArticle?.title ||
                  "Bangladesh's Digital Transformation & Global Competitiveness"}
              </h2>
              <p className="text-xs sm:text-sm text-white/80 font-medium mt-2">
                {featuredArticle?.author || 'EngliPro Editorial Desk'} ·{' '}
                {featuredArticle?.published_at
                  ? new Date(featuredArticle.published_at).toLocaleDateString(
                      'en-GB',
                      { day: 'numeric', month: 'short', year: 'numeric' },
                    )
                  : TODAY}
              </p>

              <div className="mt-4">
                <span className="inline-flex items-center gap-1.5 py-2.5 px-5 rounded-full bg-surface group-hover:bg-leaf text-ink font-bold text-sm shadow-e1 transition-colors">
                  <span>পড়া শুরু করুন</span>
                  <ChevronRight size={16} strokeWidth={2.4} className="arrow-slide" />
                </span>
              </div>
            </div>
          </div>
        </Link>
      )}

      {/* ── 2. BENTO GRID (useDailySummary: Goal Ring + Streak + WOTD) ────── */}
      <div className="grid grid-cols-2 sm:grid-cols-12 gap-3.5 items-stretch">
        {/* Left Tall Emerald Goal Card */}
        <div className="group hover-lift col-span-1 sm:col-span-5 bg-gradient-to-b from-brand to-brand-800 rounded-[26px] p-4 sm:p-5 text-white flex flex-col justify-between shadow-e2 border border-white/10 min-w-0">
          <div>
            <p className="text-xs sm:text-sm font-semibold text-white/90">
              আজকের শব্দ লক্ষ্য
            </p>

            <div className="my-3 flex justify-center">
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

            <p className="text-center text-xs text-white/90 font-medium">
              শব্দ শেখা হয়েছে
            </p>
            {summaryLoading ? (
              <Skeleton className="w-24 h-3.5 bg-white/20 mx-auto mt-1" />
            ) : (
              <p className="text-center text-xs text-leaf font-semibold mt-0.5">
                {doneToday
                  ? 'লক্ষ্য সম্পন্ন ✓'
                  : `আর ${toBnDigits(Math.max(0, goal - learnedToday))}টি শব্দ বাকি`}
              </p>
            )}
          </div>

          <div className="mt-4 space-y-2">
            {!summaryLoading && revisionRemaining > 0 && (
              <div className="w-full py-1.5 px-2.5 rounded-full bg-gold-soft text-gold-ink text-xs font-bold text-center">
                {toBnDigits(revisionRemaining)}টি শব্দ রিভিশন বাকি
              </div>
            )}
            <Link
              to={revisionRemaining > 0 ? '/daily-words?tab=review' : '/daily-words'}
              className="press w-full py-2.5 px-3 rounded-full bg-leaf hover:brightness-95 text-ink text-xs sm:text-sm font-bold text-center block shadow-e1 transition"
            >
              {!summaryLoading && revisionRemaining > 0
                ? `রিভিশন করুন (${toBnDigits(Math.min(revisionRemaining, 10))}টি)`
                : !summaryLoading && doneToday
                  ? 'আজকের লক্ষ্য সম্পন্ন ✓'
                  : 'শব্দ শুরু করুন'}
            </Link>
          </div>
        </div>

        {/* Right Column: Streak + Word of the Day */}
        <div className="col-span-1 sm:col-span-7 flex flex-col gap-3.5 min-w-0">
          {/* Streak Card */}
          <Link
            to="/progress"
            className="group press hover-lift bg-gold-soft border border-gold/25 hover:border-gold/60 rounded-[24px] p-4 sm:p-5 flex-1 flex flex-col justify-between shadow-e1 min-w-0"
          >
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs sm:text-sm font-bold text-gold-ink">
                ধারাবাহিকতা
              </p>
              <span
                className={`w-9 h-9 rounded-full bg-gold/15 border border-gold/30 flex items-center justify-center text-gold-ink shrink-0 ${
                  !summaryLoading && doneToday ? 'streak-done' : ''
                }`}
              >
                <Flame size={17} />
              </span>
            </div>

            {summaryLoading ? (
              <div className="space-y-2 mt-2">
                <Skeleton className="h-8 w-20 bg-gold/20" />
                <Skeleton className="h-5 w-24 rounded-full bg-gold/20" />
              </div>
            ) : (
              <>
                <div className="my-2 flex items-baseline gap-1.5">
                  <span className="font-sans text-3xl font-bold text-ink tabular-nums leading-none">
                    {streak}
                  </span>
                  <span className="text-sm font-bold text-ink-2">দিন</span>
                </div>

                <div>
                  {doneToday ? (
                    <span className="inline-flex items-center px-3 py-1 rounded-full bg-leaf text-ink text-xs font-bold border border-brand/15">
                      আজ সম্পন্ন ✓
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-3 py-1 rounded-full bg-surface-2 text-ink-3 text-xs font-semibold">
                      আজকের কাজ বাকি
                    </span>
                  )}
                </div>
              </>
            )}
          </Link>

          {/* Word of the Day Card */}
          <div
            role="button"
            tabIndex={0}
            onClick={() => setWotdPopupOpen(true)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setWotdPopupOpen(true)
              }
            }}
            className="group hover-lift bg-surface rounded-[24px] p-4 sm:p-5 border border-ink/10 hover:border-brand/40 shadow-e1 flex-1 flex flex-col justify-between cursor-pointer text-left min-w-0"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold tracking-wider uppercase text-ink-3">
                Word of the Day
              </span>
              {featuredWord && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    playPronunciation(featuredWord.word)
                  }}
                  aria-label="উচ্চারণ শুনুন"
                  title="উচ্চারণ শুনুন"
                  className="press w-9 h-9 rounded-full bg-brand-50 hover:bg-brand text-brand hover:text-white flex items-center justify-center transition-colors shrink-0"
                >
                  <Volume2 size={16} />
                </button>
              )}
            </div>

            <div className="my-1.5 min-w-0">
              {homeLoading && !featuredWord ? (
                <div className="space-y-2">
                  <Skeleton className="h-6 w-24" />
                  <Skeleton className="h-4 w-full" />
                </div>
              ) : (
                <>
                  <p className="font-serif text-2xl font-bold text-ink group-hover:text-brand transition-colors leading-tight break-words">
                    {featuredWord?.word || 'eloquent'}
                  </p>
                  <p className="text-xs sm:text-sm text-ink-2 mt-1 font-medium line-clamp-2">
                    {featuredWord?.bangla_meaning || 'বাগ্মী, প্রাঞ্জল ও সুবক্তা'}
                  </p>
                </>
              )}
            </div>

            <span className="inline-flex items-center gap-1 text-xs font-bold text-brand w-fit mt-1">
              <span>বিস্তারিত</span>
              <ArrowRight size={14} className="arrow-slide" />
            </span>
          </div>
        </div>
      </div>

      {/* ── 3. SMART 3-TAB CABINET (বই · পত্রিকা · শব্দ ভল্ট) ─────────────── */}
      <HomeSmartCabinet
        books={books}
        articles={articles}
        vocabTracks={VOCAB_TRACKS}
        savedWordsCount={savedWordsCount}
        loading={homeLoading}
      />

      {/* ── 4. INTERACTIVE 2-COLUMN ROW (12-col: 7 + 5) ──────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
        {/* Left (7 cols): Compact 1-Question Quick Check (Zero SRS mutation) */}
        <div className="md:col-span-7 bg-surface rounded-[26px] p-5 border border-ink/10 shadow-e1 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-50 text-brand text-xs font-bold">
                <CircleCheck size={14} />
                <span>দ্রুত শব্দ যাচাই</span>
              </span>
              <span className="text-xs font-semibold text-ink-3">
                ১-মিনিট অনুশীলন
              </span>
            </div>

            {currentQuickQ ? (
              <>
                <div className="flex items-baseline justify-between gap-2 mb-3">
                  <h3 className="font-serif text-2xl font-bold text-ink">
                    {currentQuickQ.word}
                  </h3>
                  <button
                    type="button"
                    onClick={() => playPronunciation(currentQuickQ.word)}
                    aria-label="উচ্চারণ শুনুন"
                    className="press w-8 h-8 rounded-full bg-brand-50 text-brand flex items-center justify-center shrink-0"
                  >
                    <Volume2 size={14} />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {currentQuickQ.options.map((opt, idx) => {
                    const answered = quickChoice !== null
                    let btnClass =
                      'bg-paper border-ink/10 text-ink hover:border-brand/50'
                    if (answered) {
                      if (idx === currentQuickQ.correctIndex) {
                        btnClass = 'bg-leaf-soft border-brand text-ink font-bold'
                      } else if (idx === quickChoice) {
                        btnClass = 'bg-terra-soft border-terra text-terra'
                      } else {
                        btnClass = 'bg-paper border-ink/10 opacity-55'
                      }
                    }

                    return (
                      <button
                        key={`${currentQuickQ.id}_${idx}`}
                        type="button"
                        onClick={() => {
                          if (quickChoice === null) setQuickChoice(idx)
                        }}
                        className={`press text-left px-3.5 py-2.5 rounded-xl border text-xs font-medium transition-colors ${btnClass}`}
                      >
                        {opt}
                      </button>
                    )
                  })}
                </div>
              </>
            ) : (
              <div className="py-4 text-xs text-ink-3">
                শব্দভাণ্ডার লোড হলেই দ্রুত যাচাই চালু হবে।
              </div>
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-ink/10 flex items-center justify-between gap-2">
            <Link
              to="/quiz"
              className="press text-xs font-bold text-brand hover:underline"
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
                className="press px-3.5 py-1.5 rounded-full bg-brand text-white text-xs font-bold"
              >
                পরের প্রশ্ন →
              </button>
            ) : (
              <span className="text-xs text-ink-3">সঠিক অর্থ বেছে নিন</span>
            )}
          </div>
        </div>

        {/* Right (5 cols): Real Weekly Practice Rhythm + Dynamic VOCAB_TRACKS */}
        <div className="md:col-span-5 bg-surface rounded-[26px] p-5 border border-ink/10 shadow-e1 flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between gap-2 mb-3">
              <span className="text-xs font-bold text-brand">সাপ্তাহিক চর্চা</span>
              <span className="text-xs font-semibold text-ink-3">
                {user
                  ? `${toBnDigits(activeDaysCount)}/৭ দিন সক্রিয়`
                  : 'লগইন করলে ট্র্যাক হবে'}
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1.5 text-center">
              {weeklyDays.map((day) => (
                <div key={day.dateIso} className="flex flex-col items-center gap-1">
                  <span
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold ${
                      day.active && day.isToday
                        ? 'bg-leaf text-ink ring-2 ring-brand'
                        : day.active
                          ? 'bg-brand text-leaf'
                          : day.isToday
                            ? 'border border-dashed border-brand text-brand'
                            : 'bg-surface-2 text-ink-3'
                    }`}
                  >
                    {day.active ? <Check size={14} strokeWidth={2.6} /> : '–'}
                  </span>
                  <span
                    className={`text-xs ${
                      day.isToday ? 'font-bold text-brand' : 'text-ink-3'
                    }`}
                  >
                    {day.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 1-Tap Word Vault Track Shortcuts (Dynamic VOCAB_TRACKS + Saved Words) */}
          <div className="pt-3.5 border-t border-ink/10 space-y-2">
            <span className="text-xs font-bold text-ink-3 block">
              শব্দ ভল্ট ট্র্যাক (১-ট্যাপ)
            </span>
            <div className="flex flex-wrap gap-2">
              {VOCAB_TRACKS.map((track, idx) => (
                <Link
                  key={track.id}
                  to={`/daily-words?track=${encodeURIComponent(track.id)}`}
                  className={`press px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${
                    idx % 2 === 0
                      ? 'bg-brand-50 hover:bg-brand text-brand hover:text-white'
                      : 'bg-gold-soft hover:bg-gold text-gold-ink hover:text-ink'
                  }`}
                >
                  {track.labelBn}
                </Link>
              ))}
              <Link
                to="/daily-words?tab=learned"
                className="press px-3 py-1.5 rounded-full bg-surface-2 hover:bg-ink hover:text-white text-ink text-xs font-bold transition-colors"
              >
                সেভড শব্দ
              </Link>
            </div>
          </div>
        </div>
      </div>

      {/* ── 5A. THREE STEPS IN CONTEXT ──────────────────────────────────── */}
      <section className="pt-2 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <span className="text-xs font-bold text-terra tracking-wide block mb-1">
              কীভাবে শিখবে
            </span>
            <h2 className="font-bold text-2xl sm:text-[28px] text-ink leading-tight tracking-tight">
              তিন ধাপে শব্দ শেখো <span className="hl-mark">কনটেক্সটে</span>
            </h2>
          </div>
          <Link
            to="/daily-words?tab=review"
            className="group press text-xs font-bold text-brand inline-flex items-center gap-1"
          >
            <span>Leitner রিভিশন দেখুন</span>
            <ArrowRight size={14} className="arrow-slide" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-5 pt-2">
          <Link
            to="/articles"
            className="art-card press group relative text-left p-6 pt-7 flex flex-col justify-between"
          >
            <span className="absolute -top-3.5 right-5 w-9 h-9 rounded-full bg-[#F59E0B] text-ink font-bold text-sm flex items-center justify-center shadow-md ring-4 ring-paper">
              ১
            </span>
            <div className="mb-4 w-11 h-11 rounded-2xl bg-sky-100 text-sky-800 border border-ink/10 flex items-center justify-center">
              <BookOpen size={22} />
            </div>
            <div>
              <h3 className="font-bold text-base sm:text-lg text-ink group-hover:text-brand transition-colors">
                বই বা পত্রিকা বাছো
              </h3>
              <p className="text-xs sm:text-[13px] text-ink-3 mt-2 leading-relaxed">
                আলাদা তালিকা মুখস্থ না করে গল্পের বই, ক্লাসিক সাহিত্য বা সম্পাদকীয় খুলে স্বাভাবিকভাবে পড়া শুরু করো।
              </p>
            </div>
          </Link>

          <Link
            to={featuredArticle?.id ? `/article/${featuredArticle.id}` : '/article/today'}
            className="art-card press group relative text-left p-6 pt-7 flex flex-col justify-between"
          >
            <span className="absolute -top-3.5 right-5 w-9 h-9 rounded-full bg-[#F59E0B] text-ink font-bold text-sm flex items-center justify-center shadow-md ring-4 ring-paper">
              ২
            </span>
            <div className="mb-4 w-11 h-11 rounded-2xl bg-pink-100 text-pink-800 border border-ink/10 flex items-center justify-center">
              <MousePointerClick size={22} />
            </div>
            <div>
              <h3 className="font-bold text-base sm:text-lg text-ink group-hover:text-brand transition-colors">
                শব্দে ট্যাপ করে সেভ করো
              </h3>
              <p className="text-xs sm:text-[13px] text-ink-3 mt-2 leading-relaxed">
                যেকোনো অজানা ইংরেজি শব্দে চাপ দিলেই বাংলা অর্থ, IPA ও অডিও উচ্চারণ আসবে — এক ক্লিকেই ভল্টে সেভ।
              </p>
            </div>
          </Link>

          <Link
            to="/daily-words?tab=review"
            className="art-card press group relative text-left p-6 pt-7 flex flex-col justify-between"
          >
            <span className="absolute -top-3.5 right-5 w-9 h-9 rounded-full bg-[#F59E0B] text-ink font-bold text-sm flex items-center justify-center shadow-md ring-4 ring-paper">
              ৩
            </span>
            <div className="mb-4 w-11 h-11 rounded-2xl bg-indigo-100 text-indigo-800 border border-ink/10 flex items-center justify-center">
              <GraduationCap size={22} />
            </div>
            <div>
              <h3 className="font-bold text-base sm:text-lg text-ink group-hover:text-brand transition-colors">
                রিভিশন ও কুইজ দাও
              </h3>
              <p className="text-xs sm:text-[13px] text-ink-3 mt-2 leading-relaxed">
                সেভ করা শব্দগুলো {leitnerIntervalText} দিন বিরতিতে ফ্ল্যাশকার্ড ও কুইজে ফিরে এসে চর্চা পাকা করে।
              </p>
            </div>
          </Link>
        </div>
      </section>

      {/* ── 5B. WARM SAND BAND ("পাঠে যা থাকে") ──────────────────────────── */}
      <section className="rounded-[30px] bg-[#EFE5D1] border border-ink/10 p-5 sm:p-8 space-y-6">
        <div>
          <span className="text-xs font-bold text-terra tracking-wide block mb-1">
            পাঠে যা থাকে
          </span>
          <h2 className="font-bold text-2xl sm:text-[28px] text-ink leading-tight tracking-tight">
            প্রতিটি পাঠ যেন একটি পূর্ণাঙ্গ অভিজ্ঞতা
          </h2>
          <p className="text-xs sm:text-sm text-ink-2 mt-1.5">
            বই আর পত্রিকার মূল লেখাই থাকে — শুধু বোঝা ও অনুশীলন হয় আরও সহজ।
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          <Link
            to={featuredArticle?.id ? `/article/${featuredArticle.id}` : '/articles'}
            className="art-card press text-left p-5 border-t-[4px] border-t-[#EC4899] flex flex-col gap-2.5"
          >
            <span className="w-9 h-9 rounded-xl bg-pink-100 text-pink-700 flex items-center justify-center">
              <Languages size={18} />
            </span>
            <div>
              <h3 className="font-bold text-base text-ink">ট্যাপ-টু-ট্রান্সলেট</h3>
              <p className="text-xs text-ink-3 mt-1 leading-relaxed">
                অজানা ইংরেজি শব্দে ছুঁলেই তাৎক্ষণিক বাংলা অর্থ, উচ্চারণ ও বাক্যে ব্যবহার।
              </p>
            </div>
          </Link>

          <Link
            to="/articles?category=story"
            className="art-card press text-left p-5 border-t-[4px] border-t-[#7C3AED] flex flex-col gap-2.5"
          >
            <span className="w-9 h-9 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center">
              <BookOpenCheck size={18} />
            </span>
            <div>
              <h3 className="font-bold text-base text-ink">খোলা বই ও ডায়াগ্রাম</h3>
              <p className="text-xs text-ink-3 mt-1 leading-relaxed">
                অধ্যায়ভিত্তিক বইয়ের কভার, সূচিপত্র আর ঝকঝকে চার্ট সরাসরি রিডারে।
              </p>
            </div>
          </Link>

          <Link
            to="/daily-words?tab=review"
            className="art-card press text-left p-5 border-t-[4px] border-t-[#0EA5E9] flex flex-col gap-2.5"
          >
            <span className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center">
              <Layers size={18} />
            </span>
            <div>
              <h3 className="font-bold text-base text-ink">Leitner ৫-বক্স</h3>
              <p className="text-xs text-ink-3 mt-1 leading-relaxed">
                {leitnerIntervalText} দিন বিরতিতে রিভিশন — যেগুলো কঠিন লাগে, সেগুলো আগে ফিরে আসে।
              </p>
            </div>
          </Link>

          <Link
            to="/daily-words?track=ielts"
            className="art-card press text-left p-5 border-t-[4px] border-t-[#10B981] flex flex-col gap-2.5"
          >
            <span className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <Sparkles size={18} />
            </span>
            <div>
              <h3 className="font-bold text-base text-ink">IELTS ও Barron&apos;s 800</h3>
              <p className="text-xs text-ink-3 mt-1 leading-relaxed">
                একই দৈনিক লুপে পরীক্ষার উপযোগী শব্দ ট্র্যাক বদলে প্রস্তুতি।
              </p>
            </div>
          </Link>

          <Link
            to="/quiz"
            className="art-card press text-left p-5 border-t-[4px] border-t-[#F59E0B] flex flex-col gap-2.5"
          >
            <span className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <CheckSquare size={18} />
            </span>
            <div>
              <h3 className="font-bold text-base text-ink">কুইজ ও মূল্যায়ন</h3>
              <p className="text-xs text-ink-3 mt-1 leading-relaxed">
                অর্থ, সমার্থক শব্দ ও দ্রুত মূল্যায়ন — ভুল শব্দ রিভিশনে যুক্ত হয়।
              </p>
            </div>
          </Link>

          <Link
            to={books[0] ? books[0].href : '/articles'}
            className="art-card press text-left p-5 border-t-[4px] border-t-[#F97316] flex flex-col gap-2.5"
          >
            <span className="w-9 h-9 rounded-xl bg-orange-100 text-orange-700 flex items-center justify-center">
              <MoonStar size={18} />
            </span>
            <div>
              <h3 className="font-bold text-base text-ink">Paper · Sepia · Night</h3>
              <p className="text-xs text-ink-3 mt-1 leading-relaxed">
                দিনে বা রাতে চোখের আরামের জন্য ৩টি শান্ত রিডার থিম ও ফন্ট কন্ট্রোল।
              </p>
            </div>
          </Link>
        </div>
      </section>

      {/* ── 5C. DAILY GOAL & VAULT ROUTINE ──────────────────────────────── */}
      <section className="pt-2 pb-2 grid grid-cols-1 md:grid-cols-12 gap-7 items-center">
        <div className="md:col-span-7 space-y-4">
          <div>
            <span className="text-xs font-bold text-terra tracking-wide block mb-1">
              দৈনিক লক্ষ্য ও ভল্ট রুটিন
            </span>
            <h2 className="font-bold text-2xl sm:text-[30px] text-ink leading-[1.24] tracking-tight">
              নিজের সময় বুঝে লক্ষ্য ঠিক করো, চাপ ছাড়াই এগোও
            </h2>
          </div>

          <p className="text-xs sm:text-sm text-ink-3 leading-relaxed">
            শব্দ ভল্টে{' '}
            {VOCAB_TRACKS.map((t, i) => (
              <span key={t.id}>
                <strong className="text-ink">{t.labelBn}</strong>
                {i < VOCAB_TRACKS.length - 1 ? ', ' : ''}
              </span>
            ))}{' '}
            ট্র্যাক রয়েছে। পছন্দের ট্র্যাক ও দৈনিক লক্ষ্য বেছে নিলেই আপনার আজকের সেট ও রিভিশন রুটিন সাজানো থাকবে।
          </p>

          <ul className="space-y-2 text-xs sm:text-sm font-medium text-ink">
            <li className="flex items-center gap-2.5">
              <span className="w-5 h-5 rounded-full bg-brand text-white flex items-center justify-center shrink-0">
                <Check size={12} strokeWidth={3} />
              </span>
              <span>
                বর্তমান দৈনিক লক্ষ্য:{' '}
                <strong className="text-brand">
                  প্রতিদিন {toBnDigits(currentDailyGoal)}টি শব্দ
                </strong>
              </span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-5 h-5 rounded-full bg-brand text-white flex items-center justify-center shrink-0">
                <Check size={12} strokeWidth={3} />
              </span>
              <span>লক্ষ্য পূরণ হলেই ধারাবাহিকতা (Streak) বাড়ে ও নতুন সেট খোলে</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-5 h-5 rounded-full bg-brand text-white flex items-center justify-center shrink-0">
                <Check size={12} strokeWidth={3} />
              </span>
              <span>মোবাইল ও ডেস্কটপে একই অগ্রগতি সিঙ্ক থাকে</span>
            </li>
          </ul>

          <div className="pt-1 flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-ink-3">লক্ষ্য বদলান:</span>
            {user ? (
              <div className="inline-flex items-center gap-1.5 flex-wrap">
                {([5, 10, 20] as const).map((val) => {
                  const active = currentDailyGoal === val
                  return (
                    <button
                      key={val}
                      type="button"
                      disabled={updatingGoal}
                      onClick={() => void handleQuickDailyGoalChange(val)}
                      className={`press px-3 py-1 rounded-full text-xs font-bold border transition-colors disabled:opacity-60 ${
                        active
                          ? 'bg-brand text-white border-brand shadow-e1'
                          : 'bg-surface text-ink-2 border-ink/15 hover:border-brand/50'
                      }`}
                    >
                      {toBnDigits(val)}টি
                    </button>
                  )
                })}
              </div>
            ) : (
              <Link
                to="/more"
                className="text-xs font-bold text-brand hover:underline"
              >
                সেটিংস থেকে লক্ষ্য ঠিক করুন →
              </Link>
            )}
            {goalFeedback && (
              <span className="text-xs font-semibold text-brand">
                {goalFeedback}
              </span>
            )}
          </div>
        </div>

        <div className="md:col-span-5 flex flex-col items-center justify-center gap-5">
          <div className="flex items-center justify-center gap-3.5 py-2">
            <Link
              to="/daily-words"
              title="শব্দ ভল্ট"
              className="sticker-tile press w-20 h-20 sm:w-24 sm:h-24 -rotate-3 flex items-center justify-center text-sky-700"
            >
              <BookOpen size={34} />
            </Link>
            <Link
              to="/quiz"
              title="দৈনিক লক্ষ্য ও কুইজ"
              className="sticker-tile press w-20 h-20 sm:w-24 sm:h-24 translate-y-2 rotate-1 flex items-center justify-center text-brand"
            >
              <Target size={36} />
            </Link>
            <Link
              to="/progress"
              title="ধারাবাহিকতা"
              className="sticker-tile press w-20 h-20 sm:w-24 sm:h-24 -rotate-2 flex items-center justify-center text-gold-ink"
            >
              <Flame size={34} />
            </Link>
          </div>

          <Link
            to="/daily-words"
            className="press px-5 py-2.5 rounded-full bg-brand hover:bg-brand-800 text-white text-xs sm:text-sm font-bold shadow-e1 transition-colors"
          >
            শব্দ ভল্ট ও ট্র্যাক খুলুন →
          </Link>
        </div>
      </section>

      {/* ── 5D. WARM DARK EDITORIAL FOOTER BAND (No Landing Page Preview Button) */}
      <footer className="rounded-[24px] bg-[#1E1A16] text-paper/85 px-6 py-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-bold text-paper">
            <span className="text-[#F59E0B]">EngliPro</span> — বই, পত্রিকা ও কনটেক্সচুয়াল ভোকাবুলারি শেখার প্ল্যাটফর্ম।
          </p>
          <p className="text-xs text-paper/70">
            নিয়মিত পড়া, ট্যাপ করে অর্থ জানা এবং Leitner ৫-বক্সে ({leitnerIntervalText} দিন) স্থায়ী চর্চা।
          </p>
        </div>
        <Link
          to="/articles"
          className="press shrink-0 px-4 py-2 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-leaf transition-colors text-center"
        >
          সব পাঠ ও লাইব্রেরি →
        </Link>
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
