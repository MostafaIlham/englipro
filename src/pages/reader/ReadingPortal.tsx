import { useState, useEffect, useMemo, useCallback, type MouseEvent, type ChangeEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  Search,
  BookOpen,
  Newspaper,
  BookText,
  GraduationCap,
  ChevronRight,
  Sparkles,
  Filter,
  ArrowRight,
  Plus,
  ChevronUp,
  Eye,
  EyeOff,
  Trash2,
  Loader2,
  type LucideIcon,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import {
  compressImageToWebP,
  uploadBookCoverToStorage,
} from '../../lib/bookImageHelper'
import {
  readStoryBookProgress,
  readStudioBookProgress,
} from '../../lib/bookProgressStorage'
import type { Article } from '../../types'
import type { BookRecord } from '../../types/bookBlocks'
import Logo from '../../components/Logo'
import { Skeleton } from '../../components/ui/Skeleton'
import { EmptyState } from '../../components/ui/EmptyState'
import AdminArticlesTab from '../admin/AdminArticlesTab'
import AdminBookTab from '../admin/AdminBookTab'

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d)
}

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
  const words = bodyMd.toLowerCase().match(/\b[a-z]{3,}\b/g) || []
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
type BookShelfTab = 'literature' | 'vocab'

interface VocabShelfBook {
  id: string
  title: string
  coverLabel: string
  subtitle: string
  badgeText: string
  ctaLabel: string
  href: string
  coverGradient: string
  accentBarClass: string
}

const VOCAB_SHELF_BOOKS: readonly VocabShelfBook[] = [
  {
    id: 'ielts-az',
    title: 'IELTS Academic A–Z',
    coverLabel: 'ENGLIPRO · IELTS A–Z',
    subtitle: 'IELTS Band 7.5+ ভোকাবুলারি',
    badgeText: '১,০০০+ শব্দ',
    ctaLabel: 'পড়া শুরু করুন',
    href: '/ielts',
    coverGradient: 'from-[#0D3B4C] via-[#0A5C46] to-[#06242E]',
    accentBarClass: 'bg-gold',
  },
  {
    id: 'barrons-800',
    title: "Barron's 800 High-Frequency",
    coverLabel: "ENGLIPRO · BARRON'S 800",
    subtitle: 'GRE · BCS · Bank জব শব্দকোষ',
    badgeText: '৮০০+ শব্দ',
    ctaLabel: 'পড়া শুরু করুন',
    href: '/barrons-800',
    coverGradient: 'from-[#4C1D4B] via-[#6D1D3A] to-[#2C0B24]',
    accentBarClass: 'bg-amber-300',
  },
  {
    id: 'daily-set',
    title: 'Daily Vocabulary Set',
    coverLabel: 'ENGLIPRO · DAILY SET',
    subtitle: 'প্রতিদিনের বাছাই করা শব্দ ও স্ট্রিক',
    badgeText: '১০টি / দিন',
    ctaLabel: 'পড়া শুরু করুন',
    href: '/daily-words',
    coverGradient: 'from-[#0A5C46] via-[#0E7452] to-[#063829]',
    accentBarClass: 'bg-leaf',
  },
]

const CATEGORIES: {
  id: CategoryFilter
  label: string
  icon: LucideIcon
  color: string
}[] = [
  { id: 'all',       label: 'সব',                 icon: Sparkles,      color: 'text-ink-2' },
  { id: 'newspaper', label: 'পত্রিকা ও সম্পাদকীয়', icon: Newspaper,     color: 'text-brand' },
  { id: 'story',     label: 'ইংরেজি গল্পের বই',  icon: BookOpen,      color: 'text-brand' },
  { id: 'journal',   label: 'জার্নাল ও আর্টিকেল', icon: GraduationCap, color: 'text-brand' },
  { id: 'passage',   label: 'পরীক্ষার প্যাসেজ',  icon: BookText,      color: 'text-gold-ink' },
]

interface KnownWordRow {
  word:
    | { word: string | null; word_root: string | null }
    | Array<{ word: string | null; word_root: string | null }>
    | null
}

type PublishedBookSummary = Pick<
  BookRecord,
  'id' | 'title' | 'author' | 'category' | 'level' | 'cover_url' | 'published_at'
>

interface UnifiedShelfBook {
  key: string
  kind: 'studio' | 'story'
  id: string
  href: string
  title: string
  author: string | null
  coverUrl: string | null
  badgeText: string
  progressSub: string
  sourceKey?: string
  section?: string
}

function LevelBadge({ level }: { level?: string | null }) {
  if (!level) return null
  if (level === 'easy') {
    return (
      <span className="bg-leaf-soft text-brand-900 text-xs font-semibold px-2.5 py-0.5 rounded-full">
        Easy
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
        className="w-full h-full object-cover block"
        loading="lazy"
      />
    )
  }

  return (
    <div className="w-full h-full bg-gradient-to-br from-[#FBF8F1] via-[#F2E9D6] to-[#E6D9BE] p-3 flex flex-col justify-between text-center border border-ink/10">
      <span className="text-xs font-bold uppercase tracking-widest text-brand line-clamp-1">
        EngliPro
      </span>
      <div className="my-auto space-y-1">
        <p className="font-serif text-xs sm:text-sm font-bold leading-snug text-ink line-clamp-3">
          {title}
        </p>
        <div className="w-8 h-[2px] bg-terra mx-auto rounded-full" />
      </div>
      <p className="text-xs text-ink-3 truncate">{author || 'EngliPro Library'}</p>
    </div>
  )
}

function EditorialCoverImage({
  src,
  title,
  sourceLabel,
}: {
  src?: string | null
  title: string
  sourceLabel?: string | null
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
        className="img-zoom w-full h-full object-cover object-top block"
        loading="lazy"
      />
    )
  }

  return (
    <div className="img-zoom w-full h-full bg-gradient-to-br from-[#145341] via-[#0A5C46] to-[#052920] p-4 flex flex-col justify-between">
      <span className="text-xs font-bold uppercase tracking-wider text-leaf/90">
        {sourceLabel || 'EngliPro Editorial'}
      </span>
      <p className="font-serif text-base font-bold text-white/95 line-clamp-2 leading-snug">
        {title}
      </p>
    </div>
  )
}

export default function ReadingPortal() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { user, isAdmin, setViewerMode } = useAuth()
  const initialCat = (searchParams.get('category') as CategoryFilter) || 'all'
  const initialShelf: BookShelfTab =
    searchParams.get('shelf') === 'vocab' ? 'vocab' : 'literature'

  const [articles, setArticles] = useState<Article[]>([])
  const [publishedBooks, setPublishedBooks] = useState<PublishedBookSummary[]>([])
  const [bookChapterCounts, setBookChapterCounts] = useState<Record<string, number>>({})
  const [knownWords, setKnownWords] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>(
    ['all', 'newspaper', 'story', 'journal', 'passage'].includes(initialCat)
      ? initialCat
      : 'all',
  )
  const [activeShelf, setActiveShelf] = useState<BookShelfTab>(initialShelf)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedMonth, setSelectedMonth] = useState<string>('all')

  // Inline Admin uploader + shelf cover upload state
  const [showAdminUploader, setShowAdminUploader] = useState(false)
  const [adminUploadMode, setAdminUploadMode] = useState<'article' | 'book'>(
    initialCat === 'story' ? 'book' : 'article',
  )
  const [updatingCoverKey, setUpdatingCoverKey] = useState<string | null>(null)
  const [coverError, setCoverError] = useState<string | null>(null)

  useEffect(() => {
    const cat = searchParams.get('category') as CategoryFilter | null
    if (cat && ['all', 'newspaper', 'story', 'journal', 'passage'].includes(cat)) {
      setActiveCategory(cat)
    } else if (!cat) {
      setActiveCategory('all')
    }
    const shelfParam = searchParams.get('shelf')
    setActiveShelf(shelfParam === 'vocab' ? 'vocab' : 'literature')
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
        ;(data as KnownWordRow[]).forEach((row) => {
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
        .select(
          'id, title, subtitle, source, author, section, level, cover_image, read_minutes, published_at, created_at, is_published, body_md',
        )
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

      const chaptersQuery = supabase
        .from('book_chapters')
        .select('book_id')
        .not('published_at', 'is', null)

      const [{ data }, { data: booksData }, { data: chaptersData }] = await Promise.all([
        query,
        booksQuery,
        chaptersQuery,
      ])

      if (data) setArticles(data as Article[])
      if (booksData) setPublishedBooks(booksData as PublishedBookSummary[])

      const counts: Record<string, number> = {}
      for (const row of (chaptersData ?? []) as Array<{ book_id: string }>) {
        counts[row.book_id] = (counts[row.book_id] ?? 0) + 1
      }
      setBookChapterCounts(counts)
    } catch (err) {
      console.error('Error fetching reading portal articles:', err)
    } finally {
      setLoading(false)
    }
  }, [isAdmin])

  useEffect(() => {
    void fetchPortalContent()
  }, [fetchPortalContent])

  const handleTogglePublish = async (e: MouseEvent, art: Article) => {
    e.preventDefault()
    e.stopPropagation()
    await supabase
      .from('articles')
      .update({ is_published: !art.is_published })
      .eq('id', art.id)
    void fetchPortalContent()
  }

  const handleDeleteArticle = async (e: MouseEvent, art: Article) => {
    e.preventDefault()
    e.stopPropagation()
    if (!window.confirm(`"${art.title}" স্থায়ীভাবে মুছে ফেলতে চান?`)) return
    await supabase.from('articles').delete().eq('id', art.id)
    void fetchPortalContent()
  }

  const handleCoverUpload = async (
    e: ChangeEvent<HTMLInputElement>,
    book: UnifiedShelfBook,
  ) => {
    const file = e.target.files?.[0]
    if (!file || !isAdmin) return
    setUpdatingCoverKey(book.key)
    setCoverError(null)
    try {
      const comp = await compressImageToWebP(file, 600, 120 * 1024)
      const url = await uploadBookCoverToStorage(comp.blob, book.title)
      if (book.kind === 'studio') {
        const { error } = await supabase
          .from('books')
          .update({ cover_url: url })
          .eq('id', book.id)
        if (error) throw error
      } else if (book.sourceKey) {
        const { error } = await supabase
          .from('articles')
          .update({ cover_image: url })
          .eq('source', book.sourceKey)
          .eq('section', book.section || 'story')
        if (error) throw error
      } else {
        const { error } = await supabase
          .from('articles')
          .update({ cover_image: url })
          .eq('id', book.id)
        if (error) throw error
      }
      await fetchPortalContent()
    } catch (err) {
      setCoverError(
        err instanceof Error ? err.message : 'কভার আপডেট করা যায়নি।',
      )
    } finally {
      setUpdatingCoverKey(null)
      e.target.value = ''
    }
  }

  // Real category counts across all fetched items
  const categoryCounts = useMemo<Record<CategoryFilter, number>>(() => {
    let newspaper = 0
    let journal = 0
    let passage = 0
    const storyGroups = new Set<string>()

    for (const art of articles) {
      const sec = (art.section || 'newspaper').toLowerCase()
      if (sec === 'newspaper' || sec === 'editorial' || sec === 'front_page') {
        newspaper += 1
      } else if (sec === 'story') {
        storyGroups.add((art.source || art.title).trim().toLowerCase())
      } else if (sec === 'journal') {
        journal += 1
      } else if (sec === 'passage') {
        passage += 1
      }
    }

    const story = publishedBooks.length + storyGroups.size
    return {
      all: newspaper + story + journal + passage,
      newspaper,
      story,
      journal,
      passage,
    }
  }, [articles, publishedBooks.length])

  // Filter articles based on active category, search, and month
  const filteredArticles = useMemo(() => {
    return articles.filter((art) => {
      if (activeCategory !== 'all') {
        const sec = art.section?.toLowerCase() || 'newspaper'
        if (
          activeCategory === 'newspaper' &&
          (sec === 'newspaper' || sec === 'editorial' || sec === 'front_page')
        ) {
          // match
        } else if (sec !== activeCategory) {
          return false
        }
      }

      if (activeCategory !== 'story' && activeCategory !== 'newspaper' && searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchTitle = art.title.toLowerCase().includes(q)
        const matchSub = art.subtitle?.toLowerCase().includes(q)
        const matchBody = art.body_md.toLowerCase().includes(q)
        const matchAuthor = art.author?.toLowerCase().includes(q)
        const matchSource = art.source?.toLowerCase().includes(q)
        if (!matchTitle && !matchSub && !matchBody && !matchAuthor && !matchSource) {
          return false
        }
      }

      if (activeCategory !== 'story' && activeCategory !== 'newspaper' && selectedMonth !== 'all') {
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
  }, [articles, activeCategory, searchQuery, selectedMonth])

  // Featured article (exclude storybooks so uploading a book never hijacks it)
  const featured = articles.find(
    (a) => a.is_published && (a.section || '').toLowerCase() !== 'story',
  )

  // Group multi-chapter books across all sections into 1 single Book entry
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
          (group.length > 1 && group.every((c) => c.title.startsWith(`${c.source} — `))))

      if (isGroupedBook && key) {
        if (seenBooks.has(key)) continue
        seenBooks.add(key)

        const sorted = [...group].sort((a, b) =>
          a.published_at.localeCompare(b.published_at),
        )
        const target = sorted[0]
        let resumeChapterId: string | undefined
        let resumeIndex: number | undefined

        try {
          const raw = localStorage.getItem(
            `englipro_book_resume_${encodeURIComponent(art.source!)}`,
          )
          const parsed = raw
            ? (JSON.parse(raw) as Partial<{ chapterId: string; chapterIndex: number }>)
            : null
          if (parsed?.chapterId && sorted.some((c) => c.id === parsed.chapterId)) {
            resumeChapterId = parsed.chapterId
            resumeIndex = parsed.chapterIndex
          }
        } catch {
          // Ignore storage error
        }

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

    return publishedBooks.filter((book) => {
      if (activeCategory !== 'story' && searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchTitle = book.title.toLowerCase().includes(q)
        const matchAuthor = book.author?.toLowerCase().includes(q)
        if (!matchTitle && !matchAuthor) return false
      }

      if (activeCategory !== 'story' && selectedMonth !== 'all' && book.published_at) {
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

  const shelfBooks = useMemo<UnifiedShelfBook[]>(() => {
    const studioItems: UnifiedShelfBook[] = filteredBooks.map((book) => {
      const chapCount = bookChapterCounts[book.id] ?? 0
      const studioProg = readStudioBookProgress(book.id)
      const readCount = Math.min(chapCount, studioProg.completedIdxs.length)
      return {
        key: `book-${book.id}`,
        kind: 'studio',
        id: book.id,
        href: `/book/${book.id}`,
        title: book.title,
        author: book.author,
        coverUrl: book.cover_url,
        badgeText:
          chapCount > 0 ? `${toBnDigits(chapCount)} অধ্যায়` : book.category.toUpperCase(),
        progressSub:
          readCount > 0 && chapCount > 0
            ? `${toBnDigits(readCount)}/${toBnDigits(chapCount)} পড়া`
            : book.author || 'পড়া শুরু করুন',
      }
    })

    const storyItems: UnifiedShelfBook[] = displayItems
      .filter(({ article, isBook }) => isBook || (article.section || '').toLowerCase() === 'story')
      .map(({ article: art, chapterCount }) => {
        const bookTitle = art.source || art.title
        const storyProg = readStoryBookProgress(bookTitle)
        const readCount = Math.min(chapterCount, storyProg.readChapterIds.length)
        return {
          key: `art-${art.id}`,
          kind: 'story',
          id: art.id,
          href: art.source
            ? `/book/story/${encodeURIComponent(bookTitle)}`
            : `/article/${art.id}`,
          title: bookTitle,
          author: art.author,
          coverUrl: art.cover_image,
          badgeText: `${toBnDigits(chapterCount)} অধ্যায়`,
          progressSub:
            readCount > 0 && chapterCount > 0
              ? `${toBnDigits(readCount)}/${toBnDigits(chapterCount)} পড়া`
              : 'পড়া শুরু করুন',
          sourceKey: art.source || undefined,
          section: art.section || 'story',
        }
      })

    return [...studioItems, ...storyItems]
  }, [filteredBooks, bookChapterCounts, displayItems])

  const shelfRows = useMemo(() => {
    const rows: UnifiedShelfBook[][] = []
    for (let i = 0; i < shelfBooks.length; i += 3) {
      rows.push(shelfBooks.slice(i, i + 3))
    }
    return rows
  }, [shelfBooks])

  const visibleVocabBooks = useMemo(() => {
    if (activeCategory === 'story') return VOCAB_SHELF_BOOKS
    const q = searchQuery.trim().toLowerCase()
    if (!q) return VOCAB_SHELF_BOOKS
    return VOCAB_SHELF_BOOKS.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.subtitle.toLowerCase().includes(q) ||
        b.coverLabel.toLowerCase().includes(q),
    )
  }, [activeCategory, searchQuery])

  const handleSelectShelf = (nextShelf: BookShelfTab) => {
    setActiveShelf(nextShelf)
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.set('category', 'story')
        next.set('shelf', nextShelf)
        return next
      },
      { replace: true },
    )
  }

  const editorialDisplayItems = useMemo(() => {
    if (activeCategory === 'story') return []
    return displayItems
  }, [displayItems, activeCategory])

  return (
    <div className="min-h-screen bg-paper">
      <div className="max-w-4xl mx-auto px-4 pt-5 pb-28 md:pb-14 animate-fade-in space-y-6">
        {/* ── Mobile Top Header (Hidden on Desktop where Layout provides Top Nav) */}
        <header className="md:hidden flex items-center justify-between gap-2 pb-3 border-b border-ink/10">
          <Logo className="h-9 w-auto" />
          <div className="flex items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setViewerMode(true)}
                className="text-xs font-semibold px-2.5 py-1 rounded-full bg-gold-soft text-gold-ink border border-gold/25 hover:bg-gold/15 flex items-center gap-1 transition-colors press"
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
            {activeCategory === 'story'
              ? 'ইংরেজি বইয়ের লাইব্রেরি'
              : activeCategory === 'newspaper'
                ? 'পত্রিকা ও সম্পাদকীয়'
                : 'ইংরেজি পাঠাগার ও সংগ্রহশালা'}
          </h1>
          <p className="text-xs sm:text-sm text-ink-2 mt-1.5 max-w-lg mx-auto leading-relaxed">
            {activeCategory === 'story'
              ? 'সাহিত্য ও পাঠ্যবই এবং ভোকাবুলারি বই — ওয়ালনাট কাঠের তাকে সাজানো।'
              : activeCategory === 'newspaper'
                ? 'বিবিসি, গার্ডিয়ান ও সমসাময়িক নির্বাচিত সম্পাদকীয় পাঠ।'
                : 'সম্পাদকীয়, গল্পের বই, গবেষণা জার্নাল ও বিসিএস লিখিত প্যাসেজের সমৃদ্ধ সংকলন।'}
          </p>
        </div>

        {/* ── Search & Filter Controls (Hidden on Books and Newspaper views) */}
        {activeCategory !== 'story' && activeCategory !== 'newspaper' && (
          <div className="space-y-3">
            <div className="relative">
              <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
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

            {/* Live Category Count Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
              {CATEGORIES.map((cat) => {
                const Icon = cat.icon
                const isActive = activeCategory === cat.id
                const count = categoryCounts[cat.id]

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
                    <span>
                      {cat.label} ({toBnDigits(count)})
                    </span>
                  </button>
                )
              })}
            </div>

            {/* ── Inline Admin Uploader (Matching Current Category) ─────────── */}
            {isAdmin && (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setShowAdminUploader((v) => !v)}
                  className="w-full py-3 px-4 rounded-card bg-leaf-soft hover:bg-leaf border border-brand/20 text-ink text-xs font-semibold flex items-center justify-between transition-colors shadow-e1 press"
                >
                  <span className="flex items-center gap-2">
                    <span className="w-6 h-6 rounded-full bg-brand text-white flex items-center justify-center">
                      {showAdminUploader ? <ChevronUp size={14} /> : <Plus size={14} />}
                    </span>
                    <span>এই বিভাগে নতুন কনটেন্ট যোগ করুন (Admin)</span>
                  </span>
                  <span className="text-xs font-semibold text-brand">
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
            <div className="flex items-center justify-between gap-2 flex-wrap text-xs text-ink-3 pt-1">
              <div className="flex items-center gap-1.5 font-medium">
                <Filter size={13} className="text-brand" />
                <span>সময়কাল:</span>
                <select
                  value={selectedMonth}
                  onChange={(e) => setSelectedMonth(e.target.value)}
                  className="bg-surface border border-ink/10 rounded-lg px-2 py-1 text-xs text-ink font-semibold focus:outline-none focus:border-brand"
                >
                  <option value="all">সব সময় (All Time)</option>
                  <option value="this_month">এই মাসের (This Month)</option>
                  <option value="past_3_months">বিগত ৩ মাস (Past 3 Months)</option>
                </select>
              </div>

              <span className="font-semibold text-ink-2 tabular-nums">
                {toBnDigits(editorialDisplayItems.length + filteredBooks.length)} টি পঠন উপাদান পাওয়া গেছে
              </span>
            </div>
          </div>
        )}

        {/* ── Featured Read (Only in 'all' view without search) ───────────── */}
        {!searchQuery && activeCategory === 'all' && featured && (
          <div className="bg-surface border border-ink/10 rounded-hero p-5 sm:p-6 shadow-e1 space-y-3 card-elevated">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="bg-brand text-white text-xs font-semibold px-3 py-1 rounded-full inline-flex items-center gap-1.5">
                <Sparkles size={13} />
                <span>আজকের সেরা নির্বাচিত পঠন</span>
              </span>
              <span className="text-xs text-ink-3 tabular-nums">
                {new Date(featured.published_at).toLocaleDateString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  year: 'numeric',
                })}
              </span>
            </div>

            <h2 className="font-serif font-semibold text-2xl sm:text-[28px] text-ink leading-[1.28]">
              {featured.title}
            </h2>

            {featured.subtitle && (
              <p className="text-sm text-ink-2 line-clamp-1">{featured.subtitle}</p>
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

        {/* ── Main Content Area ───────────────────────────────────────────── */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Skeleton className="h-64 w-full rounded-[22px]" />
            <Skeleton className="h-64 w-full rounded-[22px]" />
            <Skeleton className="h-64 w-full rounded-[22px]" />
            <Skeleton className="h-64 w-full rounded-[22px]" />
          </div>
        ) : activeCategory === 'story' ? (
          <div className="space-y-4">
            {/* 2-Tab Books Shelf Switcher + Compact Admin Add Book CTA */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div
                role="tablist"
                aria-label="বইয়ের বিভাগ"
                className="inline-flex bg-surface border border-ink/10 rounded-full p-1 shadow-e1 gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeShelf === 'literature'}
                  onClick={() => handleSelectShelf('literature')}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors press ${
                    activeShelf === 'literature'
                      ? 'bg-brand text-white shadow-e1'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  সাহিত্য ও পাঠ্যবই ({toBnDigits(shelfBooks.length)})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeShelf === 'vocab'}
                  onClick={() => handleSelectShelf('vocab')}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors press ${
                    activeShelf === 'vocab'
                      ? 'bg-brand text-white shadow-e1'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  ভোকাবুলারি বই ({toBnDigits(VOCAB_SHELF_BOOKS.length)})
                </button>
              </div>

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => {
                    setAdminUploadMode('book')
                    setShowAdminUploader((v) => !v)
                  }}
                  className="px-3.5 py-1.5 rounded-full bg-leaf-soft hover:bg-leaf border border-brand/20 text-brand text-xs font-bold inline-flex items-center gap-1.5 shadow-e1 press transition-colors"
                >
                  {showAdminUploader ? <ChevronUp size={13} /> : <Plus size={13} />}
                  <span>{showAdminUploader ? 'বন্ধ করুন' : 'নতুন বই'}</span>
                </button>
              )}
            </div>

            {isAdmin && showAdminUploader && (
              <div className="space-y-3 animate-fade-in">
                <div className="grid grid-cols-2 gap-1.5 bg-surface p-1.5 rounded-card border border-ink/10 text-xs font-semibold shadow-e1">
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
                    <span>গল্প / অধ্যায়</span>
                  </button>
                </div>

                {adminUploadMode === 'book' ? (
                  <AdminBookTab onPublished={fetchPortalContent} />
                ) : (
                  <AdminArticlesTab
                    compact
                    defaultSection="story"
                    onPublished={fetchPortalContent}
                  />
                )}
              </div>
            )}

            {activeShelf === 'vocab' ? (
              visibleVocabBooks.length === 0 ? (
                <EmptyState
                  icon={<BookOpen size={24} />}
                  title="কোনো ভোকাবুলারি বই পাওয়া যায়নি"
                  description="সার্চ ফিল্টার পরিষ্কার করে আবার দেখুন।"
                  action={
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="px-4 py-2 rounded-full bg-surface border border-ink/15 text-ink text-xs font-semibold hover:border-brand/40 press"
                    >
                      সার্চ রিসেট করুন
                    </button>
                  }
                />
              ) : (
                <section className="walnut-cabinet rounded-[28px] p-5 sm:p-6 text-paper shadow-e2 border border-white/10 space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold text-amber-200/90 block">
                        ভোকাবুলারি লাইব্রেরি
                      </span>
                      <h2 className="font-bold text-xl text-paper">
                        ভোকাবুলারি বইয়ের তাক
                      </h2>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-black/25 border border-white/15 text-xs font-semibold text-leaf">
                      {toBnDigits(visibleVocabBooks.length)}টি বই
                    </span>
                  </div>

                  <div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-5 sm:gap-6 items-start px-1">
                      {visibleVocabBooks.map((vBook) => (
                        <div key={vBook.id} className="group flex flex-col items-center">
                          <span className="mb-2 px-2.5 py-0.5 rounded-full bg-gold text-ink text-xs font-bold shadow-e1 whitespace-nowrap">
                            {vBook.badgeText}
                          </span>

                          <Link
                            to={vBook.href}
                            className="press book-shell book-hover-tilt w-28 sm:w-32 aspect-[2/3] block"
                          >
                            <div
                              className={`w-full h-full bg-gradient-to-br ${vBook.coverGradient} p-3 flex flex-col justify-between text-center text-white`}
                            >
                              <span className="text-xs font-bold uppercase tracking-wider text-amber-200/90 line-clamp-2 leading-tight">
                                {vBook.coverLabel}
                              </span>
                              <div className="my-auto space-y-1.5">
                                <p className="font-serif text-xs sm:text-sm font-bold leading-snug text-white line-clamp-3">
                                  {vBook.title}
                                </p>
                                <div className={`w-8 h-[2px] ${vBook.accentBarClass} mx-auto rounded-full`} />
                              </div>
                              <p className="text-xs text-white/80 line-clamp-1">
                                EngliPro Edition
                              </p>
                            </div>
                          </Link>

                          <div className="mt-2.5 px-2.5 py-2 rounded-xl bg-surface text-ink text-center shadow-e1 w-full max-w-[164px] space-y-1.5">
                            <Link to={vBook.href} className="block">
                              <span className="font-serif font-bold text-xs text-ink group-hover:text-brand line-clamp-1 block transition-colors">
                                {vBook.title}
                              </span>
                              <span className="text-xs text-ink-3 block truncate mt-0.5">
                                {vBook.subtitle}
                              </span>
                            </Link>

                            <Link
                              to={vBook.href}
                              className="inline-flex items-center justify-center px-3 py-1 rounded-full bg-brand-50 text-brand text-xs font-bold hover:bg-brand-100 transition-colors whitespace-nowrap"
                            >
                              {vBook.ctaLabel}
                            </Link>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="shelf-plank w-full mt-4" />
                  </div>
                </section>
              )
            ) : shelfBooks.length === 0 ? (
              <EmptyState
                icon={<BookOpen size={24} />}
                title="কোনো বই পাওয়া যায়নি"
                description="আপনার সার্চ বা সময়কাল ফিল্টারে কোনো বই পাওয়া যায়নি।"
                action={
                  <button
                    type="button"
                    onClick={() => {
                      setActiveCategory('all')
                      setSearchQuery('')
                      setSelectedMonth('all')
                    }}
                    className="px-4 py-2 rounded-full bg-surface border border-ink/15 text-ink text-xs font-semibold hover:border-brand/40 press"
                  >
                    সবগুলো দেখুন (Reset Filter)
                  </button>
                }
              />
            ) : (
              <section className="walnut-cabinet rounded-[28px] p-5 sm:p-6 text-paper shadow-e2 border border-white/10 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="text-xs font-semibold text-amber-200/90 block">
                      সাহিত্য ও পাঠ্যবই লাইব্রেরি
                    </span>
                    <h2 className="font-bold text-xl text-paper">আমার বইয়ের তাক</h2>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-black/25 border border-white/15 text-xs font-semibold text-leaf">
                    {toBnDigits(shelfBooks.length)}টি বই
                  </span>
                </div>

                {coverError && (
                  <div className="rounded-xl bg-red-950/70 border border-red-400/40 px-3.5 py-2 text-xs text-red-100">
                    {coverError}
                  </div>
                )}

                <div className="space-y-8">
                  {shelfRows.map((row, rowIdx) => (
                    <div key={`shelf-row-${rowIdx}`}>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-5 sm:gap-6 items-start px-1">
                        {row.map((book) => {
                          const isUploading = updatingCoverKey === book.key
                          return (
                            <div key={book.key} className="group flex flex-col items-center">
                              <span className="mb-2 px-2.5 py-0.5 rounded-full bg-gold text-ink text-xs font-bold shadow-e1 whitespace-nowrap">
                                {book.badgeText}
                              </span>

                              <Link
                                to={book.href}
                                className="press book-shell book-hover-tilt w-28 sm:w-32 aspect-[2/3] block"
                              >
                                <BookCoverThumb
                                  src={book.coverUrl}
                                  title={book.title}
                                  author={book.author}
                                />
                              </Link>

                              <div className="mt-2.5 px-2.5 py-2 rounded-xl bg-surface text-ink text-center shadow-e1 w-full max-w-[164px]">
                                <Link to={book.href} className="block">
                                  <span className="font-serif font-bold text-xs text-ink group-hover:text-brand truncate block transition-colors">
                                    {book.title}
                                  </span>
                                  <span className="text-xs text-ink-3 block truncate mt-0.5">
                                    {book.progressSub}
                                  </span>
                                </Link>

                                {isAdmin && (
                                  <label className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-brand-50 text-brand text-xs font-bold cursor-pointer hover:bg-brand-100 transition-colors">
                                    {isUploading ? (
                                      <Loader2 size={11} className="animate-spin" />
                                    ) : null}
                                    <span>{isUploading ? 'আপলোড...' : 'কভার বদলান'}</span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      disabled={isUploading}
                                      onChange={(ev) => void handleCoverUpload(ev, book)}
                                      className="hidden"
                                    />
                                  </label>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                      <div className="shelf-plank w-full mt-4" />
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : editorialDisplayItems.length === 0 && filteredBooks.length === 0 ? (
          <EmptyState
            icon={<BookOpen size={24} />}
            title="কোনো উপাদান পাওয়া যায়নি"
            description="আপনার নির্বাচিত ক্যাটাগরি বা সার্চ কি-ওয়ার্ড দিয়ে কোনো আর্টিকেল পাওয়া যায়নি। অন্য ক্যাটাগরি সিলেক্ট করে দেখতে পারেন।"
            action={
              <button
                type="button"
                onClick={() => {
                  setActiveCategory('all')
                  setSearchQuery('')
                  setSelectedMonth('all')
                }}
                className="px-4 py-2 rounded-full bg-surface border border-ink/15 text-ink text-xs font-semibold hover:border-brand/40 press"
              >
                সবগুলো দেখুন (Reset Filter)
              </button>
            }
          />
        ) : (
          <div className="space-y-6">
            {filteredBooks.length > 0 && activeCategory === 'all' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-serif text-lg font-bold text-ink">
                    প্রকাশিত বইসমূহ
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveCategory('story')}
                    className="text-xs font-bold text-brand hover:underline"
                  >
                    বইয়ের তাক খুলুন →
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                  {filteredBooks.slice(0, 3).map((book) => (
                    <Link
                      key={`book-${book.id}`}
                      to={`/book/${book.id}`}
                      className="group bg-surface rounded-card p-2.5 border border-ink/10 hover:border-brand/40 card-elevated press flex flex-col justify-between"
                    >
                      <div>
                        <div className="aspect-[2/3] rounded-2xl overflow-hidden border border-ink/5 relative bg-surface-2">
                          <BookCoverThumb
                            src={book.cover_url}
                            title={book.title}
                            author={book.author}
                          />
                        </div>
                        <div className="mt-2.5 px-1 space-y-0.5">
                          <h3 className="font-serif text-sm font-semibold text-ink group-hover:text-brand line-clamp-2 leading-snug">
                            {book.title}
                          </h3>
                          <p className="text-xs text-ink-3 truncate">
                            {book.author || 'EngliPro Library'}
                          </p>
                        </div>
                      </div>
                      <div className="mt-2.5 px-1 flex items-center justify-between gap-1">
                        <LevelBadge level={book.level} />
                        <span className="text-xs font-semibold text-brand flex items-center gap-0.5">
                          পড়ুন <ChevronRight size={13} />
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {editorialDisplayItems.length > 0 && (
              <div className="space-y-3">
                {(activeCategory === 'newspaper' || activeCategory === 'all') && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-3">
                      <h2 className="font-serif text-lg font-bold text-ink">
                        পত্রিকা ও সম্পাদকীয়
                      </h2>
                      <span className="text-xs text-ink-3 tabular-nums">
                        {toBnDigits(editorialDisplayItems.length)}টি পাঠ
                      </span>
                    </div>

                    {isAdmin && activeCategory === 'newspaper' && (
                      <button
                        type="button"
                        onClick={() => {
                          setAdminUploadMode('article')
                          setShowAdminUploader((v) => !v)
                        }}
                        className="px-3.5 py-1.5 rounded-full bg-leaf-soft hover:bg-leaf border border-brand/20 text-brand text-xs font-bold inline-flex items-center gap-1.5 shadow-e1 press transition-colors"
                      >
                        {showAdminUploader ? <ChevronUp size={13} /> : <Plus size={13} />}
                        <span>{showAdminUploader ? 'বন্ধ করুন' : 'নতুন আর্টিকেল'}</span>
                      </button>
                    )}
                  </div>
                )}

                {isAdmin && activeCategory === 'newspaper' && showAdminUploader && (
                  <div className="animate-fade-in">
                    <AdminArticlesTab
                      compact
                      defaultSection="newspaper"
                      onPublished={fetchPortalContent}
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {editorialDisplayItems.map(
                    ({ article: art, chapterCount, isBook, resumeChapterId, resumeIndex }) => {
                      const sec = art.section?.toLowerCase() || 'newspaper'
                      const isMultiChapterBook =
                        (isBook || sec === 'story') &&
                        chapterCount > 1 &&
                        Boolean(art.source)
                      const targetId = resumeChapterId || art.id

                      const tagInfo =
                        {
                          newspaper: 'NEWSPAPER',
                          editorial: 'EDITORIAL',
                          story: 'STORYBOOK',
                          journal: 'JOURNAL',
                          passage: 'BCS PASSAGE',
                        }[sec] || 'EDITORIAL'

                      const headline = isMultiChapterBook
                        ? art.source || art.title
                        : art.title
                      const cov = coverageMap[art.id]

                      return (
                        <Link
                          key={art.id}
                          to={
                            isMultiChapterBook && art.source
                              ? `/book/story/${encodeURIComponent(art.source)}`
                              : `/article/${targetId}`
                          }
                          className="group press hover-lift bg-surface rounded-[22px] overflow-hidden border border-ink/10 shadow-e1 flex flex-col"
                        >
                          <div className="aspect-[16/9] w-full overflow-hidden bg-brand-900 relative">
                            <EditorialCoverImage
                              src={art.cover_image}
                              title={headline}
                              sourceLabel={art.source || art.author}
                            />
                            {cov && (
                              <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-nav/85 text-leaf tabular-nums">
                                {cov.matchPct}% Match
                              </span>
                            )}
                          </div>

                          <div className="p-4 flex-1 flex flex-col justify-between space-y-2.5">
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                <span className="text-xs font-bold text-brand uppercase tracking-wide">
                                  {tagInfo}
                                </span>
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <LevelBadge level={art.level} />
                                  {isAdmin && !art.is_published && (
                                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-gold-soft text-gold-ink">
                                      Draft
                                    </span>
                                  )}
                                  {isMultiChapterBook && (
                                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-brand text-white tabular-nums">
                                      {toBnDigits(chapterCount)} অধ্যায়
                                    </span>
                                  )}
                                  {resumeIndex && isMultiChapterBook && (
                                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-gold-soft text-gold-ink tabular-nums">
                                      {toBnDigits(resumeIndex)}/{toBnDigits(chapterCount)} পড়া
                                    </span>
                                  )}
                                </div>
                              </div>

                              <h3 className="font-serif font-bold text-base sm:text-lg text-ink group-hover:text-brand leading-snug line-clamp-2 transition-colors">
                                {headline}
                              </h3>
                            </div>

                            <div className="pt-2 border-t border-ink/5 flex items-center justify-between gap-2 text-xs text-ink-3">
                              <span>
                                {toBnDigits(art.read_minutes || 4)} মিনিট পাঠ
                              </span>

                              <div className="flex items-center gap-2 shrink-0">
                                {isAdmin && !isMultiChapterBook && (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={(e) => void handleTogglePublish(e, art)}
                                      title={
                                        art.is_published
                                          ? 'Unpublish (Draft করুন)'
                                          : 'Publish করুন'
                                      }
                                      className={`p-1.5 rounded-lg border transition-colors ${
                                        art.is_published
                                          ? 'bg-brand-50 border-brand/25 text-brand hover:bg-brand-100'
                                          : 'bg-gold-soft border-gold/25 text-gold-ink'
                                      }`}
                                    >
                                      {art.is_published ? (
                                        <Eye size={13} />
                                      ) : (
                                        <EyeOff size={13} />
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => void handleDeleteArticle(e, art)}
                                      title="মুছে ফেলুন"
                                      className="p-1.5 rounded-lg border border-ink/10 text-ink-3 hover:text-terra hover:border-terra/30 hover:bg-terra-soft transition-colors"
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  </div>
                                )}

                                <span className="font-bold text-brand inline-flex items-center gap-0.5">
                                  <span>পড়ুন →</span>
                                </span>
                              </div>
                            </div>
                          </div>
                        </Link>
                      )
                    },
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
