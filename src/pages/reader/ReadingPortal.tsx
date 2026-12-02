import { useState, useEffect, useMemo, useCallback, type MouseEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Search, BookOpen, Newspaper, BookText,
  GraduationCap, Calendar, ChevronRight,
  Sparkles, Filter, ArrowRight,
  Plus, ChevronUp, Eye, EyeOff, Trash2, type LucideIcon
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import type { Article } from '../../types'
import type { BookRecord } from '../../types/bookBlocks'
import Logo from '../../components/Logo'
import { Skeleton } from '../../components/ui/Skeleton'
import { EmptyState } from '../../components/ui/EmptyState'
import AdminArticlesTab from '../admin/AdminArticlesTab'
import AdminBookTab from '../admin/AdminBookTab'

function upgradeCoverUrl(url?: string | null): string | undefined {
  if (!url) return undefined
  if (url.includes('ichef.bbci.co.uk')) {
    return url.replace(/\/(240|320|400|480)\//, '/976/')
  }
  // Keep i.guim.co.uk URLs untouched because they carry a signed `s=` query param
  return url
}

const CORE_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'what', 'all', 'when', 'who', 'which',
  'their', 'they', 'will', 'would', 'could', 'should', 'there', 'been', 'into',
  'more', 'than', 'about', 'after', 'over', 'such', 'only', 'also', 'new',
  'one', 'two', 'first', 'year', 'years', 'time', 'some', 'many', 'most',
  'very', 'can', 'out', 'its', 'his', 'her', 'our', 'your', 'may', 'how',
])

function computeArticleCoverage(bodyMd: string, knownSet: Set<string>) {
  const words = (bodyMd.toLowerCase().match(/\b[a-z]{3,}\b/g) || [])
  if (words.length === 0) return { matchPct: 98, newCount: 0 }
  const unknownUnique = new Set<string>()
  let knownCount = 0
  for (const w of words) {
    if (CORE_STOPWORDS.has(w) || knownSet.has(w) || w.length <= 5) {
      knownCount++
    } else {
      unknownUnique.add(w)
    }
  }
  const matchPct = Math.min(99, Math.max(75, Math.round((knownCount / words.length) * 100)))
  return { matchPct, newCount: unknownUnique.size }
}

type CategoryFilter = 'all' | 'newspaper' | 'story' | 'journal' | 'passage'

const CATEGORIES: { id: CategoryFilter; label: string; sub: string; icon: LucideIcon; color: string; bg: string; border: string }[] = [
  { id: 'all',       label: 'সবগুলো',            sub: 'All Library',   icon: Sparkles,      color: 'text-ink-2',   bg: 'bg-surface',  border: 'border-ink/10' },
  { id: 'newspaper', label: 'পত্রিকা ও সম্পাদকীয়', sub: 'Newspapers',   icon: Newspaper,     color: 'text-brand',   bg: 'bg-brand-50', border: 'border-brand/20' },
  { id: 'story',     label: 'ইংরেজি গল্পের বই',     sub: 'Storybooks',   icon: BookOpen,      color: 'text-brand',   bg: 'bg-brand-50', border: 'border-brand/20' },
  { id: 'journal',   label: 'জার্নাল ও আর্টিকেল',   sub: 'Journals',     icon: GraduationCap, color: 'text-brand',   bg: 'bg-brand-50', border: 'border-brand/20' },
  { id: 'passage',   label: 'পরীক্ষার প্যাসেজ',     sub: 'Exam Passages',icon: BookText,      color: 'text-gold-ink',bg: 'bg-gold-soft',border: 'border-gold/25' },
]

function LevelBadge({ level }: { level?: string | null }) {
  if (!level) return null
  if (level === 'easy') {
    return (
      <span className="bg-leaf-soft text-brand-900 text-xs font-semibold px-2.5 py-0.5 rounded-full">
        সহজ · Easy
      </span>
    )
  }
  if (level === 'bcs') {
    return (
      <span className="bg-brand-50 text-brand text-xs font-semibold px-2.5 py-0.5 rounded-full">
        BCS
      </span>
    )
  }
  if (level === 'advanced') {
    return (
      <span className="bg-gold-soft text-gold-ink text-xs font-semibold px-2.5 py-0.5 rounded-full">
        Advanced
      </span>
    )
  }
  return null
}

function BookCoverThumb({
  src,
  title,
  author,
}: {
  src?: string | null
  title: string
  author?: string | null
}) {
  const [broken, setBroken] = useState(false)
  const resolved = upgradeCoverUrl(src)
  if (resolved && !broken) {
    return (
      <img
        src={resolved}
        alt={title}
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
        loading="lazy"
      />
    )
  }
  return (
    <div className="w-full h-full bg-gradient-to-br from-[#08543F] via-[#0B3F31] to-[#11231D] p-3.5 flex flex-col justify-between text-white relative overflow-hidden">
      <div className="absolute left-0 top-0 bottom-0 w-2 bg-[#C6F36B]/85" />
      <span className="pl-2 text-[10px] font-extrabold uppercase tracking-wider text-[#C6F36B]">
        EngliPro Book
      </span>
      <div className="pl-2 space-y-1">
        <p className="font-display text-sm sm:text-base font-extrabold leading-snug line-clamp-3">
          {title}
        </p>
        <p className="text-[11px] text-white/75 truncate">
          {author || 'EngliPro Library'}
        </p>
      </div>
    </div>
  )
}

export default function ReadingPortal() {
  const [searchParams] = useSearchParams()
  const { user, isAdmin, setViewerMode } = useAuth()
  const initialCat = (searchParams.get('category') as CategoryFilter) || 'all'

  const [articles, setArticles] = useState<Article[]>([])
  const [publishedBooks, setPublishedBooks] = useState<
    Array<
      Pick<
        BookRecord,
        'id' | 'title' | 'author' | 'category' | 'level' | 'cover_url' | 'published_at'
      >
    >
  >([])
  const [knownWords, setKnownWords] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>(
    ['all', 'newspaper', 'story', 'journal', 'passage'].includes(initialCat) ? initialCat : 'all'
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedMonth, setSelectedMonth] = useState<string>('all')

  // Inline Admin uploader state
  const [showAdminUploader, setShowAdminUploader] = useState(false)
  const [adminUploadMode, setAdminUploadMode] = useState<'article' | 'book'>(
    initialCat === 'story' ? 'book' : 'article'
  )

  useEffect(() => {
    const cat = searchParams.get('category') as CategoryFilter
    if (cat && ['all', 'newspaper', 'story', 'journal', 'passage'].includes(cat)) {
      setActiveCategory(cat)
    }
  }, [searchParams])

  useEffect(() => {
    setAdminUploadMode(activeCategory === 'story' ? 'book' : 'article')
  }, [activeCategory])

  useEffect(() => {
    if (!isAdmin) setShowAdminUploader(false)
  }, [isAdmin])

  useEffect(() => {
    if (!user) {
      setKnownWords(new Set())
      return
    }
    supabase
      .from('user_words')
      .select('word:dictionary(word, word_root)')
      .eq('user_id', user.id)
      .then(({ data }) => {
        if (!data) return
        const s = new Set<string>()
        data.forEach((row: any) => {
          const d = Array.isArray(row.word) ? row.word[0] : row.word
          if (d?.word) s.add(d.word.toLowerCase())
          if (d?.word_root) s.add(d.word_root.toLowerCase())
        })
        setKnownWords(s)
      })
  }, [user])

  const fetchPortalContent = useCallback(async () => {
    try {
      let query = supabase
        .from('articles')
        .select('id, title, subtitle, source, author, section, level, cover_image, read_minutes, published_at, created_at, is_published, body_md')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })

      if (!isAdmin) {
        query = query.eq('is_published', true)
      }

      const booksQuery = supabase
        .from('books')
        .select('id, title, author, category, level, cover_url, published_at')
        .eq('status', 'published')
        .order('published_at', { ascending: false })

      const [{ data }, { data: booksData }] = await Promise.all([query, booksQuery])
      if (data) setArticles(data as Article[])
      if (booksData) {
        setPublishedBooks(
          booksData as Array<
            Pick<
              BookRecord,
              'id' | 'title' | 'author' | 'category' | 'level' | 'cover_url' | 'published_at'
            >
          >
        )
      }
    } catch (err) {
      console.error('Error fetching reading portal articles:', err)
    } finally {
      setLoading(false)
    }
  }, [isAdmin])

  useEffect(() => {
    fetchPortalContent()
  }, [fetchPortalContent])

  const handleTogglePublish = async (e: MouseEvent, art: Article) => {
    e.preventDefault()
    e.stopPropagation()
    await supabase
      .from('articles')
      .update({ is_published: !art.is_published })
      .eq('id', art.id)
    fetchPortalContent()
  }

  const handleDeleteArticle = async (e: MouseEvent, art: Article) => {
    e.preventDefault()
    e.stopPropagation()
    if (!window.confirm(`"${art.title}" স্থায়ীভাবে মুছে ফেলতে চান?`)) return
    await supabase.from('articles').delete().eq('id', art.id)
    fetchPortalContent()
  }

  // Filter articles based on active category, search, and month
  const filteredArticles = articles.filter(art => {
    if (activeCategory !== 'all') {
      const sec = art.section?.toLowerCase() || 'newspaper'
      if (activeCategory === 'newspaper' && (sec === 'newspaper' || sec === 'editorial' || sec === 'front_page')) {
        // match
      } else if (sec !== activeCategory) {
        return false
      }
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      const matchTitle = art.title.toLowerCase().includes(q)
      const matchSub = art.subtitle?.toLowerCase().includes(q)
      const matchBody = art.body_md.toLowerCase().includes(q)
      const matchAuthor = art.author?.toLowerCase().includes(q)
      if (!matchTitle && !matchSub && !matchBody && !matchAuthor) return false
    }

    if (selectedMonth !== 'all') {
      const artMonth = new Date(art.published_at).getMonth()
      const currentMonth = new Date().getMonth()
      if (selectedMonth === 'this_month' && artMonth !== currentMonth) return false
      if (selectedMonth === 'past_3_months') {
        const diff = (currentMonth - artMonth + 12) % 12
        if (diff > 3) return false
      }
    }

    return true
  })

  // Featured article (exclude storybooks so uploading a book never hijacks it)
  const featured = articles.find(
    a => a.is_published && (a.section || '').toLowerCase() !== 'story'
  )

  // Group multi-chapter books across all sections into 1 single Book card
  const displayItems = useMemo(() => {
    const bookGroups = new Map<string, Article[]>()
    for (const art of filteredArticles) {
      if (art.source) {
        const sec = (art.section || 'newspaper').toLowerCase()
        const key = `${sec}::${art.source}`
        const list = bookGroups.get(key) || []
        list.push(art)
        bookGroups.set(key, list)
      }
    }

    const seenBooks = new Set<string>()
    const items: {
      article: Article
      chapterCount: number
      isBook: boolean
      resumeChapterId?: string
      resumeIndex?: number
    }[] = []

    for (const art of filteredArticles) {
      const sec = (art.section || 'newspaper').toLowerCase()
      const key = art.source ? `${sec}::${art.source}` : ''
      const group = key ? bookGroups.get(key) || [art] : [art]
      const isGroupedBook =
        Boolean(art.source) &&
        (sec === 'story' ||
          (group.length > 1 && group.every(c => c.title.startsWith(`${c.source} — `))))

      if (isGroupedBook && key) {
        if (seenBooks.has(key)) continue
        seenBooks.add(key)

        const sorted = [...group].sort((a, b) => a.published_at.localeCompare(b.published_at))
        const target = sorted[0]
        let resumeChapterId: string | undefined
        let resumeIndex: number | undefined

        try {
          const raw = localStorage.getItem(`englipro_book_resume_${encodeURIComponent(art.source!)}`)
          const parsed = raw ? JSON.parse(raw) : null
          if (parsed?.chapterId && sorted.some(c => c.id === parsed.chapterId)) {
            resumeChapterId = parsed.chapterId
            resumeIndex = parsed.chapterIndex
          }
        } catch {}

        items.push({
          article: target,
          chapterCount: sorted.length,
          isBook: true,
          resumeChapterId,
          resumeIndex,
        })
      } else {
        items.push({ article: art, chapterCount: 1, isBook: sec === 'story' })
      }
    }

    return items
  }, [filteredArticles])

  const coverageMap = useMemo(() => {
    const m: Record<string, { matchPct: number; newCount: number }> = {}
    displayItems.forEach(({ article: a, chapterCount, isBook }) => {
      if (isBook || chapterCount > 1) return
      m[a.id] = computeArticleCoverage(a.body_md, knownWords)
    })
    return m
  }, [displayItems, knownWords])

  const filteredBooks = useMemo(() => {
    if (publishedBooks.length === 0) return []
    if (activeCategory !== 'all' && activeCategory !== 'story') return []

    return publishedBooks.filter(book => {
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchTitle = book.title.toLowerCase().includes(q)
        const matchAuthor = book.author?.toLowerCase().includes(q)
        if (!matchTitle && !matchAuthor) return false
      }

      if (selectedMonth !== 'all' && book.published_at) {
        const pubMonth = new Date(book.published_at).getMonth()
        const currentMonth = new Date().getMonth()
        if (selectedMonth === 'this_month' && pubMonth !== currentMonth) return false
        if (selectedMonth === 'past_3_months') {
          const diff = (currentMonth - pubMonth + 12) % 12
          if (diff > 3) return false
        }
      }

      return true
    })
  }, [publishedBooks, activeCategory, searchQuery, selectedMonth])

  const renderPublishedBookCard = (
    book: Pick<
      BookRecord,
      'id' | 'title' | 'author' | 'category' | 'level' | 'cover_url' | 'published_at'
    >
  ) => (
    <Link
      key={`book-${book.id}`}
      to={`/book/${book.id}`}
      className="group bg-surface rounded-card p-2.5 border border-ink/10 hover:border-brand/40 card-elevated press flex flex-col justify-between"
    >
      <div>
        <div className="aspect-[2/3] rounded-2xl overflow-hidden border border-ink/5 relative bg-surface-2">
          <BookCoverThumb src={book.cover_url} title={book.title} author={book.author} />
          <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-nav/85 text-leaf text-[10px] font-semibold backdrop-blur-sm uppercase">
            {book.category}
          </span>
        </div>

        <div className="mt-2.5 px-1 space-y-0.5">
          <h3 className="font-serif text-sm font-semibold text-ink group-hover:text-brand line-clamp-2 leading-snug">
            {book.title}
          </h3>
          <p className="text-[11px] text-ink-3 truncate">
            {book.author || 'EngliPro Library'}
          </p>
        </div>
      </div>

      <div className="mt-3 px-1 flex items-center justify-between gap-1">
        <LevelBadge level={book.level} />
        <span className="text-[10px] font-semibold text-brand flex items-center gap-0.5">
          পড়ুন <ChevronRight size={12} />
        </span>
      </div>
    </Link>
  )

  return (
    <div className="min-h-screen bg-paper">
      <div className="max-w-2xl mx-auto px-4 pt-5 pb-28 animate-fade-in space-y-6">

        {/* ── Top Header ──────────────────────────────────────────────────── */}
        <header className="flex items-center justify-between gap-2 pb-3 border-b border-ink/10">
          <Logo className="h-9 w-auto" />
          <div className="flex items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setViewerMode(true)}
                className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-gold-soft text-gold-ink border border-gold/25 hover:bg-gold/15 flex items-center gap-1 transition-colors press"
              >
                <Eye size={12} />
                <span>Viewer</span>
              </button>
            )}
            <span className="text-xs font-semibold px-3 py-1 rounded-full bg-brand-50 text-brand border border-brand/20 flex items-center gap-1.5">
              <BookOpen size={13} className="text-brand" />
              <span>পঠন সংগ্রহশালা</span>
            </span>
          </div>
        </header>

        {/* ── Hero Banner ─────────────────────────────────────────────────── */}
        <div className="text-center pt-1 pb-1">
          <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-ink tracking-tight">
            ইংরেজি পাঠাগার ও সংগ্রহশালা
          </h1>
          <p className="text-xs sm:text-sm text-ink-2 mt-1.5 max-w-lg mx-auto leading-relaxed">
            বিগত কয়েক মাসের সম্পাদকীয়, গল্পের বই, গবেষণা জার্নাল ও বিসিএস লিখিত প্যাসেজের সমৃদ্ধ সংকলন।
          </p>
        </div>

        {/* ── Search & Filter Controls ────────────────────────────────────── */}
        <div className="space-y-3">
          {/* Search Input */}
          <div className="relative">
            <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="সম্পাদকীয়, গল্পের বই বা লেখকের নাম দিয়ে খুঁজুন..."
              className="w-full pl-10 pr-16 py-3 rounded-2xl border border-ink/10 bg-surface text-sm text-ink placeholder:text-ink-3 focus:outline-none focus:border-brand shadow-e1"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-ink-3 hover:text-ink"
              >
                মুছুন
              </button>
            )}
          </div>

          {/* Category Segment Tabs */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
            {CATEGORIES.map(cat => {
              const Icon = cat.icon
              const isActive = activeCategory === cat.id

              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold shrink-0 transition-all press border ${
                    isActive
                      ? 'bg-brand text-white border-brand shadow-e1'
                      : 'bg-surface text-ink-2 border-ink/10 hover:text-ink'
                  }`}
                >
                  <Icon size={15} className={isActive ? 'text-white' : cat.color} />
                  <span>{cat.label}</span>
                </button>
              )
            })}
          </div>

          {/* ── Inline Admin Uploader (Matching Current Category) ─────────── */}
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
                  <span>
                    {activeCategory === 'story'
                      ? 'নতুন বই / গল্প আপলোড করুন (Admin)'
                      : 'এই বিভাগে নতুন কনটেন্ট যোগ করুন (Admin)'}
                  </span>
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
                      <span>আর্টিকেল / পত্রিকা</span>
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
                      <span>বই (.pdf)</span>
                    </button>
                  </div>

                  {adminUploadMode === 'book' ? (
                    <AdminBookTab onPublished={fetchPortalContent} />
                  ) : (
                    <AdminArticlesTab
                      compact
                      defaultSection={activeCategory === 'all' ? 'newspaper' : activeCategory}
                      onPublished={fetchPortalContent}
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {/* Secondary filters row (Month filter & count) */}
          <div className="flex items-center justify-between text-xs text-ink-3 pt-1">
            <div className="flex items-center gap-1.5 font-medium">
              <Filter size={13} className="text-brand" />
              <span>সময়কাল:</span>
              <select
                value={selectedMonth}
                onChange={e => setSelectedMonth(e.target.value)}
                className="bg-surface border border-ink/10 rounded-lg px-2 py-1 text-ink font-semibold focus:outline-none focus:border-brand"
              >
                <option value="all">সব সময় (All Time)</option>
                <option value="this_month">এই মাসের (This Month)</option>
                <option value="past_3_months">বিগত ৩ মাস (Past 3 Months)</option>
              </select>
            </div>

            <span className="font-semibold text-ink-2 tabular-nums">
              {displayItems.length + filteredBooks.length} টি পঠন উপাদান পাওয়া গেছে
            </span>
          </div>
        </div>

        {/* ── Featured Read (If no search query) ─────────────────────────── */}
        {!searchQuery && activeCategory === 'all' && featured && (
          <div className="bg-surface border border-ink/10 rounded-hero p-5 sm:p-6 shadow-e1 space-y-3 card-elevated">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="bg-brand text-white text-xs font-semibold px-3 py-1 rounded-full">
                🌟 আজকের সেরা নির্বাচিত পঠন
              </span>
              <span className="text-xs text-ink-3 tabular-nums">
                {new Date(featured.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
              </span>
            </div>

            <h2 className="font-serif font-semibold text-2xl sm:text-[28px] text-ink leading-[1.28]">
              {featured.title}
            </h2>

            {featured.subtitle && (
              <p className="text-sm text-ink-2 line-clamp-1">
                {featured.subtitle}
              </p>
            )}

            <p className="font-serif text-[15px] text-ink-2 line-clamp-2 leading-relaxed">
              {featured.body_md}
            </p>

            <Link
              to={`/article/${featured.id}`}
              className="w-full py-3 px-5 rounded-full bg-brand text-white font-semibold text-sm shadow-e1 press flex items-center justify-center gap-2 mt-2"
            >
              <span>এখনই পড়ুন (Read Now)</span>
              <ArrowRight size={17} />
            </Link>
          </div>
        )}

        {/* ── Main Articles Grid / List ───────────────────────────────────── */}
        {loading ? (
          <div className="space-y-3.5">
            <Skeleton className="h-48 w-full rounded-card" />
            <Skeleton className="h-48 w-full rounded-card" />
            <Skeleton className="h-48 w-full rounded-card" />
          </div>
        ) : filteredArticles.length === 0 && filteredBooks.length === 0 ? (
          <EmptyState
            icon={<BookOpen size={24} />}
            title="কোনো উপাদান পাওয়া যায়নি"
            description="আপনার নির্বাচিত ক্যাটাগরি বা সার্চ কি-ওয়ার্ড দিয়ে কোনো আর্টিকেল পাওয়া যায়নি। অন্য ক্যাটাগরি সিলেক্ট করে দেখতে পারেন।"
            action={
              <button
                type="button"
                onClick={() => { setActiveCategory('all'); setSearchQuery(''); setSelectedMonth('all'); }}
                className="px-4 py-2 rounded-full bg-surface border border-ink/15 text-ink text-xs font-semibold hover:border-brand/40 press"
              >
                সবগুলো দেখুন (Reset Filter)
              </button>
            }
          />
        ) : activeCategory === 'story' ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
            {filteredBooks.map(renderPublishedBookCard)}
            {displayItems.map(({ article: art, chapterCount, resumeChapterId, resumeIndex }) => {
              const targetId = resumeChapterId || art.id
              const bookTitle = art.source || art.title
              const safeTotal = Math.max(1, chapterCount)
              const pct = resumeIndex ? Math.min(100, Math.round((resumeIndex / safeTotal) * 100)) : 0

              return (
                <Link
                  key={art.id}
                  to={`/article/${targetId}`}
                  className="group bg-surface rounded-card p-2.5 border border-ink/10 hover:border-brand/40 card-elevated press flex flex-col justify-between"
                >
                  <div>
                    <div className="aspect-[2/3] rounded-2xl overflow-hidden border border-ink/5 relative bg-surface-2">
                      <BookCoverThumb src={art.cover_image} title={bookTitle} author={art.author} />
                      <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full bg-nav/85 text-leaf text-[10px] font-semibold backdrop-blur-sm tabular-nums">
                        {chapterCount} অধ্যায়
                      </span>
                    </div>

                    <div className="mt-2.5 px-1 space-y-0.5">
                      <h3 className="font-serif text-sm font-semibold text-ink group-hover:text-brand line-clamp-2 leading-snug">
                        {bookTitle}
                      </h3>
                      <p className="text-[11px] text-ink-3 truncate">
                        {art.author || 'EngliPro Library'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 px-1 space-y-1">
                    <div className="h-1.5 rounded-full bg-brand-100 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-brand transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="text-[10px] font-semibold text-brand tabular-nums">
                      {resumeIndex ? `অধ্যায় ${resumeIndex}/${chapterCount} · ${pct}%` : 'পড়া শুরু করুন'}
                    </p>
                  </div>
                </Link>
              )
            })}
          </div>
        ) : (
          <div className="space-y-4">
            {filteredBooks.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="font-serif text-base font-semibold text-ink">
                    প্রকাশিত বইসমূহ
                  </h2>
                  <span className="text-xs text-ink-3 tabular-nums">
                    {filteredBooks.length}টি বই
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                  {filteredBooks.map(renderPublishedBookCard)}
                </div>
              </div>
            )}
            {displayItems.map(({ article: art, chapterCount, isBook, resumeChapterId, resumeIndex }) => {
              const sec = art.section?.toLowerCase() || 'newspaper'
              const isMultiChapterBook = (isBook || sec === 'story') && chapterCount > 1 && Boolean(art.source)
              const targetId = resumeChapterId || art.id

              const tagInfo = {
                newspaper: 'পত্রিকা ও সম্পাদকীয়',
                editorial: 'পত্রিকা ও সম্পাদকীয়',
                story:     'গল্পের বই ও সাহিত্য',
                journal:   'গবেষণা জার্নাল',
                passage:   'বিসিএস প্যাসেজ',
              }[sec] || 'সম্পাদকীয়'

              return (
                <Link
                  key={art.id}
                  to={`/article/${targetId}`}
                  className="block bg-surface border border-ink/10 rounded-card p-4 sm:p-5 card-elevated press transition-colors hover:border-brand/35 group"
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="bg-brand-50 text-brand text-xs font-semibold px-2.5 py-0.5 rounded-full">
                        {tagInfo}
                      </span>
                      <LevelBadge level={art.level} />
                      {isAdmin && !art.is_published && (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gold-soft text-gold-ink">
                          Draft
                        </span>
                      )}
                      {isMultiChapterBook && (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-brand text-white tabular-nums">
                          {chapterCount}টি অধ্যায়
                        </span>
                      )}
                      {coverageMap[art.id] && (
                        <span className="bg-leaf-soft text-brand-900 text-xs font-medium px-2.5 py-0.5 rounded-full tabular-nums">
                          {coverageMap[art.id].matchPct}% Match · ~{coverageMap[art.id].newCount} new
                        </span>
                      )}
                      {resumeIndex && isMultiChapterBook && (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gold-soft text-gold-ink tabular-nums">
                          Resume · অধ্যায় {resumeIndex}/{chapterCount}
                        </span>
                      )}
                    </div>
                    <span className="text-xs text-ink-3 tabular-nums flex items-center gap-1">
                      <Calendar size={13} />
                      {new Date(art.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                  </div>

                  <h3 className="font-serif font-semibold text-xl sm:text-[22px] leading-[1.3] text-ink group-hover:text-brand transition-colors">
                    {isMultiChapterBook ? art.source : art.title}
                  </h3>

                  {art.cover_image && (
                    <div className="mt-3 rounded-2xl overflow-hidden aspect-[16/9] bg-surface-2 border border-ink/5">
                      <img
                        src={upgradeCoverUrl(art.cover_image)}
                        alt={art.title}
                        referrerPolicy="no-referrer"
                        onError={e => {
                          const parent = e.currentTarget.parentElement
                          if (parent) parent.style.display = 'none'
                        }}
                        className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-300"
                        loading="lazy"
                      />
                    </div>
                  )}

                  {art.subtitle && (
                    <p className="text-xs text-ink-2 line-clamp-1 mt-2 font-medium">
                      {art.subtitle}
                    </p>
                  )}

                  <p className="font-serif text-[15px] leading-relaxed text-ink-2 line-clamp-2 mt-2">
                    {art.body_md}
                  </p>

                  <div className="flex items-center justify-between gap-2 mt-4 pt-3 border-t border-ink/5">
                    <span className="text-xs font-medium text-ink-3 truncate max-w-[180px]">
                      {art.source || art.author || 'Academic Desk'}
                    </span>

                    <div className="flex items-center gap-2 shrink-0">
                      {isAdmin && !isMultiChapterBook && (
                        <div className="flex items-center gap-1.5 mr-1">
                          <button
                            type="button"
                            onClick={e => handleTogglePublish(e, art)}
                            title={art.is_published ? 'Unpublish (Draft করুন)' : 'Publish করুন'}
                            className={`p-1.5 rounded-lg border transition-colors ${
                              art.is_published
                                ? 'bg-brand-50 border-brand/25 text-brand hover:bg-brand-100'
                                : 'bg-gold-soft border-gold/25 text-gold-ink'
                            }`}
                          >
                            {art.is_published ? <Eye size={13} /> : <EyeOff size={13} />}
                          </button>
                          <button
                            type="button"
                            onClick={e => handleDeleteArticle(e, art)}
                            title="মুছে ফেলুন"
                            className="p-1.5 rounded-lg border border-ink/10 text-ink-3 hover:text-terra hover:border-terra/30 hover:bg-terra-soft transition-colors"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}

                      <span className="text-sm font-semibold text-brand flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                        <span>পড়ুন</span>
                        <ChevronRight size={15} />
                      </span>
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>
        )}

      </div>
    </div>
  )
}
