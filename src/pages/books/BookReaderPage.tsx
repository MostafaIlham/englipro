import { useState, useEffect, useMemo } from 'react'
import { useParams, useSearchParams, Link } from 'react-router-dom'
import {
  ChevronLeft,
  ChevronRight,
  BookOpen,
  List,
  X,
  Clock,
  StickyNote,
  Volume2,
  LocateFixed,
  Sparkles,
  Loader2,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { prewarmArticleVocabulary } from '../../lib/prewarmDictionary'
import { prewarmContentGlossary } from '../../lib/contentGlossary'
import type { PhraseEntry } from '../../lib/phraseTagger'
import type { WordOriginInput } from '../../lib/wordRevisionRpc'
import {
  getArticleNotes,
  upsertArticleNote,
  type ArticleNoteItem,
} from '../../lib/articleNotebook'
import {
  recordStudioBookComplete,
  recordStudioBookOpen,
} from '../../lib/bookProgressStorage'
import WordPopup from '../../components/WordPopup'
import BookBlockRenderer, {
  type ReaderFontSize,
  type ReaderThemeMode,
  type FigureZoomPayload,
} from '../../components/books/BookBlockRenderer'
import { Skeleton } from '../../components/ui/Skeleton'
import { EmptyState } from '../../components/ui/EmptyState'
import type {
  BookRecord,
  BookChapterRecord,
  PublishedContentBlock,
} from '../../types/bookBlocks'

const READER_PREFS_STORAGE_KEY = 'englipro_reader_prefs'

interface ReaderPrefs {
  fontSize: ReaderFontSize
  theme: ReaderThemeMode
}

function loadReaderPrefs(): ReaderPrefs {
  try {
    const raw = localStorage.getItem(READER_PREFS_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<{ fontSize: string; theme: string }>
      const fontSize: ReaderFontSize =
        parsed.fontSize === 'sm' || parsed.fontSize === 'md' || parsed.fontSize === 'lg'
          ? parsed.fontSize
          : 'md'
      const theme: ReaderThemeMode =
        parsed.theme === 'paper' ||
        parsed.theme === 'white' ||
        parsed.theme === 'sepia' ||
        parsed.theme === 'night'
          ? parsed.theme
          : 'paper'
      return { fontSize, theme }
    }
    const legacySize = localStorage.getItem('englipro_font_size')
    const legacyTheme = localStorage.getItem('englipro_reader_theme')
    return {
      fontSize: legacySize === 'sm' ? 'sm' : legacySize === 'lg' ? 'lg' : 'md',
      theme:
        legacyTheme === 'white'
          ? 'white'
          : legacyTheme === 'sepia'
            ? 'sepia'
            : legacyTheme === 'dark'
              ? 'night'
              : 'paper',
    }
  } catch {
    return { fontSize: 'md', theme: 'paper' }
  }
}

function toRomanNumeral(num: number): string {
  const safe = Math.max(1, Math.min(3999, Math.trunc(num) || 1))
  const table: Array<[number, string]> = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ]
  let rem = safe
  let out = ''
  for (const [val, sym] of table) {
    while (rem >= val) {
      out += sym
      rem -= val
    }
  }
  return out
}

const THEME_OPTIONS: Array<{
  id: ReaderThemeMode
  label: string
  swatchClass: string
}> = [
  { id: 'paper', label: 'Classic', swatchClass: 'bg-[#F6F2E9] border-[#1F2421]/30' },
  { id: 'white', label: 'White', swatchClass: 'bg-[#FFFFFF] border-[#111827]/30' },
  { id: 'sepia', label: 'Warm Sand', swatchClass: 'bg-[#EFE5D1] border-[#2B241D]/30' },
  { id: 'night', label: 'Dark', swatchClass: 'bg-[#141A17] border-white/40' },
]

type BookMetadata = Pick<
  BookRecord,
  'id' | 'title' | 'author' | 'category' | 'level' | 'cover_url' | 'status'
>

type ChapterMetadata = Pick<
  BookChapterRecord,
  'id' | 'idx' | 'title' | 'word_count' | 'published_at'
>

type ActiveChapterData = Pick<
  BookChapterRecord,
  'id' | 'idx' | 'title' | 'start_page' | 'end_page' | 'published_blocks' | 'word_count' | 'published_at'
>

interface LoadedBookState {
  bookId: string
  book: BookMetadata | null
  chapters: ChapterMetadata[]
}

interface LoadedChapterState {
  chapterId: string
  data: ActiveChapterData | null
}

interface UserWordDictionaryJoin {
  word:
    | { word: string | null; word_root: string | null }
    | Array<{ word: string | null; word_root: string | null }>
    | null
}

function formatCategoryLabel(category: BookRecord['category']): string {
  switch (category) {
    case 'story':
      return 'STORYBOOK'
    case 'ielts':
      return 'IELTS READER'
    case 'bcs':
      return 'BCS READER'
    case 'nonfiction':
      return 'NONFICTION BOOK'
  }
}

export default function BookReaderPage() {
  const { bookId } = useParams<{ bookId: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const { user, isAdmin } = useAuth()

  const [loadedBook, setLoadedBook] = useState<LoadedBookState | null>(null)
  const [loadedChapter, setLoadedChapter] = useState<LoadedChapterState | null>(null)

  // Shared Phase D reading preferences
  const [initialPrefs] = useState<ReaderPrefs>(loadReaderPrefs)
  const [fontSize, setFontSize] = useState<ReaderFontSize>(initialPrefs.fontSize)
  const [readerTheme, setReaderTheme] = useState<ReaderThemeMode>(initialPrefs.theme)
  const [showAaMenu, setShowAaMenu] = useState(false)
  const [showChapterDrawer, setShowChapterDrawer] = useState(false)
  const [showInsightBoxes, setShowInsightBoxes] = useState<boolean>(() => {
    try {
      return localStorage.getItem('englipro_show_insight_boxes') !== 'false'
    } catch {
      return true
    }
  })
  const [showMarginaliaDrawer, setShowMarginaliaDrawer] = useState(false)
  const [marginaliaItems, setMarginaliaItems] = useState<ArticleNoteItem[]>([])
  const [badgePulse, setBadgePulse] = useState(false)
  const [highlightedMarginaliaWord, setHighlightedMarginaliaWord] = useState<string | null>(null)
  const [scrollProgress, setScrollProgress] = useState(0)

  // WordPopup + saved words state
  const [selectedWord, setSelectedWord] = useState<string | null>(null)
  const [selectedSentence, setSelectedSentence] = useState<string | null>(null)
  const [selectedPhrase, setSelectedPhrase] = useState<PhraseEntry | null>(null)
  const [isPopupOpen, setIsPopupOpen] = useState(false)
  const [savedWords, setSavedWords] = useState<Set<string>>(new Set())

  // Optional zoom lightbox for figure blocks
  const [zoomedFigure, setZoomedFigure] = useState<FigureZoomPayload | null>(null)
  const [isZoomed2x, setIsZoomed2x] = useState(false)
  const [prewarmRunning, setPrewarmRunning] = useState(false)
  const [prewarmStatus, setPrewarmStatus] = useState<string | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(
        READER_PREFS_STORAGE_KEY,
        JSON.stringify({ fontSize, theme: readerTheme }),
      )
    } catch {
      // Ignore storage errors
    }
  }, [fontSize, readerTheme])

  useEffect(() => {
    try {
      localStorage.setItem('englipro_show_insight_boxes', String(showInsightBoxes))
    } catch {
      // Ignore storage errors
    }
  }, [showInsightBoxes])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowMarginaliaDrawer(false)
        setShowChapterDrawer(false)
        setShowAaMenu(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Track vertical scroll progress
  useEffect(() => {
    const onScroll = () => {
      const doc = document.documentElement
      const total = doc.scrollHeight - doc.clientHeight
      const currentY = window.scrollY
      setScrollProgress(
        total > 0 ? Math.min(100, Math.round((currentY / total) * 100)) : 0,
      )
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // Load user's saved vocabulary words
  useEffect(() => {
    if (!user) return
    let cancelled = false
    async function loadSavedWords() {
      try {
        const { data } = await supabase
          .from('user_words')
          .select('word:dictionary(word, word_root)')
          .eq('user_id', user!.id)
          .eq('is_saved', true)

        if (!cancelled && data) {
          const set = new Set<string>()
          for (const row of data as UserWordDictionaryJoin[]) {
            const dict = Array.isArray(row.word) ? row.word[0] : row.word
            if (dict?.word) set.add(dict.word.toLowerCase())
            if (dict?.word_root) set.add(dict.word_root.toLowerCase())
          }
          setSavedWords(set)
        }
      } catch (err) {
        console.error('Error loading saved words for book reader:', err)
      }
    }
    loadSavedWords()
    return () => {
      cancelled = true
    }
  }, [user])

  // Fetch book metadata + lightweight published chapter index (no blocks yet)
  useEffect(() => {
    if (!bookId) return
    const targetBookId = bookId
    let cancelled = false

    async function fetchBookAndChapterIndex() {
      try {
        const [bookRes, chaptersRes] = await Promise.all([
          supabase
            .from('books')
            .select('id, title, author, category, level, cover_url, status')
            .eq('id', targetBookId)
            .maybeSingle(),
          supabase
            .from('book_chapters')
            .select('id, idx, title, word_count, published_at')
            .eq('book_id', targetBookId)
            .not('published_at', 'is', null)
            .order('idx', { ascending: true }),
        ])

        if (!cancelled) {
          setLoadedBook({
            bookId: targetBookId,
            book: (bookRes.data as BookMetadata | null) ?? null,
            chapters: (chaptersRes.data as ChapterMetadata[] | null) ?? [],
          })
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Error loading book metadata:', err)
          setLoadedBook({ bookId: targetBookId, book: null, chapters: [] })
        }
      }
    }

    fetchBookAndChapterIndex()
    return () => {
      cancelled = true
    }
  }, [bookId])

  const loadingBook = Boolean(bookId) && loadedBook?.bookId !== bookId
  const book = bookId && loadedBook?.bookId === bookId ? loadedBook.book : null
  const chapters = useMemo(
    () => (bookId && loadedBook?.bookId === bookId ? loadedBook.chapters : []),
    [bookId, loadedBook],
  )

  // Resolve requested ?chapter=<idx> or default to first published chapter
  const chapterQueryRaw = searchParams.get('chapter')
  const activeChapterMeta = useMemo<ChapterMetadata | null>(() => {
    if (chapters.length === 0) return null
    if (chapterQueryRaw !== null) {
      const parsedIdx = Number.parseInt(chapterQueryRaw, 10)
      if (Number.isFinite(parsedIdx)) {
        const match = chapters.find((ch) => ch.idx === parsedIdx)
        if (match) return match
      }
    }
    return chapters[0]
  }, [chapters, chapterQueryRaw])

  // Fetch only the currently active chapter's compiled published_blocks
  useEffect(() => {
    if (!activeChapterMeta) return

    const chapterId = activeChapterMeta.id
    let cancelled = false
    window.scrollTo({ top: 0, behavior: 'auto' })

    async function fetchActiveChapterBlocks() {
      try {
        const { data } = await supabase
          .from('book_chapters')
          .select(
            'id, idx, title, start_page, end_page, published_blocks, word_count, published_at',
          )
          .eq('id', chapterId)
          .maybeSingle()

        if (!cancelled) {
          setLoadedChapter({
            chapterId,
            data: (data as ActiveChapterData | null) ?? null,
          })
        }
      } catch (err) {
        if (!cancelled) {
          console.error('Error loading chapter blocks:', err)
          setLoadedChapter({ chapterId, data: null })
        }
      }
    }

    fetchActiveChapterBlocks()
    return () => {
      cancelled = true
    }
  }, [activeChapterMeta])

  const loadingChapter =
    Boolean(activeChapterMeta) && loadedChapter?.chapterId !== activeChapterMeta?.id
  const activeChapter =
    activeChapterMeta && loadedChapter?.chapterId === activeChapterMeta.id
      ? loadedChapter.data
      : null

  useEffect(() => {
    if (!book?.id || !activeChapterMeta?.idx) return
    recordStudioBookOpen(book.id, activeChapterMeta.idx)
  }, [book?.id, activeChapterMeta?.idx])

  useEffect(() => {
    if (!book?.id || !activeChapterMeta?.idx || loadingChapter) return
    if (scrollProgress >= 75) {
      recordStudioBookComplete(book.id, activeChapterMeta.idx)
    }
  }, [book?.id, activeChapterMeta?.idx, scrollProgress, loadingChapter])

  const effectiveSavedWords = useMemo(
    () => (user ? savedWords : new Set<string>()),
    [user, savedWords],
  )

  const activeIndex = useMemo(
    () =>
      activeChapterMeta
        ? chapters.findIndex((ch) => ch.id === activeChapterMeta.id)
        : -1,
    [chapters, activeChapterMeta],
  )
  const prevChapter = activeIndex > 0 ? chapters[activeIndex - 1] : null
  const nextChapter =
    activeIndex >= 0 && activeIndex + 1 < chapters.length
      ? chapters[activeIndex + 1]
      : null

  const activeBlocks: PublishedContentBlock[] = useMemo(() => {
    if (!activeChapter || !Array.isArray(activeChapter.published_blocks)) {
      return []
    }
    return activeChapter.published_blocks
  }, [activeChapter])

  const marginaliaStorageKey = useMemo(
    () =>
      bookId && activeChapterMeta?.id
        ? `book_${bookId}_ch_${activeChapterMeta.id}`
        : null,
    [bookId, activeChapterMeta?.id],
  )

  useEffect(() => {
    if (!marginaliaStorageKey) {
      setMarginaliaItems([])
      return
    }
    setMarginaliaItems(getArticleNotes(marginaliaStorageKey))
  }, [marginaliaStorageKey])

  const triggerBadgePulse = () => {
    setBadgePulse(true)
    setTimeout(() => setBadgePulse(false), 700)
  }

  const playWordAudio = (wordText: string) => {
    if ('speechSynthesis' in window && wordText) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(wordText)
      utterance.lang = 'en-US'
      utterance.rate = 0.9
      window.speechSynthesis.speak(utterance)
    }
  }

  const handleScrollToMarginaliaWord = (wordText: string) => {
    const targetLower = wordText.trim().toLowerCase()
    setShowMarginaliaDrawer(false)
    setHighlightedMarginaliaWord(targetLower)
    setTimeout(() => {
      const spans = document.querySelectorAll<HTMLElement>('[data-word]')
      for (const el of spans) {
        const w = el.dataset.word?.replace(/[\u2018\u2019]/g, "'").toLowerCase() || ''
        if (w === targetLower || w.includes(targetLower)) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' })
          break
        }
      }
    }, 150)
  }

  const handleWordTap = (
    word: string,
    contextSentence?: string,
    matchedPhrase?: PhraseEntry | null,
  ) => {
    setSelectedWord(word)
    setSelectedSentence(contextSentence || null)
    setSelectedPhrase(matchedPhrase || null)
    setHighlightedMarginaliaWord(null)
    setIsPopupOpen(true)

    if (marginaliaStorageKey) {
      const entryText = (matchedPhrase?.phrase || word).trim()
      const normKey = entryText.toLowerCase()
      const updated = upsertArticleNote(marginaliaStorageKey, {
        key: normKey,
        text: entryText,
        kind: matchedPhrase ? 'phrase' : 'word',
        banglaMeaning: matchedPhrase?.bangla || undefined,
        sentence: contextSentence || undefined,
        isSaved: savedWords.has(normKey),
      })
      setMarginaliaItems(updated)
      triggerBadgePulse()
    }
  }

  const handleSelectChapter = (idx: number) => {
    setShowChapterDrawer(false)
    setShowMarginaliaDrawer(false)
    setShowAaMenu(false)
    setScrollProgress(0)
    setSearchParams({ chapter: String(idx) })
  }

  const outerBgClass =
    readerTheme === 'night'
      ? 'bg-[#141A17] text-[#E5E7EB] [&_.bg-brand\\/15]:!bg-[#34D399]/25 [&_.bg-brand\\/15]:text-white [&_.underline]:decoration-leaf [&_.phrase-tagged]:[text-decoration-color:rgba(198,243,107,0.55)]'
      : readerTheme === 'sepia'
        ? 'bg-[#EFE5D1] text-[#2B241D]'
        : readerTheme === 'white'
          ? 'bg-[#FFFFFF] text-[#111827]'
          : 'bg-[#F6F2E9] text-[#1F2421]'

  const stickyHeaderThemeClass =
    readerTheme === 'night'
      ? 'bg-[#141A17]/92 border-[#E5E7EB]/10 text-[#E5E7EB]'
      : readerTheme === 'sepia'
        ? 'bg-[#EFE5D1]/92 border-[#2B241D]/12 text-[#2B241D]'
        : readerTheme === 'white'
          ? 'bg-[#FFFFFF]/92 border-[#111827]/10 text-[#111827]'
          : 'bg-[#F6F2E9]/92 border-[#1F2421]/10 text-[#1F2421]'

  const controlBtnThemeClass =
    readerTheme === 'night'
      ? 'bg-[#1E2623] border-[#E5E7EB]/15 text-[#E5E7EB] hover:border-[#34D399]'
      : readerTheme === 'sepia'
        ? 'bg-[#E5D7BC] border-[#2B241D]/15 text-[#2B241D] hover:border-brand'
        : readerTheme === 'white'
          ? 'bg-[#F9FAFB] border-[#111827]/12 text-[#111827] hover:border-brand/40'
          : 'bg-surface border-ink/10 text-[#1F2421] hover:border-brand/40'

  const subCardThemeClass =
    readerTheme === 'night'
      ? 'bg-[#1E2623] border-[#E5E7EB]/10 text-[#E5E7EB] hover:border-[#34D399]/50'
      : readerTheme === 'sepia'
        ? 'bg-[#E5D7BC] border-[#2B241D]/10 text-[#2B241D] hover:border-brand/40'
        : readerTheme === 'white'
          ? 'bg-[#F9FAFB] border-[#111827]/10 text-[#111827] hover:border-brand/35'
          : 'bg-surface border-ink/10 text-[#1F2421] hover:border-brand/35'

  const accentTextClass =
    readerTheme === 'night' ? 'text-[#34D399]' : 'text-brand'

  if (loadingBook) {
    return (
      <div className={`min-h-screen transition-colors ${outerBgClass}`}>
        <div className="max-w-[65ch] mx-auto px-5 py-8 space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-current/10">
            <Skeleton className="w-10 h-10 rounded-full" />
            <Skeleton className="w-36 h-10 rounded-full" />
            <Skeleton className="w-14 h-10 rounded-full" />
          </div>
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-10 w-5/6" />
          <Skeleton className="h-4 w-44" />
          <div className="space-y-3 pt-4">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        </div>
      </div>
    )
  }

  if (!book) {
    return (
      <div className={`min-h-screen px-5 py-16 flex items-center justify-center ${outerBgClass}`}>
        <div className="w-full max-w-md">
          <EmptyState
            icon={<BookOpen size={24} />}
            title="বইটি পাওয়া যায়নি"
            description="হয়তো এই বইটি এখনও প্রকাশিত হয়নি অথবা লিঙ্কটি সঠিক নয়।"
            action={
              <Link
                to="/articles"
                className="inline-flex items-center justify-center px-6 py-2.5 rounded-full bg-brand text-white text-sm font-semibold press"
              >
                পাঠাগারে ফিরুন
              </Link>
            }
          />
        </div>
      </div>
    )
  }

  if (chapters.length === 0 || !activeChapterMeta) {
    return (
      <div className={`min-h-screen px-5 py-16 flex items-center justify-center ${outerBgClass}`}>
        <div className="w-full max-w-md">
          <EmptyState
            icon={<BookOpen size={24} />}
            title={book.title}
            description="এই বইয়ের কোনো অধ্যায় এখনও প্রকাশিত হয়নি।"
            action={
              <Link
                to="/articles"
                className="inline-flex items-center justify-center px-6 py-2.5 rounded-full bg-brand text-white text-sm font-semibold press"
              >
                পাঠাগারে ফিরুন
              </Link>
            }
          />
        </div>
      </div>
    )
  }

  const estMinutes = Math.max(1, Math.ceil((activeChapterMeta.word_count || 0) / 180))
  const effectiveScrollProgress = loadingChapter ? 0 : scrollProgress

  return (
    <div className={`min-h-screen transition-colors ${outerBgClass}`}>
      {/* ── Minimal Sticky Top Bar + 2px Emerald Scroll Progress Bar ───── */}
      <header
        className={`sticky top-0 z-30 backdrop-blur-md border-b transition-colors ${stickyHeaderThemeClass}`}
      >
        <div className="max-w-[65ch] mx-auto px-5 h-14 flex items-center justify-between gap-2 relative">
          <Link
            to={`/book/${book.id}`}
            className={`h-10 px-3 rounded-full border inline-flex items-center justify-center gap-1 text-xs font-semibold shrink-0 press transition-colors ${controlBtnThemeClass}`}
            aria-label="সূচিপত্রে ফিরুন"
          >
            <ChevronLeft size={16} />
            <span>সূচিপত্র</span>
          </Link>

          <button
            type="button"
            onClick={() => {
              setShowAaMenu(false)
              setShowChapterDrawer(true)
            }}
            className={`min-w-0 flex-1 max-w-[260px] h-10 px-3.5 rounded-full border inline-flex items-center justify-center gap-2 text-xs font-semibold press transition-colors ${controlBtnThemeClass}`}
            aria-label="অধ্যায়সমূহ খুলুন"
          >
            <List size={14} className={`${accentTextClass} shrink-0`} />
            <span className="truncate">
              অধ্যায়সমূহ · {activeChapterMeta.title}
            </span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] tabular-nums shrink-0 ${
                readerTheme === 'night'
                  ? 'bg-leaf text-brand-900'
                  : 'bg-brand-50 text-brand'
              }`}
            >
              {activeIndex >= 0 ? `${activeIndex + 1}/${chapters.length}` : chapters.length}
            </span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {isAdmin && activeBlocks.length > 0 && (
              <button
                type="button"
                disabled={prewarmRunning}
                onClick={async () => {
                  if (prewarmRunning || activeBlocks.length === 0) return
                  setPrewarmRunning(true)
                  setPrewarmStatus('শব্দ যাচাই...')
                  try {
                    const textParts: string[] = [activeChapterMeta.title]
                    for (const blk of activeBlocks) {
                      if (blk.type === 'heading' || blk.type === 'paragraph' || blk.type === 'quote') {
                        textParts.push(blk.text)
                      } else if (blk.type === 'list') {
                        textParts.push(...blk.items)
                      } else if (blk.type === 'box') {
                        if (blk.title) textParts.push(blk.title)
                        textParts.push(...blk.paragraphs)
                      } else if (blk.type === 'figure' && blk.caption) {
                        textParts.push(blk.caption)
                      } else if (blk.type === 'table') {
                        if (blk.header) textParts.push(...blk.header)
                        for (const row of blk.rows) textParts.push(...row)
                      } else if (blk.type === 'visual') {
                        if (blk.caption) textParts.push(blk.caption)
                        if (blk.keyTerms) textParts.push(...blk.keyTerms)
                      }
                    }
                    const fullChapterText = textParts.join('\n')
                    const res = await prewarmArticleVocabulary(
                      fullChapterText,
                      (done, total, added) => {
                        if (total > 0) setPrewarmStatus(`${done}/${total} (${added})`)
                      },
                    )
                    setPrewarmStatus('গ্লসারি তৈরি হচ্ছে...')
                    const glossRes = await prewarmContentGlossary(
                      `chapter:${activeChapterMeta.id}`,
                      fullChapterText,
                      (doneSent, totalSent, savedRows) => {
                        if (totalSent > 0) {
                          setPrewarmStatus(`গ্লসারি ${doneSent}/${totalSent} (${savedRows})`)
                        }
                      },
                    )
                    if (glossRes.error && glossRes.savedRows === 0) {
                      setPrewarmStatus(`শব্দ ${res.addedCount}, গ্লসারি: ${glossRes.error}`)
                    } else if (res.totalMissing === 0 && glossRes.savedRows === 0) {
                      setPrewarmStatus('সব শব্দ ও গ্লসারি সেভ ✓')
                    } else {
                      setPrewarmStatus(`+${res.addedCount} শব্দ, +${glossRes.savedRows} গ্লসারি ✓`)
                    }
                    setTimeout(() => setPrewarmStatus(null), 5000)
                  } catch {
                    setPrewarmStatus('প্রি-সেভ ব্যর্থ')
                    setTimeout(() => setPrewarmStatus(null), 3000)
                  } finally {
                    setPrewarmRunning(false)
                  }
                }}
                className={`h-9 px-2.5 rounded-full border text-xs font-semibold inline-flex items-center gap-1 press transition-colors disabled:opacity-70 ${controlBtnThemeClass}`}
                title="এই অধ্যায়ের সব অজানা শব্দ ডিকশনারিতে প্রি-সেভ করুন (Admin)"
              >
                {prewarmRunning ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Sparkles size={13} className={accentTextClass} />
                )}
                <span className="hidden md:inline">{prewarmStatus || 'শব্দ প্রি-সেভ'}</span>
              </button>
            )}

            {/* Insight Box Toggle */}
            <button
              type="button"
              onClick={() => setShowInsightBoxes((v) => !v)}
              className={`h-9 px-2.5 sm:px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1 press transition-colors ${
                showInsightBoxes
                  ? readerTheme === 'night'
                    ? 'bg-[#0A5C46]/35 border-[#34D399]/40 text-[#C6F36B]'
                    : 'bg-[#EEF8D3] border-[#0A5C46]/30 text-[#0A5C46]'
                  : controlBtnThemeClass
              }`}
              title="সাহিত্যিক নোট ও Phrase Insight বক্স চালু/বন্ধ করুন"
            >
              <span>{showInsightBoxes ? 'নোট: চালু' : 'নোট: বন্ধ'}</span>
            </button>

            {/* 4 Quick Theme Swatches */}
            <div
              className="hidden sm:inline-flex items-center gap-1 px-1.5 h-9 rounded-full border border-current/15"
              role="group"
              aria-label="থিম নির্বাচন"
            >
              {THEME_OPTIONS.map((th) => (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => setReaderTheme(th.id)}
                  title={th.label}
                  aria-label={`${th.label} থিম`}
                  className={`w-5 h-5 rounded-full border transition-transform press ${th.swatchClass} ${
                    readerTheme === th.id
                      ? 'ring-2 ring-[#0A5C46] ring-offset-1 scale-110'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowAaMenu((v) => !v)}
              className={`px-3 h-9 rounded-full border text-xs font-semibold shrink-0 press transition-colors ${controlBtnThemeClass}`}
              aria-label="Reading preferences"
            >
              Aa
            </button>
          </div>

          {/* Aa Popover Menu */}
          {showAaMenu && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setShowAaMenu(false)}
                aria-hidden="true"
              />
              <div
                className={`sheet-in absolute right-5 top-14 z-40 w-72 rounded-card border shadow-e3 p-4 space-y-3.5 ${
                  readerTheme === 'night'
                    ? 'bg-[#1E2623] border-[#E6ECE8]/15 text-[#E6ECE8]'
                    : 'bg-surface border-ink/10 text-ink'
                }`}
              >
                <div>
                  <p className="text-[11px] font-semibold opacity-65 uppercase tracking-wider mb-1.5">
                    ফন্ট সাইজ
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 bg-surface-2/60 p-1 rounded-xl">
                    {(['sm', 'md', 'lg'] as ReaderFontSize[]).map((sz, i) => (
                      <button
                        type="button"
                        key={sz}
                        onClick={() => setFontSize(sz)}
                        className={`py-1.5 rounded-lg text-xs font-semibold transition-all press ${
                          fontSize === sz
                            ? 'bg-brand text-white shadow-e1'
                            : readerTheme === 'night'
                              ? 'text-[#E6ECE8]/80 hover:bg-white/10'
                              : 'text-ink-2 hover:bg-surface'
                        }`}
                      >
                        {i === 0 ? 'A-' : i === 1 ? 'A' : 'A+'}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-semibold opacity-65 uppercase tracking-wider mb-1.5">
                    থিম (Theme)
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 bg-surface-2/60 p-1 rounded-xl">
                    {THEME_OPTIONS.map((th) => (
                      <button
                        type="button"
                        key={th.id}
                        onClick={() => setReaderTheme(th.id)}
                        className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition-all press inline-flex items-center justify-center gap-1.5 ${
                          readerTheme === th.id
                            ? 'bg-brand text-white shadow-e1'
                            : readerTheme === 'night'
                              ? 'text-[#E6ECE8]/80 hover:bg-white/10'
                              : 'text-ink-2 hover:bg-surface'
                        }`}
                      >
                        <span className={`w-3 h-3 rounded-full border ${th.swatchClass}`} />
                        <span>{th.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* 2px Emerald Scroll-Progress Bar */}
        <div className="h-[2px] w-full bg-transparent">
          <div
            className={`h-[2px] transition-[width] duration-75 ${
              readerTheme === 'night' ? 'bg-[#34D399]' : 'bg-brand'
            }`}
            style={{ width: `${effectiveScrollProgress}%` }}
          />
        </div>
      </header>

      {/* ── Editorial Reading Column (65ch) ──────────────────────────────── */}
      <main className="max-w-[65ch] mx-auto px-5 pt-6 pb-24 animate-fade-in">
        {/* Book & Chapter Header */}
        <header className="space-y-2.5 pb-4 mb-4">
          <p className={`text-xs font-semibold uppercase tracking-[0.08em] ${accentTextClass}`}>
            {formatCategoryLabel(book.category)} · {book.title}
          </p>

          <h1 className="font-serif font-bold text-[30px] sm:text-[40px] leading-[1.18] tracking-[-0.015em]">
            {activeChapterMeta.title}
          </h1>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm opacity-70">
            {book.author && <span>{book.author}</span>}
            {book.author && <span>·</span>}
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock size={13} />
              <span>~{estMinutes} মিনিট</span>
            </span>
            {activeChapterMeta.word_count > 0 && (
              <>
                <span>·</span>
                <span className="tabular-nums">{activeChapterMeta.word_count} শব্দ</span>
              </>
            )}
          </div>

          {/* Minimal Editorial Ornament Divider */}
          <div className="pt-4 flex items-center justify-center gap-3 opacity-45" aria-hidden="true">
            <span className="h-px w-16 bg-current" />
            <span className="w-1.5 h-1.5 rotate-45 bg-current" />
            <span className="h-px w-16 bg-current" />
          </div>
        </header>

        {/* Active Chapter Body */}
        {loadingChapter ? (
          <div className="space-y-4 py-2">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
            <Skeleton className="h-36 w-full rounded-card" />
          </div>
        ) : activeBlocks.length === 0 ? (
          <div className="py-6">
            <EmptyState
              icon={<BookOpen size={22} />}
              title="এই অধ্যায়ে কোনো অনুচ্ছেদ পাওয়া যায়নি"
              description="অন্য অধ্যায় নির্বাচন করে পড়া চালিয়ে যেতে পারেন।"
              action={
                chapters.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => setShowChapterDrawer(true)}
                    className="px-5 py-2.5 rounded-full bg-brand text-white text-xs font-semibold press"
                  >
                    অধ্যায়সমূহ দেখুন
                  </button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <article>
            <BookBlockRenderer
              blocks={activeBlocks}
              onWordTap={handleWordTap}
              savedWords={effectiveSavedWords}
              activeWord={highlightedMarginaliaWord ?? selectedWord}
              fontSize={fontSize}
              theme={readerTheme}
              showInsightBoxes={showInsightBoxes}
              enableDropCap
              onFigureClick={(fig) => {
                setZoomedFigure(fig)
                setIsZoomed2x(false)
              }}
            />

            {/* Subtle Roman Numeral Page Footer */}
            <div className="mt-10 pt-4 flex items-center justify-center">
              <span className="text-xs font-serif tracking-[0.22em] uppercase opacity-50">
                PAGE {toRomanNumeral(activeChapter?.start_page || activeChapterMeta.idx)}
              </span>
            </div>
          </article>
        )}

        {/* Bottom Prev / Next Chapter Navigation Cards */}
        {chapters.length > 1 && (
          <nav
            aria-label="অধ্যায় নেভিগেশন"
            className="mt-12 pt-6 border-t border-current/10 grid grid-cols-1 sm:grid-cols-2 gap-3"
          >
            {prevChapter ? (
              <Link
                to={`/book/${book.id}?chapter=${prevChapter.idx}`}
                className={`p-4 rounded-card border shadow-e1 press transition-all flex items-center gap-3 ${subCardThemeClass}`}
              >
                <span className="w-9 h-9 rounded-full border border-current/15 flex items-center justify-center shrink-0">
                  <ChevronLeft size={16} />
                </span>
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold opacity-65 block">
                    আগের অধ্যায়
                  </span>
                  <span className="font-serif text-sm font-semibold line-clamp-1 block">
                    {prevChapter.title}
                  </span>
                </div>
              </Link>
            ) : (
              <div className="hidden sm:block" />
            )}

            {nextChapter && (
              <Link
                to={`/book/${book.id}?chapter=${nextChapter.idx}`}
                onClick={() => recordStudioBookComplete(book.id, activeChapterMeta.idx)}
                className={`p-4 rounded-card border shadow-e1 press transition-all flex items-center justify-between gap-3 ${
                  readerTheme === 'paper'
                    ? 'bg-brand text-white border-brand hover:bg-brand-600'
                    : subCardThemeClass
                }`}
              >
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold opacity-80 block">
                    পরের অধ্যায় (Next Chapter)
                  </span>
                  <span className="font-serif text-sm font-semibold line-clamp-1 block">
                    {nextChapter.title}
                  </span>
                </div>
                <span className="w-9 h-9 rounded-full border border-current/20 flex items-center justify-center shrink-0">
                  <ChevronRight size={16} />
                </span>
              </Link>
            )}
          </nav>
        )}
      </main>

      {/* ── Bottom-Sheet Word Popup ─────────────────────────────────────── */}
      <WordPopup
        word={selectedWord}
        contextSentence={selectedSentence}
        matchedPhrase={selectedPhrase}
        contentKey={activeChapterMeta ? `chapter:${activeChapterMeta.id}` : null}
        origin={
          book
            ? ({
                originType: 'book',
                originId: book.id,
                originTitle: book.title,
                publication: book.author,
                contextSentence: selectedSentence,
              } satisfies WordOriginInput)
            : null
        }
        sourceTitle={book?.title ?? null}
        sourceType="book"
        isOpen={isPopupOpen}
        onClose={() => {
          setIsPopupOpen(false)
          setSelectedWord(null)
          setSelectedSentence(null)
          setSelectedPhrase(null)
        }}
        onWordSaved={(w, meta) => {
          const norm = w.toLowerCase()
          setSavedWords((prev) => new Set([...prev, norm]))
          if (marginaliaStorageKey) {
            const updated = upsertArticleNote(marginaliaStorageKey, {
              key: norm,
              text: w,
              kind: 'word',
              banglaMeaning: meta?.banglaMeaning,
              isSaved: true,
            })
            setMarginaliaItems(updated)
            triggerBadgePulse()
          }
        }}
      />

      {/* ── Floating Right-Edge Bookmark Tab ────────────────────────────── */}
      <button
        type="button"
        onClick={() => setShowMarginaliaDrawer(true)}
        aria-label="শব্দ-নোট (Marginalia) খুলুন"
        title="এই অধ্যায়ের শব্দ ও নোট"
        className={`fixed right-0 top-1/2 -translate-y-1/2 z-30 rounded-l-2xl border border-r-0 px-2.5 py-3 shadow-e2 flex flex-col items-center gap-1.5 press transition-all ${
          badgePulse ? 'scale-110 ring-2 ring-[#0A5C46]' : ''
        } ${controlBtnThemeClass}`}
      >
        <StickyNote size={16} className={accentTextClass} />
        <span className="text-xs font-bold tabular-nums leading-none">
          {marginaliaItems.length}
        </span>
      </button>

      {/* ── Slide-Over Marginalia Drawer ────────────────────────────────── */}
      {showMarginaliaDrawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setShowMarginaliaDrawer(false)}
        >
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Marginalia শব্দ তালিকা"
            onClick={(e) => e.stopPropagation()}
            className={`w-[78vw] sm:w-[360px] max-w-[360px] h-full shadow-e3 border-l flex flex-col ${
              readerTheme === 'night'
                ? 'bg-[#141A17] border-white/10 text-[#E5E7EB]'
                : readerTheme === 'sepia'
                  ? 'bg-[#EFE5D1] border-[#2B241D]/15 text-[#2B241D]'
                  : readerTheme === 'white'
                    ? 'bg-[#FFFFFF] border-[#111827]/12 text-[#111827]'
                    : 'bg-[#F6F2E9] border-[#1F2421]/12 text-[#1F2421]'
            }`}
          >
            <div className="px-4 py-3.5 border-b border-current/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider opacity-65">
                  Marginalia
                </p>
                <h3 className="font-serif text-base font-bold truncate">
                  এই অধ্যায়ের শব্দ ({marginaliaItems.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowMarginaliaDrawer(false)}
                className="w-9 h-9 rounded-full hover:bg-current/10 flex items-center justify-center shrink-0 press"
                aria-label="বন্ধ করুন"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
              {marginaliaItems.length === 0 ? (
                <div className="py-12 text-center space-y-2 opacity-70">
                  <StickyNote size={22} className="mx-auto" />
                  <p className="text-xs">
                    বইয়ের যেকোনো শব্দে ট্যাপ বা সেভ করলে এখানে তালিকা তৈরি হবে।
                  </p>
                </div>
              ) : (
                marginaliaItems.map((item) => (
                  <div
                    key={item.key}
                    className={`p-3 rounded-xl border space-y-1.5 ${subCardThemeClass}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-serif font-bold text-base block truncate">
                          {item.text}
                        </span>
                        {item.banglaMeaning && (
                          <span className="text-xs font-medium opacity-85 block mt-0.5">
                            {item.banglaMeaning}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => playWordAudio(item.text)}
                          title="উচ্চারণ শুনুন"
                          aria-label={`${item.text} উচ্চারণ`}
                          className="w-8 h-8 rounded-full hover:bg-current/10 flex items-center justify-center press"
                        >
                          <Volume2 size={14} className={accentTextClass} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleScrollToMarginaliaWord(item.text)}
                          title="পাঠে শব্দটি দেখুন"
                          aria-label={`${item.text} পাঠে দেখুন`}
                          className="px-2.5 h-8 rounded-full bg-[#0A5C46]/10 hover:bg-[#0A5C46]/20 text-[#0A5C46] dark:text-[#34D399] text-xs font-semibold inline-flex items-center gap-1 press"
                        >
                          <LocateFixed size={12} />
                          <span>দেখুন</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      )}

      {/* ── Full-screen Zoomable Figure Lightbox ────────────────────────── */}
      {zoomedFigure && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center p-4 animate-fade-in"
          onClick={() => {
            setZoomedFigure(null)
            setIsZoomed2x(false)
          }}
        >
          <button
            type="button"
            onClick={() => {
              setZoomedFigure(null)
              setIsZoomed2x(false)
            }}
            className="absolute top-4 right-4 z-10 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center text-lg font-bold"
            aria-label="Close image"
          >
            ✕
          </button>
          <div
            className={
              isZoomed2x
                ? 'overflow-auto max-w-full max-h-[82vh] rounded-xl'
                : 'max-w-full max-h-[82vh]'
            }
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={zoomedFigure.imageUrl}
              alt={zoomedFigure.alt}
              className={
                isZoomed2x
                  ? 'w-[180%] max-w-none cursor-zoom-out rounded-xl shadow-2xl'
                  : 'max-w-full max-h-[82vh] object-contain rounded-xl shadow-2xl cursor-zoom-in'
              }
              onClick={() => setIsZoomed2x((z) => !z)}
            />
          </div>
          <span className="mt-2.5 px-3 py-1 rounded-full bg-white/15 text-white/90 text-[11px] font-semibold">
            {isZoomed2x ? 'স্বাভাবিক করতে ট্যাপ করুন' : 'জুম করতে ছবিতে ট্যাপ করুন'}
          </span>
          {zoomedFigure.caption && (
            <p className="mt-2 text-xs sm:text-sm text-white/90 text-center max-w-lg px-3">
              {zoomedFigure.caption}
            </p>
          )}
        </div>
      )}

      {/* ── Slide-up Chapter Drawer Sheet ───────────────────────────────── */}
      {showChapterDrawer && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/35 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setShowChapterDrawer(false)}
        >
          <div
            className={`w-full max-w-md rounded-t-[28px] sm:rounded-[28px] p-5 shadow-e3 border max-h-[75vh] flex flex-col sheet-in ${
              readerTheme === 'night'
                ? 'bg-[#1E2623] border-[#E6ECE8]/15 text-[#E6ECE8]'
                : readerTheme === 'sepia'
                  ? 'bg-[#F3E9D2] border-[#3B2F22]/15 text-[#3B2F22]'
                  : 'bg-surface border-ink/10 text-ink'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-current/20 mx-auto mb-3 sm:hidden" />
            <div className="flex items-center justify-between pb-3 border-b border-current/10">
              <div className="min-w-0 pr-3">
                <p className="text-[11px] font-semibold opacity-65 uppercase truncate">
                  {book.title}
                </p>
                <h3 className="font-serif text-base font-semibold">
                  অধ্যায়সমূহ ({chapters.length}টি)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowChapterDrawer(false)}
                className="w-10 h-10 rounded-full hover:bg-current/10 flex items-center justify-center shrink-0 press"
                aria-label="বন্ধ করুন"
              >
                <X size={18} />
              </button>
            </div>

            <div className="overflow-y-auto divide-y divide-current/10 mt-2">
              {chapters.map((ch) => {
                const isCurrent = ch.id === activeChapterMeta.id
                return (
                  <button
                    type="button"
                    key={ch.id}
                    onClick={() => handleSelectChapter(ch.idx)}
                    className={`w-full text-left px-3.5 py-3 rounded-xl transition-colors flex items-center justify-between gap-3 ${
                      isCurrent
                        ? 'bg-brand text-white'
                        : 'hover:bg-current/5'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="text-xs font-semibold opacity-75 block tabular-nums">
                        অধ্যায় {ch.idx}
                      </span>
                      <span className="font-serif text-sm font-semibold line-clamp-1 block">
                        {ch.title}
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-semibold tabular-nums shrink-0 px-2.5 py-0.5 rounded-full ${
                        isCurrent
                          ? 'bg-white/20 text-white'
                          : 'bg-current/10 opacity-75'
                      }`}
                    >
                      {ch.word_count} শব্দ
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
