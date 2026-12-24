import { useState, useEffect, useMemo, useRef } from 'react'
import { useParams, Link } from 'react-router-dom'
import {
  ChevronLeft,
  BookOpen,
  Layers,
  EyeOff,
  ChevronRight,
  Share2,
  Check,
  Volume2,
  Square,
  CheckCircle2,
  XCircle,
  List,
  X,
  BookMarked,
  Sparkles,
  Loader2,
  StickyNote,
  LocateFixed,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { cleanArticleText } from '../../lib/cleanArticleText'
import { parseBookCallout } from '../../lib/bookCallouts'
import { prewarmArticleVocabulary } from '../../lib/prewarmDictionary'
import { prewarmContentGlossary } from '../../lib/contentGlossary'
import type { WordOriginInput, WordOriginType } from '../../lib/wordRevisionRpc'
import {
  getArticleNotes,
  upsertArticleNote,
  removeArticleNote,
  clearArticleNotes,
  type ArticleNoteItem,
} from '../../lib/articleNotebook'
import type { PhraseEntry } from '../../lib/phraseTagger'
import type { Article, ArticleSentence } from '../../types'
import TappableText from '../../components/TappableText'
import WordPopup from '../../components/WordPopup'
import BookCalloutBox from '../../components/BookCalloutBox'
import ArticleNotesModal from '../../components/ArticleNotesModal'
import { Skeleton } from '../../components/ui/Skeleton'
import { EmptyState } from '../../components/ui/EmptyState'

type ReadingMode = 'paragraph' | 'sentence' | 'tap_only'
type FontSize = 'sm' | 'md' | 'lg'
type LineHeightMode = 'compact' | 'normal' | 'relaxed'
type ReaderTheme = 'paper' | 'white' | 'sepia' | 'night'

const BOOK_THEME_OPTIONS: Array<{
  id: ReaderTheme
  label: string
  swatchClass: string
}> = [
  { id: 'paper', label: 'Classic', swatchClass: 'bg-[#F6F2E9] border-[#1F2421]/30' },
  { id: 'white', label: 'White', swatchClass: 'bg-[#FFFFFF] border-[#111827]/30' },
  { id: 'sepia', label: 'Warm Sand', swatchClass: 'bg-[#EFE5D1] border-[#2B241D]/30' },
  { id: 'night', label: 'Dark', swatchClass: 'bg-[#141A17] border-white/40' },
]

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

const READER_PREFS_STORAGE_KEY = 'englipro_reader_prefs'

interface ReaderPrefs {
  fontSize: FontSize
  theme: ReaderTheme
}

function loadReaderPrefs(): ReaderPrefs {
  try {
    const raw = localStorage.getItem(READER_PREFS_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<{ fontSize: string; theme: string }>
      const fs: FontSize =
        parsed.fontSize === 'sm' || parsed.fontSize === 'md' || parsed.fontSize === 'lg'
          ? parsed.fontSize
          : 'md'
      const th: ReaderTheme =
        parsed.theme === 'paper' ||
        parsed.theme === 'white' ||
        parsed.theme === 'sepia' ||
        parsed.theme === 'night'
          ? parsed.theme
          : 'paper'
      return { fontSize: fs, theme: th }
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

interface QuickQuestion {
  question: string
  options: string[]
  correctIndex: number
}

function buildQuickQuestions(title: string, paragraphs: string[]): QuickQuestion[] {
  const cleanTitle = title.replace(/[*=]{1,2}/g, '').trim()
  const cleanParas = paragraphs
    .filter(p => {
      const t = p.trim()
      return t.length > 0 && !/^!\[/.test(t) && !/^\[BOX/i.test(t) && !/^##\s+/.test(t)
    })
    .map(p =>
      p
        .replace(/^\s*(?:-\s+|\d{1,2}[.)]\s+)/, '')
        .replace(/[*=]{1,2}/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(p => p.length > 40)
  if (cleanParas.length === 0) return []

  const firstSentence = cleanParas[0].split(/(?<=[.!?])\s+/)[0]?.trim() || cleanTitle
  const words = cleanParas.join(' ').match(/\b[a-zA-Z]{6,}\b/g) || []
  const uniqueLong = Array.from(new Set(words.map(w => w.toLowerCase())))
    .filter(w => !['about', 'there', 'which', 'their', 'would', 'should', 'could', 'other'].includes(w))

  const questions: QuickQuestion[] = [
    {
      question: 'এই আর্টিকেলটির মূল বিষয়বস্তু কোনটি?',
      options: [
        cleanTitle.length > 65 ? cleanTitle.slice(0, 62) + '...' : cleanTitle,
        'Purely fictional entertainment with no real-world context',
        'A technical manual on computer hardware repair',
      ],
      correctIndex: 0,
    },
  ]

  if (uniqueLong.length >= 3) {
    const target = uniqueLong[0]
    const snippet = firstSentence.length > 80 ? firstSentence.slice(0, 78) + '...' : firstSentence
    questions.push({
      question: `নিচের কোন শব্দটি এই লেখার প্রথম অংশে ("${snippet}") ব্যবহৃত হয়েছে?`,
      options: [
        uniqueLong[1] || 'nevertheless',
        target,
        'photosynthesis',
      ],
      correctIndex: 1,
    })
  }

  return questions
}

export default function NewspaperPage() {
  const { id } = useParams<{ id: string }>()
  const { user, isAdmin } = useAuth()

  const [article, setArticle] = useState<Article | null>(null)
  const [sentences, setSentences] = useState<ArticleSentence[]>([])
  const [loading, setLoading] = useState(true)

  // Reader controls (persisted in localStorage)
  const [readingMode, setReadingMode] = useState<ReadingMode>('tap_only')
  const [initialPrefs] = useState<ReaderPrefs>(loadReaderPrefs)
  const [fontSize, setFontSize] = useState<FontSize>(initialPrefs.fontSize)
  const [lineHeightMode, setLineHeightMode] = useState<LineHeightMode>(
    () => (localStorage.getItem('englipro_line_height') as LineHeightMode) || 'normal'
  )
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>(initialPrefs.theme)
  const [showAaMenu, setShowAaMenu] = useState(false)
  const [showChapterSheet, setShowChapterSheet] = useState(false)
  const [scrollProgress, setScrollProgress] = useState(0)
  const [showSpeakerFab, setShowSpeakerFab] = useState(true)

  // Audio playback for article
  const [isSpeaking, setIsSpeaking] = useState(false)
  const ttsCancelledRef = useRef(false)

  // Word Popup state
  const [selectedWord, setSelectedWord] = useState<string | null>(null)
  const [selectedSentence, setSelectedSentence] = useState<string | null>(null)
  const [selectedPhrase, setSelectedPhrase] = useState<PhraseEntry | null>(null)
  const [isPopupOpen, setIsPopupOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [prewarmRunning, setPrewarmRunning] = useState(false)
  const [prewarmStatus, setPrewarmStatus] = useState<string | null>(null)
  const [showInsightBoxes, setShowInsightBoxes] = useState<boolean>(() => {
    try {
      return localStorage.getItem('englipro_show_insight_boxes') !== 'false'
    } catch {
      return true
    }
  })
  const [showMarginaliaDrawer, setShowMarginaliaDrawer] = useState(false)
  const [badgePulse, setBadgePulse] = useState(false)
  const [highlightedMarginaliaWord, setHighlightedMarginaliaWord] = useState<string | null>(null)
  const [zoomedImage, setZoomedImage] = useState<{ url: string; caption: string } | null>(null)
  const [isZoomed2x, setIsZoomed2x] = useState(false)

  // Track saved words & session taps (for re-read tracker)
  const [savedWords, setSavedWords] = useState<Set<string>>(new Set())
  const [sessionSavedCount, setSessionSavedCount] = useState(0)
  const [tapCount, setTapCount] = useState(0)
  const [articleNotes, setArticleNotes] = useState<ArticleNoteItem[]>([])
  const [showNotesModal, setShowNotesModal] = useState(false)

  // Book chapters state (for multi-chapter books in section === 'story')
  const [bookChapters, setBookChapters] = useState<{ id: string; title: string; subtitle: string | null }[]>([])

  // Quick comprehension check state
  const [answers, setAnswers] = useState<Record<number, number>>({})

  useEffect(() => {
    try {
      localStorage.setItem(
        READER_PREFS_STORAGE_KEY,
        JSON.stringify({ fontSize, theme: readerTheme })
      )
    } catch {
      // Ignore storage errors
    }
  }, [fontSize, readerTheme])
  useEffect(() => {
    localStorage.setItem('englipro_line_height', lineHeightMode)
  }, [lineHeightMode])

  useEffect(() => {
    let lastY = window.scrollY
    let saveTimer: ReturnType<typeof setTimeout> | null = null
    const onScroll = () => {
      const doc = document.documentElement
      const total = doc.scrollHeight - doc.clientHeight
      const currentY = window.scrollY
      setScrollProgress(total > 0 ? Math.min(100, Math.round((currentY / total) * 100)) : 0)
      if (currentY <= 40 || currentY < lastY - 8) {
        setShowSpeakerFab(true)
      } else if (currentY > 80 && currentY > lastY + 8) {
        setShowSpeakerFab(false)
      }
      lastY = currentY

      if (article?.id) {
        if (saveTimer) clearTimeout(saveTimer)
        saveTimer = setTimeout(() => {
          const bookKey = article.source || article.id
          localStorage.setItem(
            `englipro_resume_${bookKey}`,
            JSON.stringify({ articleId: article.id, scrollY: Math.round(currentY) })
          )
        }, 350)
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      if (saveTimer) clearTimeout(saveTimer)
    }
  }, [article?.id, article?.source])

  // Restore saved scroll position when reopening a chapter, or reset to top on chapter change
  useEffect(() => {
    if (loading || !article?.id) return
    const bookKey = article.source || article.id
    let restored = false
    try {
      const raw = localStorage.getItem(`englipro_resume_${bookKey}`)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed?.articleId === article.id && typeof parsed.scrollY === 'number' && parsed.scrollY > 120) {
          restored = true
          requestAnimationFrame(() => window.scrollTo({ top: parsed.scrollY, behavior: 'auto' }))
        }
      }
    } catch {
      // ignore storage errors
    }
    if (!restored) {
      window.scrollTo({ top: 0, behavior: 'auto' })
    }
  }, [loading, article?.id, article?.source])

  useEffect(() => {
    ttsCancelledRef.current = true
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
    setIsSpeaking(false)
    return () => {
      ttsCancelledRef.current = true
      if ('speechSynthesis' in window) window.speechSynthesis.cancel()
    }
  }, [id])

  useEffect(() => {
    async function fetchArticle() {
      setLoading(true)
      setTapCount(0)
      setAnswers({})
      try {
        let query = supabase.from('articles').select('*')

        if (id && id !== 'today') {
          query = query.eq('id', id)
        } else {
          query = query
            .eq('is_published', true)
            .neq('section', 'story')
            .order('published_at', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(1)
        }

        const { data: art } = await query.maybeSingle()

        if (art) {
          setArticle(art as Article)
          setArticleNotes(getArticleNotes(art.id))

          const { data: sentData } = await supabase
            .from('article_sentences')
            .select('*')
            .eq('article_id', art.id)
            .order('position', { ascending: true })

          if (sentData) {
            setSentences(sentData as ArticleSentence[])
          }

          // Load sibling book chapters if this is a book/story with a book source
          if (art.source) {
            const { data: chData } = await supabase
              .from('articles')
              .select('id, title, subtitle, published_at')
              .eq('source', art.source)
              .eq('is_published', true)
              .order('published_at', { ascending: true })

            const isBookGroup =
              art.section === 'story' ||
              (Boolean(chData && chData.length > 1) &&
                Boolean(chData?.every((c) => c.title.startsWith(`${art.source} — `))))

            if (isBookGroup && chData && chData.length > 0) {
              setBookChapters(chData)
              const idx = chData.findIndex(c => c.id === art.id)
              const resumeKey = `englipro_book_resume_${encodeURIComponent(art.source)}`
              let prevReadIds: string[] = []
              try {
                const prevRaw = localStorage.getItem(resumeKey)
                const prevParsed = prevRaw
                  ? (JSON.parse(prevRaw) as Partial<{ readChapterIds: unknown }>)
                  : null
                if (Array.isArray(prevParsed?.readChapterIds)) {
                  prevReadIds = prevParsed.readChapterIds.filter(
                    (rid): rid is string => typeof rid === 'string',
                  )
                }
              } catch {
                // ignore malformed storage
              }
              const nextReadSet = new Set(prevReadIds)
              nextReadSet.add(art.id)
              localStorage.setItem(
                resumeKey,
                JSON.stringify({
                  chapterId: art.id,
                  chapterIndex: idx >= 0 ? idx + 1 : 1,
                  totalChapters: chData.length,
                  chapterTitle: art.subtitle || art.title,
                  readChapterIds: Array.from(nextReadSet),
                })
              )
            } else {
              setBookChapters([])
            }
          } else {
            setBookChapters([])
          }
        }
      } catch (err) {
        console.error('Error loading newspaper article:', err)
      } finally {
        setLoading(false)
      }
    }

    fetchArticle()
  }, [id])

  // Load user's saved words for lime highlight + word recycling
  useEffect(() => {
    if (!user) {
      setSavedWords(new Set())
      return
    }
    async function loadSavedWords() {
      try {
        const { data } = await supabase
          .from('user_words')
          .select('word:dictionary(word, word_root)')
          .eq('user_id', user!.id)
          .eq('is_saved', true)

        if (data) {
          const set = new Set<string>()
          data.forEach((row: any) => {
            const d = Array.isArray(row.word) ? row.word[0] : row.word
            if (d?.word) set.add(d.word.toLowerCase())
            if (d?.word_root) set.add(d.word_root.toLowerCase())
          })
          setSavedWords(set)
        }
      } catch (err) {
        console.error('Error loading saved words set:', err)
      }
    }
    loadSavedWords()
  }, [user])

  const paragraphs = useMemo(() => {
    if (!article?.body_md) return []
    const list = cleanArticleText(article.body_md)
      .split(/\n\s*\n/)
      .filter(p => p.trim().length > 0)

    // Strip redundant leading chapter number (Arabic or Roman) or duplicate title/subtitle heading
    const chSubtitleNorm = (article.subtitle || '').trim().toLowerCase()
    const chTitleNorm = (article.subtitle || article.title || '')
      .replace(/^\d+[:.\s-]*/, '')
      .trim()
      .toLowerCase()
    const mainTitleNorm = (article.title || '').trim().toLowerCase()
    while (list.length > 1) {
      const firstClean = list[0].replace(/^##\s+/, '').trim()
      const firstLower = firstClean.toLowerCase()
      const isOnlyNum = /^(?:chapter\s+)?(?:\d{1,3}|[ivxlcdm]+)\.?$/i.test(firstClean)
      const isDupTitle =
        (chSubtitleNorm.length > 0 && firstLower === chSubtitleNorm) ||
        (chTitleNorm.length > 3 &&
          (firstLower === chTitleNorm ||
            Boolean(article.subtitle && article.subtitle.toLowerCase().includes(firstLower)))) ||
        (mainTitleNorm.length > 8 && firstLower === mainTitleNorm)
      if (isOnlyNum || isDupTitle) {
        list.shift()
      } else {
        break
      }
    }
    return list
  }, [article?.body_md, article?.subtitle, article?.title])

  const hasInsightBoxes = useMemo(
    () => paragraphs.some((p) => Boolean(parseBookCallout(p))),
    [paragraphs],
  )

  const banglaParagraphs = useMemo(
    () =>
      article?.bangla_body
        ? article.bangla_body.split(/\n\s*\n/).filter(p => p.trim().length > 0)
        : [],
    [article?.bangla_body]
  )

  // Word Recycling: find which of the user's saved words appear in this article
  const recycledWords = useMemo(() => {
    if (savedWords.size === 0 || paragraphs.length === 0) return []
    const tokens = paragraphs.join(' ').toLowerCase().match(/\b[a-z]{3,}\b/g) || []
    const matched = new Set<string>()
    for (const t of tokens) {
      if (savedWords.has(t)) matched.add(t)
      if (matched.size >= 6) break
    }
    return Array.from(matched)
  }, [savedWords, paragraphs])

  const currentChapterIdx = useMemo(
    () => (article ? bookChapters.findIndex(c => c.id === article.id) : -1),
    [bookChapters, article]
  )
  const prevChapter = currentChapterIdx > 0 ? bookChapters[currentChapterIdx - 1] : null
  const nextChapter =
    currentChapterIdx >= 0 && currentChapterIdx + 1 < bookChapters.length
      ? bookChapters[currentChapterIdx + 1]
      : null

  const quickQuestions = useMemo(
    () => (article ? buildQuickQuestions(article.title, paragraphs) : []),
    [article, paragraphs]
  )

  const isBookStory = Boolean(
    article && (article.section === 'story' || bookChapters.length > 1),
  )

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
        setShowChapterSheet(false)
        setShowAaMenu(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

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

  const handleWordTap = (word: string, contextSentence?: string, matchedPhrase?: PhraseEntry | null) => {
    setSelectedWord(word)
    setSelectedSentence(contextSentence || null)
    setSelectedPhrase(matchedPhrase || null)
    setHighlightedMarginaliaWord(null)
    setIsPopupOpen(true)

    const nextTaps = tapCount + 1
    setTapCount(nextTaps)
    if (article?.id) {
      localStorage.setItem(`englipro_taps_${article.id}`, String(nextTaps))
      const entryText = matchedPhrase?.phrase || word
      const normKey = entryText.trim().toLowerCase()
      const updated = upsertArticleNote(article.id, {
        key: normKey,
        text: entryText.trim(),
        kind: matchedPhrase ? 'phrase' : 'word',
        banglaMeaning: matchedPhrase?.bangla || undefined,
        sentence: contextSentence || undefined,
        isSaved: savedWords.has(word.toLowerCase()),
      })
      setArticleNotes(updated)
      if (isBookStory) triggerBadgePulse()
    }
  }

  const toggleArticleAudio = () => {
    if (!('speechSynthesis' in window)) return
    if (isSpeaking) {
      ttsCancelledRef.current = true
      window.speechSynthesis.cancel()
      setIsSpeaking(false)
      return
    }
    const cleanTtsText = (raw: string) =>
      raw
        .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
        .replace(/^##\s+/gm, '')
        .replace(/\[\/?BOX[^\]]*\]/gi, '')
        .replace(/[*=]{1,2}/g, '')
        .replace(/^\s*(?:-\s+|\d{1,2}[.)]\s+)/gm, '')
        .replace(/\s+/g, ' ')
        .trim()

    const headerTitle = bookChapters.length > 1 || article?.section === 'story' ? article?.subtitle || article?.title : article?.title
    const queue = [headerTitle, ...paragraphs]
      .map(s => (s ? cleanTtsText(s) : ''))
      .filter(Boolean)

    if (queue.length === 0) return

    ttsCancelledRef.current = false
    window.speechSynthesis.cancel()
    setIsSpeaking(true)

    const speakAt = (idx: number) => {
      if (ttsCancelledRef.current || idx >= queue.length) {
        setIsSpeaking(false)
        return
      }
      const utterance = new SpeechSynthesisUtterance(queue[idx])
      utterance.lang = 'en-US'
      utterance.rate = 0.92
      utterance.onend = () => {
        if (!ttsCancelledRef.current) speakAt(idx + 1)
      }
      utterance.onerror = () => {
        ttsCancelledRef.current = true
        setIsSpeaking(false)
      }
      window.speechSynthesis.speak(utterance)
    }

    speakAt(0)
  }

  const handleShare = () => {
    if (navigator.share && article) {
      navigator
        .share({
          title: article.title,
          text: 'EngliPro-তে আজকের আর্টিকেলটি পড়ুন এবং নতুন ইংরেজি শব্দ শিখুন!',
          url: window.location.href,
        })
        .catch(() => {})
    } else {
      navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  const sizeMap: Record<FontSize, string> = {
    sm: 'text-[16px] leading-[28px]',
    md: 'text-[18px] sm:text-[19px] leading-[30px] sm:leading-[32px]',
    lg: 'text-[20px] sm:text-[21px] leading-[34px] sm:leading-[36px]',
  }
  const lhOverrideMap: Record<LineHeightMode, string> = {
    compact: '!leading-[1.55]',
    normal: '',
    relaxed: '!leading-[1.9]',
  }
  const bodyColorClass =
    readerTheme === 'night'
      ? 'text-[#E6ECE8]'
      : readerTheme === 'sepia'
        ? 'text-[#3B2F22]'
        : 'text-ink'

  const textSizeClass = `${sizeMap[fontSize]} ${lhOverrideMap[lineHeightMode]} ${bodyColorClass}`.trim()

  const outerBgClass =
    readerTheme === 'night'
      ? 'bg-[#141A17] text-[#E5E7EB] [&_.bg-brand\\/15]:!bg-[#34D399]/25 [&_.bg-brand\\/15]:text-white [&_.underline]:decoration-leaf'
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

  const subCardThemeClass =
    readerTheme === 'night'
      ? 'bg-[#1E2623] border-[#E5E7EB]/10 text-[#E5E7EB]'
      : readerTheme === 'sepia'
        ? 'bg-[#E5D7BC] border-[#2B241D]/10 text-[#2B241D]'
        : readerTheme === 'white'
          ? 'bg-[#F9FAFB] border-[#111827]/10 text-[#111827]'
          : 'bg-surface border-ink/10 text-[#1F2421]'

  const controlBtnThemeClass =
    readerTheme === 'night'
      ? 'bg-[#1E2623] border-[#E5E7EB]/15 text-[#E5E7EB] hover:border-[#34D399]'
      : readerTheme === 'sepia'
        ? 'bg-[#E5D7BC] border-[#2B241D]/15 text-[#2B241D] hover:border-brand'
        : readerTheme === 'white'
          ? 'bg-[#F9FAFB] border-[#111827]/12 text-[#111827] hover:border-brand/40'
          : 'bg-surface border-ink/10 text-[#1F2421] hover:border-brand/40'

  const accentTextClass =
    readerTheme === 'night'
      ? 'text-[#34D399]'
      : readerTheme === 'sepia'
        ? 'text-brand'
        : 'text-brand'

  const banglaLabelClass =
    readerTheme === 'night'
      ? 'text-leaf'
      : readerTheme === 'sepia'
        ? 'text-[#5C4324]'
        : 'text-brand'

  const banglaTextClass =
    readerTheme === 'night'
      ? 'text-[#E6ECE8]/90'
      : readerTheme === 'sepia'
        ? 'text-[#3B2F22]'
        : 'text-ink-2'

  const captionTextClass = 'text-xs opacity-65'
  const calloutTheme: 'light' | 'sepia' | 'dark' =
    readerTheme === 'night' ? 'dark' : readerTheme === 'sepia' ? 'sepia' : 'light'

  const renderBanglaCard = (banglaText?: string) => {
    if (!banglaText) return null
    return (
      <div className={`p-4 rounded-card border ${subCardThemeClass}`}>
        <span className={`text-[10px] font-semibold uppercase tracking-wider block mb-1 ${banglaLabelClass}`}>
          বাংলা অনুবাদ
        </span>
        <p className={`font-sans text-[15px] leading-[1.7] ${banglaTextClass}`}>{banglaText}</p>
      </div>
    )
  }

  const renderReaderBlock = (para: string, idx: number, includeBangla: boolean) => {
    const imgMatch = para.match(/^!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)$/)
    if (imgMatch) {
      const [, caption, url] = imgMatch
      return (
        <figure key={idx} className="my-5">
          <button
            type="button"
            onClick={() => {
              setZoomedImage({ url, caption })
              setIsZoomed2x(false)
            }}
            className="block w-full overflow-hidden rounded-card border border-current/10 cursor-zoom-in press"
          >
            <img
              src={url}
              alt={caption || 'Book diagram'}
              loading="lazy"
              className="w-full h-auto object-contain"
            />
          </button>
          {caption && (
            <figcaption className={`text-xs opacity-65 mt-2 text-center leading-relaxed font-sans px-2`}>
              <TappableText
                text={caption}
                onWordTap={handleWordTap}
                selectedWord={selectedWord}
                savedWords={savedWords}
              />
            </figcaption>
          )}
        </figure>
      )
    }

    if (para.startsWith('## ')) {
      return (
        <h2
          key={idx}
          className={`font-serif text-xl sm:text-2xl font-bold tracking-tight pt-6 mt-2 border-t border-current/10 ${accentTextClass}`}
        >
          <TappableText
            text={para.slice(3)}
            onWordTap={handleWordTap}
            selectedWord={selectedWord}
            savedWords={savedWords}
          />
        </h2>
      )
    }

    if (para.startsWith('> ')) {
      const quoteText = para.slice(2).trim()
      const hasBangla = /[\u0980-\u09FF]/.test(quoteText)
      return (
        <blockquote
          key={idx}
          className={`border-l-[3px] pl-4 opacity-85 ${
            readerTheme === 'night' ? 'border-[#34D399]' : 'border-brand'
          } ${hasBangla ? '' : 'italic'}`}
        >
          <p className={`${textSizeClass} font-serif`}>
            <TappableText
              text={quoteText}
              onWordTap={handleWordTap}
              selectedWord={selectedWord}
              savedWords={savedWords}
            />
          </p>
        </blockquote>
      )
    }

    const bulletMatch = para.match(/^-\s+([\s\S]+)$/)
    const numberedMatch = !bulletMatch ? para.match(/^(\d{1,2})[.)]\s+([\s\S]+)$/) : null
    if (bulletMatch || numberedMatch) {
      const itemText = bulletMatch ? bulletMatch[1] : numberedMatch![2]
      const numLabel = numberedMatch ? numberedMatch[1] : null
      return (
        <div key={idx} className="space-y-3">
          <div className="flex items-start gap-2.5 pl-1">
            {numLabel ? (
              <span
                className={`mt-1.5 w-5 h-5 rounded-full text-[11px] font-semibold tabular-nums flex items-center justify-center shrink-0 ${
                  readerTheme === 'night'
                    ? 'bg-leaf text-brand-900'
                    : 'bg-brand-50 text-brand'
                }`}
              >
                {numLabel}
              </span>
            ) : (
              <span
                className={`mt-[12px] w-1.5 h-1.5 rounded-full shrink-0 ${
                  readerTheme === 'night' ? 'bg-leaf' : 'bg-brand'
                }`}
              />
            )}
            <p className={`${textSizeClass} font-serif flex-1`}>
              <TappableText
                text={itemText}
                onWordTap={handleWordTap}
                selectedWord={selectedWord}
                savedWords={savedWords}
              />
            </p>
          </div>
          {includeBangla && renderBanglaCard(banglaParagraphs[idx])}
        </div>
      )
    }

    const callout = parseBookCallout(para)
    if (callout) {
      if (isBookStory && !showInsightBoxes) return null
      return (
        <BookCalloutBox
          key={idx}
          callout={callout}
          textSizeClass={textSizeClass}
          onWordTap={handleWordTap}
          selectedWord={highlightedMarginaliaWord ?? selectedWord}
          savedWords={savedWords}
          banglaText={includeBangla ? banglaParagraphs[idx] : undefined}
          theme={calloutTheme}
        />
      )
    }

    return (
      <div key={idx} className="space-y-3">
        <p className={`${textSizeClass} font-serif`}>
          <TappableText
            text={para}
            onWordTap={handleWordTap}
            isFirstParagraph={idx === 0}
            enableDropCap={enableDropCap}
            selectedWord={selectedWord}
            savedWords={savedWords}
          />
        </p>
        {includeBangla && renderBanglaCard(banglaParagraphs[idx])}
      </div>
    )
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-paper">
        <div className="max-w-[65ch] mx-auto px-5 py-8 space-y-5">
          <div className="flex items-center justify-between pb-3 border-b border-ink/10">
            <Skeleton className="w-10 h-10 rounded-full" />
            <Skeleton className="w-28 h-10 rounded-full" />
          </div>
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-10 w-5/6" />
          <Skeleton className="h-4 w-44" />
          <Skeleton className="aspect-[16/9] w-full rounded-card" />
          <div className="space-y-3 pt-2">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        </div>
      </div>
    )
  }

  if (!article) {
    return (
      <div className="min-h-screen bg-paper px-5 py-16 flex items-center justify-center">
        <div className="w-full max-w-md">
          <EmptyState
            icon={<BookOpen size={24} />}
            title="আর্টিকেলটি পাওয়া যায়নি"
            description="হয়তো এই লেখাটি এখনও প্রকাশিত হয়নি অথবা লিঙ্কটি সঠিক নয়।"
            action={
              <Link
                to="/"
                className="inline-flex items-center justify-center px-6 py-2.5 rounded-full bg-brand text-white text-sm font-semibold press"
              >
                হোম পেজে ফিরুন
              </Link>
            }
          />
        </div>
      </div>
    )
  }

  const savedInArticleCount = Math.max(recycledWords.length, sessionSavedCount)
  const enableDropCap = isBookStory || bookChapters.length <= 1 || currentChapterIdx === 0
  const formattedDate = new Date(article.published_at).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

  return (
    <div className={`min-h-screen transition-colors ${outerBgClass}`}>
      {/* ── Minimal Sticky Top Bar + 2px Emerald Scroll Progress Bar ───── */}
      <header className={`sticky top-0 z-30 backdrop-blur-md border-b transition-colors ${stickyHeaderThemeClass}`}>
        <div className="max-w-[65ch] mx-auto px-5 h-14 flex items-center justify-between relative">
          {article.source && (article.section === 'story' || bookChapters.length > 1) ? (
            <Link
              to={`/book/story/${encodeURIComponent(article.source)}`}
              className={`h-10 px-3 rounded-full border inline-flex items-center justify-center gap-1 text-xs font-semibold press transition-colors ${controlBtnThemeClass}`}
              aria-label="সূচিপত্রে ফিরুন"
            >
              <ChevronLeft size={16} />
              <span>সূচিপত্র</span>
            </Link>
          ) : (
            <Link
              to="/"
              className={`w-10 h-10 rounded-full border flex items-center justify-center press transition-colors ${controlBtnThemeClass}`}
              aria-label="Back"
            >
              <ChevronLeft size={20} />
            </Link>
          )}

          <div className="flex items-center gap-2">
            {isAdmin && article?.body_md && (
              <button
                type="button"
                disabled={prewarmRunning}
                onClick={async () => {
                  if (!article?.body_md || prewarmRunning) return
                  setPrewarmRunning(true)
                  setPrewarmStatus('শব্দ যাচাই হচ্ছে...')
                  try {
                    const fullText = `${article.title}\n${article.body_md}`
                    const res = await prewarmArticleVocabulary(
                      fullText,
                      (done, total, added) => {
                        if (total > 0) {
                          setPrewarmStatus(`${done}/${total} (${added} সেভ)`)
                        }
                      },
                    )
                    setPrewarmStatus('কনটেক্সট গ্লসারি তৈরি হচ্ছে...')
                    const glossRes = await prewarmContentGlossary(
                      `article:${article.id}`,
                      fullText,
                      (doneSent, totalSent, savedRows) => {
                        if (totalSent > 0) {
                          setPrewarmStatus(`গ্লসারি ${doneSent}/${totalSent} (${savedRows})`)
                        }
                      },
                    )
                    if (glossRes.error && glossRes.savedRows === 0) {
                      setPrewarmStatus(`শব্দ ${res.addedCount}, গ্লসারি ত্রুটি: ${glossRes.error}`)
                    } else if (res.totalMissing === 0 && glossRes.savedRows === 0) {
                      setPrewarmStatus('সব শব্দ ও গ্লসারি সেভ ✓')
                    } else {
                      setPrewarmStatus(`নতুন ${res.addedCount} শব্দ + ${glossRes.savedRows} গ্লসারি ✓`)
                    }
                    setTimeout(() => setPrewarmStatus(null), 5000)
                  } catch {
                    setPrewarmStatus('প্রি-সেভ ব্যর্থ')
                    setTimeout(() => setPrewarmStatus(null), 3000)
                  } finally {
                    setPrewarmRunning(false)
                  }
                }}
                className={`px-3 h-10 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 press transition-colors disabled:opacity-70 ${controlBtnThemeClass}`}
                title="এই লেখার সব অজানা শব্দ ডিকশনারিতে প্রি-সেভ করুন (Admin)"
              >
                {prewarmRunning ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Sparkles size={14} className={accentTextClass} />
                )}
                <span className="hidden sm:inline">
                  {prewarmStatus || 'শব্দ প্রি-সেভ'}
                </span>
              </button>
            )}

            {isBookStory && (
              <>
                {hasInsightBoxes && (
                  <button
                    type="button"
                    onClick={() => setShowInsightBoxes((v) => !v)}
                    className={`px-2.5 sm:px-3 h-10 rounded-full border text-xs font-semibold inline-flex items-center gap-1 press transition-colors ${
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
                )}

                <div
                  className="hidden sm:inline-flex items-center gap-1 px-1.5 h-10 rounded-full border border-current/15"
                  role="group"
                  aria-label="থিম নির্বাচন"
                >
                  {BOOK_THEME_OPTIONS.map((th) => (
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
              </>
            )}

            <button
              type="button"
              onClick={() => setShowNotesModal(true)}
              className={`relative w-10 h-10 rounded-full border flex items-center justify-center press transition-colors ${controlBtnThemeClass}`}
              title="এই লেখার শব্দ ড্যাশবোর্ড"
              aria-label="Article Word Dashboard"
            >
              <BookMarked size={17} />
              {articleNotes.length > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-leaf text-brand-900 border border-brand text-[10px] font-bold tabular-nums flex items-center justify-center">
                  {articleNotes.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowAaMenu(v => !v)}
              className={`px-3.5 h-10 rounded-full border text-xs font-semibold press transition-colors ${controlBtnThemeClass}`}
              aria-label="Reading preferences"
            >
              Aa
            </button>

            <button
              type="button"
              onClick={handleShare}
              className={`w-10 h-10 rounded-full border flex items-center justify-center press transition-colors ${controlBtnThemeClass}`}
              title="শেয়ার করুন"
              aria-label="শেয়ার করুন"
            >
              {copied ? <Check size={16} className={accentTextClass} /> : <Share2 size={16} />}
            </button>
          </div>

          {/* Aa Popover Menu */}
          {showAaMenu && (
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
                  {(['sm', 'md', 'lg'] as FontSize[]).map((sz, i) => (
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
                <div className={isBookStory ? 'grid grid-cols-2 gap-1.5 bg-surface-2/60 p-1 rounded-xl' : 'grid grid-cols-3 gap-1.5 bg-surface-2/60 p-1 rounded-xl'}>
                  {(isBookStory
                    ? BOOK_THEME_OPTIONS
                    : [
                        { id: 'paper' as ReaderTheme, label: 'Paper', swatchClass: 'bg-[#F6F2E9] border-[#1F2421]/30' },
                        { id: 'sepia' as ReaderTheme, label: 'Sepia', swatchClass: 'bg-[#EFE5D1] border-[#2B241D]/30' },
                        { id: 'night' as ReaderTheme, label: 'Night', swatchClass: 'bg-[#141A17] border-white/40' },
                      ]
                  ).map(th => (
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
                      {isBookStory && <span className={`w-3 h-3 rounded-full border ${th.swatchClass}`} />}
                      <span>{th.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold opacity-65 uppercase tracking-wider mb-1.5">
                  লাইনের ফাঁকা (Line Height)
                </p>
                <div className="grid grid-cols-3 gap-1.5 bg-surface-2/60 p-1 rounded-xl">
                  {[
                    { id: 'compact' as LineHeightMode, label: 'কম' },
                    { id: 'normal' as LineHeightMode, label: 'মাঝারি' },
                    { id: 'relaxed' as LineHeightMode, label: 'বেশি' },
                  ].map(lh => (
                    <button
                      type="button"
                      key={lh.id}
                      onClick={() => setLineHeightMode(lh.id)}
                      className={`py-1.5 rounded-lg text-xs font-semibold transition-all press ${
                        lineHeightMode === lh.id
                          ? 'bg-brand text-white shadow-e1'
                          : readerTheme === 'night'
                            ? 'text-[#E6ECE8]/80 hover:bg-white/10'
                            : 'text-ink-2 hover:bg-surface'
                      }`}
                    >
                      {lh.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-[11px] font-semibold opacity-65 uppercase tracking-wider mb-1.5">
                  পড়ার ধরন
                </p>
                <div className="space-y-1">
                  {[
                    { id: 'tap_only' as ReadingMode, label: 'শুধু ইংরেজি (Clean)', icon: EyeOff },
                    { id: 'paragraph' as ReadingMode, label: 'প্যারা + বাংলা অনুবাদ', icon: Layers },
                    { id: 'sentence' as ReadingMode, label: 'বাক্যে বাক্যে অনুবাদ', icon: BookOpen },
                  ].map(m => {
                    const Icon = m.icon
                    return (
                      <button
                        type="button"
                        key={m.id}
                        onClick={() => {
                          setReadingMode(m.id)
                          setShowAaMenu(false)
                        }}
                        className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold transition-all press ${
                          readingMode === m.id
                            ? readerTheme === 'night'
                              ? 'bg-[#34D399]/20 text-[#34D399]'
                              : 'bg-brand-50 text-brand'
                            : readerTheme === 'night'
                              ? 'text-[#E6ECE8]/80 hover:bg-white/5'
                              : 'text-ink-2 hover:bg-paper'
                        }`}
                      >
                        <Icon size={14} />
                        <span>{m.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 2px Emerald Scroll-Progress Bar */}
        <div className="h-[2px] w-full bg-transparent">
          <div
            className={`h-[2px] transition-[width] duration-75 ${
              readerTheme === 'night' ? 'bg-[#34D399]' : 'bg-brand'
            }`}
            style={{ width: `${scrollProgress}%` }}
          />
        </div>
      </header>

      {/* ── Editorial Reading Column / Book Leaf Page ────────────────────── */}
      <div
        className={
          isBookStory
            ? 'max-w-[780px] mx-auto px-0 sm:px-6 pt-2 sm:pt-7 pb-24 animate-fade-in'
            : 'max-w-[65ch] mx-auto px-5 pt-6 pb-24 animate-fade-in'
        }
      >
        <main
          className={
            isBookStory
              ? `relative px-5 sm:px-14 py-6 sm:py-11 sm:rounded-[22px] sm:border sm:shadow-[0_18px_48px_-18px_rgba(27,31,28,0.16)] ${
                  readerTheme === 'night'
                    ? 'sm:bg-[#19201D] sm:border-[#E5E7EB]/10'
                    : readerTheme === 'sepia'
                      ? 'sm:bg-[#F5ECD9] sm:border-[#2B241D]/12'
                      : readerTheme === 'white'
                        ? 'sm:bg-[#FFFFFF] sm:border-[#111827]/10'
                        : 'sm:bg-[#FBF8F1] sm:border-[#1F2421]/10'
                }`
              : ''
          }
        >
          {isBookStory && (
            <div
              aria-hidden="true"
              className="hidden sm:block pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-black/[0.04] via-black/[0.015] to-transparent rounded-l-[22px]"
            />
          )}
        {/* Editorial Article Header */}
        <header className={`space-y-3 mb-7 ${isBookStory ? 'text-center' : ''}`}>
          <div
            className={`flex flex-wrap items-center gap-2 ${
              isBookStory ? 'justify-between' : 'justify-start'
            }`}
          >
            <p className={`text-[11px] font-semibold uppercase tracking-[0.08em] ${accentTextClass}`}>
              {article.source || article.section || 'EDITORIAL'}
            </p>

            {bookChapters.length > 1 && (
              <button
                type="button"
                onClick={() => setShowChapterSheet(true)}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-semibold shadow-e1 press transition-colors ${controlBtnThemeClass}`}
              >
                <List size={13} className={accentTextClass} />
                <span>অধ্যায় তালিকা</span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] tabular-nums ${
                    readerTheme === 'night'
                      ? 'bg-leaf text-brand-900'
                      : 'bg-brand-50 text-brand'
                  }`}
                >
                  {currentChapterIdx >= 0 ? `${currentChapterIdx + 1}/${bookChapters.length}` : bookChapters.length}
                </span>
              </button>
            )}
          </div>

          {/* Headline */}
          <h1 className="font-serif font-bold text-[28px] sm:text-[38px] leading-[1.2] tracking-[-0.015em]">
            <TappableText
              text={
                bookChapters.length > 1 || article.section === 'story'
                  ? article.subtitle || article.title
                  : article.title
              }
              onWordTap={handleWordTap}
              selectedWord={selectedWord}
              savedWords={savedWords}
            />
          </h1>

          {/* Subtitle (never italic on Bangla) */}
          {bookChapters.length <= 1 && article.section !== 'story' && article.subtitle && (
            <p
              className={`font-serif text-base opacity-80 leading-snug ${
                /[\u0980-\u09FF]/.test(article.subtitle) ? '' : 'italic'
              }`}
            >
              {article.subtitle}
            </p>
          )}

          {/* Byline & Date (Newspaper mode, or real author only in Book mode) */}
          {isBookStory ? (
            article.author && !/englipro/i.test(article.author) ? (
              <p className="text-xs sm:text-sm opacity-70">{article.author}</p>
            ) : null
          ) : (
            <p className="text-xs sm:text-sm opacity-70">
              {article.author || article.source || 'EngliPro Editorial'} · {formattedDate}
            </p>
          )}

          {/* Minimal Editorial Ornament Divider (Book mode only) */}
          {isBookStory && (
            <div className="pt-3 flex items-center justify-center gap-3 opacity-45" aria-hidden="true">
              <span className="h-px w-16 bg-current" />
              <span className="w-1.5 h-1.5 rotate-45 bg-current" />
              <span className="h-px w-16 bg-current" />
            </div>
          )}

          {/* Cover Image */}
          {article.cover_image && article.section !== 'story' && bookChapters.length <= 1 && (
            <figure className="my-5">
              <div className="rounded-card overflow-hidden border border-current/10 aspect-[16/9]">
                <img
                  src={
                    article.cover_image.includes('ichef.bbci.co.uk')
                      ? article.cover_image.replace(/\/(240|320|400|480)\//, '/976/')
                      : article.cover_image
                  }
                  alt={article.title}
                  referrerPolicy="no-referrer"
                  onError={e => {
                    const fig = e.currentTarget.closest('figure')
                    if (fig) fig.style.display = 'none'
                  }}
                  className="w-full h-full object-cover object-top"
                  loading="lazy"
                />
              </div>
              {article.author && (
                <figcaption className={`${captionTextClass} mt-2`}>
                  {article.author}
                </figcaption>
              )}
            </figure>
          )}
        </header>

        {/* Clean Single-Column Editorial Body */}
        <article className="space-y-6">
          {readingMode === 'paragraph' && (
            <div className="space-y-5 font-serif">
              {paragraphs.map((para, idx) => renderReaderBlock(para, idx, true))}
            </div>
          )}

          {readingMode === 'sentence' && (
            <div className="space-y-4">
              {sentences.length > 0 ? (
                sentences.map((sent, idx) => (
                  <div key={sent.id || idx} className={`p-4 rounded-card border space-y-2.5 ${subCardThemeClass}`}>
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`text-[11px] font-semibold tabular-nums w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-1 ${
                          readerTheme === 'night'
                            ? 'bg-[#34D399] text-[#141917]'
                            : 'bg-brand text-white'
                        }`}
                      >
                        {sent.position || idx + 1}
                      </span>
                      <p className={`${textSizeClass} font-serif flex-1`}>
                        <TappableText
                          text={sent.english}
                          onWordTap={handleWordTap}
                          selectedWord={selectedWord}
                          savedWords={savedWords}
                        />
                      </p>
                    </div>
                    <p
                      className={`font-sans text-[15px] leading-[1.7] pl-7 border-t border-current/10 pt-2 ${banglaLabelClass}`}
                    >
                      {sent.bangla}
                    </p>
                  </div>
                ))
              ) : (
                <div className="space-y-5 font-serif">
                  {paragraphs.map((para, idx) => renderReaderBlock(para, idx, true))}
                </div>
              )}
            </div>
          )}

          {readingMode === 'tap_only' && (
            <div className="space-y-5 font-serif">
              {paragraphs.map((para, idx) => renderReaderBlock(para, idx, false))}
            </div>
          )}

          {/* Subtle Roman Numeral Page Footer (Book mode only) */}
          {isBookStory && (
            <div className="mt-10 pt-4 flex items-center justify-center">
              <span className="text-xs font-serif tracking-[0.22em] uppercase opacity-50">
                PAGE {toRomanNumeral(currentChapterIdx >= 0 ? currentChapterIdx + 1 : 1)}
              </span>
            </div>
          )}
        </article>

        {/* Next / Previous Chapter Navigation */}
        {bookChapters.length > 1 && (
          <div className="mt-8 flex items-center justify-between gap-3">
            {prevChapter ? (
              <Link
                to={`/article/${prevChapter.id}`}
                className={`px-4 py-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 shadow-e1 press transition-all ${controlBtnThemeClass}`}
              >
                <ChevronLeft size={15} />
                <span>আগের অধ্যায়</span>
              </Link>
            ) : (
              <div />
            )}

            {nextChapter && (
              <Link
                to={`/article/${nextChapter.id}`}
                className="px-5 py-3 rounded-full bg-leaf text-brand-900 text-xs font-semibold inline-flex items-center gap-1.5 shadow-e1 press transition-all"
              >
                <span>পরের অধ্যায় (Next Chapter)</span>
                <ChevronRight size={15} />
              </Link>
            )}
          </div>
        )}

        {/* Post-Reading Comprehension Quick Check */}
        {quickQuestions.length > 0 && (
          <section className={`mt-10 p-5 rounded-hero border shadow-e1 space-y-4 ${subCardThemeClass}`}>
            <div className="flex items-center justify-between">
              <h3 className="font-serif text-base font-semibold">
                পড়া যাচাই (Quick Check)
              </h3>
              <span className="text-[11px] font-semibold tabular-nums px-2.5 py-0.5 rounded-full bg-leaf-soft text-brand-900">
                {quickQuestions.length}টি প্রশ্ন
              </span>
            </div>

            <div className="space-y-4">
              {quickQuestions.map((q, qIdx) => {
                const picked = answers[qIdx]
                return (
                  <div key={qIdx} className="space-y-2">
                    <p className="text-xs font-semibold">
                      {qIdx + 1}. {q.question}
                    </p>
                    <div className="space-y-1.5">
                      {q.options.map((opt, oIdx) => {
                        const isPicked = picked === oIdx
                        const isCorrect = oIdx === q.correctIndex
                        const showResult = picked !== undefined
                        const defaultOptClass =
                          readerTheme === 'night'
                            ? 'bg-[#141917] border-[#E6ECE8]/15 hover:border-[#34D399] text-[#E6ECE8]'
                            : readerTheme === 'sepia'
                              ? 'bg-[#F3E9D2] border-[#3B2F22]/15 hover:border-brand text-[#3B2F22]'
                              : 'bg-paper border-ink/10 hover:border-brand text-ink'
                        const mutedOptClass = 'border-current/10 opacity-50'
                        return (
                          <button
                            type="button"
                            key={oIdx}
                            onClick={() => setAnswers(prev => ({ ...prev, [qIdx]: oIdx }))}
                            className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 press transition-all ${
                              !showResult
                                ? defaultOptClass
                                : isCorrect
                                  ? 'bg-leaf-soft border-brand text-brand-900'
                                  : isPicked
                                    ? 'bg-terra-soft border-terra text-terra shake'
                                    : mutedOptClass
                            }`}
                          >
                            <span className="line-clamp-2">{opt}</span>
                            {showResult && isCorrect && <CheckCircle2 size={15} className="shrink-0 text-brand" />}
                            {showResult && isPicked && !isCorrect && <XCircle size={15} className="shrink-0 text-terra" />}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        )}

        {/* Post-Reading Action Bar */}
        <div className="mt-8 p-6 rounded-hero bg-brand text-white text-center space-y-3 shadow-e2">
          <h3 className="font-serif text-xl font-semibold">
            আর্টিকেল পড়া শেষ?
          </h3>
          <p className="text-xs text-white/80 max-w-sm mx-auto leading-relaxed">
            ট্যাপ করা ও সেভ করা শব্দগুলো ফ্ল্যাশকার্ড বা কুইজে ঝালাই করে নিন!
          </p>
          <div className="flex items-center justify-center gap-2.5 pt-1">
            <Link
              to="/articles"
              className="px-4 py-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-semibold press transition-colors"
            >
              আরও লেখা
            </Link>
            <Link
              to="/words"
              className="px-5 py-2.5 rounded-full bg-leaf text-brand-900 text-xs font-semibold inline-flex items-center gap-1 press transition-colors shadow-e1"
            >
              <span>সংরক্ষিত শব্দ</span>
              <ChevronRight size={14} />
            </Link>
          </div>
        </div>
        </main>
      </div>

      {/* ── Small Bottom-Right Speaker FAB (auto-hides on scroll down) ──── */}
      <div
        className={`fixed right-4 z-40 transition-all duration-200 ${
          showSpeakerFab || isSpeaking
            ? 'translate-y-0 opacity-100'
            : 'translate-y-20 opacity-0 pointer-events-none'
        }`}
        style={{ bottom: 'max(1rem, env(safe-area-inset-bottom))' }}
      >
        <div className="bg-nav rounded-full p-1.5 shadow-e3 border border-white/10 flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleArticleAudio}
            className={`w-10 h-10 rounded-full flex items-center justify-center press transition-colors ${
              isSpeaking ? 'bg-leaf text-brand-900' : 'text-white hover:bg-white/10'
            }`}
            title={isSpeaking ? 'থামান' : 'সম্পূর্ণ লেখা শুনুন'}
          >
            {isSpeaking ? <Square size={15} /> : <Volume2 size={18} />}
          </button>
          {savedInArticleCount > 0 && (
            <Link
              to="/words"
              className="px-3.5 py-2 rounded-full bg-leaf text-brand-900 text-xs font-semibold whitespace-nowrap press tabular-nums"
            >
              {savedInArticleCount}টি শব্দ সেভ
            </Link>
          )}
        </div>
      </div>

      {/* ── Bottom-Sheet Word Popup ─────────────────────────────────────── */}
      <WordPopup
        word={selectedWord}
        contextSentence={selectedSentence}
        matchedPhrase={selectedPhrase}
        contentKey={article ? `article:${article.id}` : null}
        origin={
          article
            ? (() => {
                const sec = (article.section || 'newspaper').toLowerCase()
                const resolvedType: WordOriginType =
                  sec === 'story'
                    ? 'book'
                    : sec === 'journal'
                      ? 'journal'
                      : sec === 'passage'
                        ? 'passage'
                        : 'newspaper'
                return {
                  originType: resolvedType,
                  originId:
                    resolvedType === 'book' && article.source
                      ? `story:${article.source.trim()}`
                      : article.id,
                  originTitle:
                    resolvedType === 'book'
                      ? article.source || article.title
                      : article.title,
                  publication:
                    resolvedType === 'book'
                      ? article.author
                      : article.source || article.author,
                  contextSentence: selectedSentence,
                } satisfies WordOriginInput
              })()
            : null
        }
        sourceTitle={article?.source || article?.title || null}
        sourceType={
          article?.section === 'story'
            ? 'book'
            : article?.section || 'newspaper'
        }
        isOpen={isPopupOpen}
        onClose={() => {
          setIsPopupOpen(false)
          setSelectedWord(null)
          setSelectedSentence(null)
          setSelectedPhrase(null)
        }}
        onWordSaved={(w, meta) => {
          setSavedWords(prev => new Set([...prev, w.toLowerCase()]))
          setSessionSavedCount(c => c + 1)
          if (article?.id) {
            setArticleNotes(
              upsertArticleNote(
                article.id,
                {
                  key: w.toLowerCase(),
                  text: w,
                  kind: w.includes(' ') ? 'phrase' : 'word',
                  banglaMeaning: meta?.banglaMeaning,
                  synonyms: meta?.synonyms,
                  antonyms: meta?.antonyms,
                  sentence: selectedSentence || undefined,
                  isSaved: true,
                },
                meta?.tappedForm || selectedWord || undefined
              )
            )
            if (isBookStory) triggerBadgePulse()
          }
        }}
      />

      {/* ── Floating Right-Edge Bookmark Tab & Slide-Over Marginalia Drawer (Book mode only) ── */}
      {isBookStory && (
        <>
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
              {articleNotes.length}
            </span>
          </button>

          {showMarginaliaDrawer && (
            <div
              className="fixed inset-0 z-50 flex justify-end bg-black/30 backdrop-blur-[2px] animate-fade-in"
              onClick={() => setShowMarginaliaDrawer(false)}
            >
              <aside
                role="dialog"
                aria-modal="true"
                aria-label="Marginalia শব্দ তালিকা"
                onClick={e => e.stopPropagation()}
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
                      এই অধ্যায়ের শব্দ ({articleNotes.length})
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
                  {articleNotes.length === 0 ? (
                    <div className="py-12 text-center space-y-2 opacity-70">
                      <StickyNote size={22} className="mx-auto" />
                      <p className="text-xs">
                        বইয়ের যেকোনো শব্দে ট্যাপ বা সেভ করলে এখানে তালিকা তৈরি হবে।
                      </p>
                    </div>
                  ) : (
                    articleNotes.map(item => (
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
        </>
      )}

      {/* ── Per-Article Word & Phrase Dashboard Modal ───────────────────── */}
      <ArticleNotesModal
        isOpen={showNotesModal}
        onClose={() => setShowNotesModal(false)}
        articleTitle={article.subtitle || article.title}
        articleMeta={`${article.source || article.author || 'EngliPro'} · ${formattedDate}`}
        items={articleNotes}
        onRemoveItem={key => {
          if (article?.id) setArticleNotes(removeArticleNote(article.id, key))
        }}
        onClearAll={() => {
          if (article?.id) {
            clearArticleNotes(article.id)
            setArticleNotes([])
          }
        }}
      />

      {/* ── Full-screen Zoomable Image Lightbox ─────────────────────────── */}
      {zoomedImage && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center p-4 animate-fade-in"
          onClick={() => {
            setZoomedImage(null)
            setIsZoomed2x(false)
          }}
        >
          <button
            type="button"
            onClick={() => {
              setZoomedImage(null)
              setIsZoomed2x(false)
            }}
            className="absolute top-4 right-4 z-10 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center text-lg font-bold"
            aria-label="Close image"
          >
            ✕
          </button>
          <div
            className={isZoomed2x ? 'overflow-auto max-w-full max-h-[82vh] rounded-xl' : 'max-w-full max-h-[82vh]'}
            onClick={e => e.stopPropagation()}
          >
            <img
              src={zoomedImage.url}
              alt={zoomedImage.caption || 'Book figure'}
              className={
                isZoomed2x
                  ? 'w-[180%] max-w-none cursor-zoom-out rounded-xl shadow-2xl'
                  : 'max-w-full max-h-[82vh] object-contain rounded-xl shadow-2xl cursor-zoom-in'
              }
              onClick={() => setIsZoomed2x(z => !z)}
            />
          </div>
          <span className="mt-2.5 px-3 py-1 rounded-full bg-white/15 text-white/90 text-[11px] font-semibold">
            {isZoomed2x ? 'স্বাভাবিক করতে ট্যাপ করুন' : 'জুম করতে ছবিতে ট্যাপ করুন'}
          </span>
          {zoomedImage.caption && (
            <p className="mt-2 text-xs sm:text-sm text-white/90 text-center max-w-lg px-3">
              {zoomedImage.caption}
            </p>
          )}
        </div>
      )}

      {/* ── Chapter List Bottom Sheet ────────────────────────────────────── */}
      {showChapterSheet && bookChapters.length > 1 && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/30 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setShowChapterSheet(false)}
        >
          <div
            className="w-full max-w-md bg-surface text-ink rounded-t-[28px] sm:rounded-[28px] p-5 shadow-e3 border border-ink/10 max-h-[70vh] flex flex-col sheet-in"
            onClick={e => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-ink/15 mx-auto mb-3 sm:hidden" />
            <div className="flex items-center justify-between pb-3 border-b border-ink/10">
              <div>
                <p className="text-[11px] font-semibold text-ink-3 uppercase">{article.source || 'অধ্যায়'}</p>
                <h3 className="font-serif text-base font-semibold text-ink">
                  অধ্যায় তালিকা ({bookChapters.length}টি)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowChapterSheet(false)}
                className="w-10 h-10 rounded-full hover:bg-surface-2 flex items-center justify-center text-ink-3 press"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-ink/5 mt-2">
              {bookChapters.map(ch => {
                const isCurrent = ch.id === article.id
                const label = ch.subtitle || ch.title
                return (
                  <Link
                    key={ch.id}
                    to={`/article/${ch.id}`}
                    onClick={() => setShowChapterSheet(false)}
                    className={`block px-3.5 py-3 rounded-xl text-sm font-semibold transition-colors ${
                      isCurrent
                        ? 'bg-brand text-white'
                        : 'text-ink hover:bg-paper'
                    }`}
                  >
                    {label}
                  </Link>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
