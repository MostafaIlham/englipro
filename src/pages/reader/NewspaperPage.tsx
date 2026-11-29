import { useState, useEffect, useMemo } from 'react'
import { useParams, Link } from 'react-router-dom'
import {
  ChevronLeft,
  BookOpen,
  Layers,
  EyeOff,
  ChevronRight,
  Loader2,
  Share2,
  Check,
  Volume2,
  Square,
  Sparkles,
  RotateCcw,
  CheckCircle2,
  XCircle,
  List,
  X,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { cleanArticleText } from '../../lib/cleanArticleText'
import { countUncommonWords } from '../../lib/commonWords'
import type { PhraseEntry } from '../../lib/phraseTagger'
import type { Article, ArticleSentence } from '../../types'
import TappableText from '../../components/TappableText'
import WordPopup from '../../components/WordPopup'

type ReadingMode = 'paragraph' | 'sentence' | 'tap_only'
type FontSize = 'sm' | 'base' | 'lg'
type LineHeightMode = 'compact' | 'normal' | 'relaxed'
type ReaderTheme = 'light' | 'sepia' | 'dark'

interface QuickQuestion {
  question: string
  options: string[]
  correctIndex: number
}

function buildQuickQuestions(title: string, paragraphs: string[]): QuickQuestion[] {
  const cleanParas = paragraphs.filter(p => p.trim().length > 40)
  if (cleanParas.length === 0) return []

  const firstSentence = cleanParas[0].split(/(?<=[.!?])\s+/)[0]?.trim() || title
  const words = cleanParas.join(' ').match(/\b[a-zA-Z]{6,}\b/g) || []
  const uniqueLong = Array.from(new Set(words.map(w => w.toLowerCase())))
    .filter(w => !['about', 'there', 'which', 'their', 'would', 'should', 'could', 'other'].includes(w))

  const questions: QuickQuestion[] = [
    {
      question: 'এই আর্টিকেলটির মূল বিষয়বস্তু কোনটি?',
      options: [
        title.length > 65 ? title.slice(0, 62) + '...' : title,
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
  const { user } = useAuth()

  const [article, setArticle] = useState<Article | null>(null)
  const [sentences, setSentences] = useState<ArticleSentence[]>([])
  const [loading, setLoading] = useState(true)

  // Reader controls (persisted in localStorage)
  const [readingMode, setReadingMode] = useState<ReadingMode>('tap_only')
  const [fontSize, setFontSize] = useState<FontSize>(
    () => (localStorage.getItem('englipro_font_size') as FontSize) || 'base'
  )
  const [lineHeightMode, setLineHeightMode] = useState<LineHeightMode>(
    () => (localStorage.getItem('englipro_line_height') as LineHeightMode) || 'normal'
  )
  const [readerTheme, setReaderTheme] = useState<ReaderTheme>(
    () => (localStorage.getItem('englipro_reader_theme') as ReaderTheme) || 'light'
  )
  const [showAaMenu, setShowAaMenu] = useState(false)
  const [showChapterSheet, setShowChapterSheet] = useState(false)
  const [scrollProgress, setScrollProgress] = useState(0)
  const [showSpeakerFab, setShowSpeakerFab] = useState(true)

  // Audio playback for article
  const [isSpeaking, setIsSpeaking] = useState(false)

  // Word Popup state
  const [selectedWord, setSelectedWord] = useState<string | null>(null)
  const [selectedSentence, setSelectedSentence] = useState<string | null>(null)
  const [selectedPhrase, setSelectedPhrase] = useState<PhraseEntry | null>(null)
  const [isPopupOpen, setIsPopupOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [zoomedImage, setZoomedImage] = useState<{ url: string; caption: string } | null>(null)

  // Track saved words & session taps (for re-read tracker)
  const [savedWords, setSavedWords] = useState<Set<string>>(new Set())
  const [sessionSavedCount, setSessionSavedCount] = useState(0)
  const [tapCount, setTapCount] = useState(0)
  const [prevTapCount, setPrevTapCount] = useState<number | null>(null)

  // Book chapters state (for multi-chapter books in section === 'story')
  const [bookChapters, setBookChapters] = useState<{ id: string; title: string; subtitle: string | null }[]>([])

  // Quick comprehension check state
  const [answers, setAnswers] = useState<Record<number, number>>({})

  useEffect(() => {
    localStorage.setItem('englipro_font_size', fontSize)
  }, [fontSize])
  useEffect(() => {
    localStorage.setItem('englipro_line_height', lineHeightMode)
  }, [lineHeightMode])
  useEffect(() => {
    localStorage.setItem('englipro_reader_theme', readerTheme)
  }, [readerTheme])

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

  // Restore saved scroll position when reopening a chapter
  useEffect(() => {
    if (loading || !article?.id) return
    const bookKey = article.source || article.id
    try {
      const raw = localStorage.getItem(`englipro_resume_${bookKey}`)
      if (raw) {
        const parsed = JSON.parse(raw)
        if (parsed?.articleId === article.id && typeof parsed.scrollY === 'number' && parsed.scrollY > 120) {
          requestAnimationFrame(() => window.scrollTo({ top: parsed.scrollY, behavior: 'auto' }))
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [loading, article?.id, article?.source])

  useEffect(() => {
    return () => {
      if ('speechSynthesis' in window) window.speechSynthesis.cancel()
    }
  }, [])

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
            .order('published_at', { ascending: false })
            .order('created_at', { ascending: false })
            .limit(1)
        }

        const { data: art } = await query.maybeSingle()

        if (art) {
          setArticle(art as Article)

          // Re-read tracker from localStorage
          const key = `englipro_taps_${art.id}`
          const stored = localStorage.getItem(key)
          if (stored !== null) {
            const parsed = parseInt(stored, 10)
            if (!isNaN(parsed) && parsed > 0) setPrevTapCount(parsed)
          }

          const { data: sentData } = await supabase
            .from('article_sentences')
            .select('*')
            .eq('article_id', art.id)
            .order('position', { ascending: true })

          if (sentData) {
            setSentences(sentData as ArticleSentence[])
          }

          // Load sibling book chapters if this is a book/story with a book source
          if (art.section === 'story' && art.source) {
            const { data: chData } = await supabase
              .from('articles')
              .select('id, title, subtitle, published_at')
              .eq('section', 'story')
              .eq('source', art.source)
              .eq('is_published', true)
              .order('published_at', { ascending: true })

            if (chData && chData.length > 0) {
              setBookChapters(chData)
              const idx = chData.findIndex(c => c.id === art.id)
              localStorage.setItem(
                `englipro_book_resume_${encodeURIComponent(art.source)}`,
                JSON.stringify({
                  chapterId: art.id,
                  chapterIndex: idx >= 0 ? idx + 1 : 1,
                  totalChapters: chData.length,
                  chapterTitle: art.subtitle || art.title,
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

    // Strip redundant leading chapter number or duplicate title heading in book chapters
    const chTitleNorm = (article.subtitle || article.title || '')
      .replace(/^\d+[:.\s-]*/, '')
      .trim()
      .toLowerCase()
    while (list.length > 1) {
      const firstClean = list[0].replace(/^##\s+/, '').trim()
      const isOnlyNum = /^(?:chapter\s+)?\d{1,3}$/i.test(firstClean)
      const isDupTitle =
        chTitleNorm.length > 3 &&
        (firstClean.toLowerCase() === chTitleNorm ||
          Boolean(article.subtitle && article.subtitle.toLowerCase().includes(firstClean.toLowerCase())))
      if (isOnlyNum || isDupTitle) {
        list.shift()
      } else {
        break
      }
    }
    return list
  }, [article?.body_md, article?.subtitle, article?.title])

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

  // Uncommon words count ("~Nটি কঠিন শব্দ") & estimated read time (words / 200 wpm)
  const chapterNewWordCount = useMemo(() => {
    if (paragraphs.length === 0) return 0
    return countUncommonWords(paragraphs.join(' '), savedWords)
  }, [paragraphs, savedWords])

  const readMinutes = useMemo(() => {
    if (paragraphs.length === 0) return 1
    const totalWords = (paragraphs.join(' ').match(/\S+/g) || []).length
    return Math.max(1, Math.round(totalWords / 200))
  }, [paragraphs])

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

  const handleWordTap = (word: string, contextSentence?: string, matchedPhrase?: PhraseEntry | null) => {
    setSelectedWord(word)
    setSelectedSentence(contextSentence || null)
    setSelectedPhrase(matchedPhrase || null)
    setIsPopupOpen(true)

    const nextTaps = tapCount + 1
    setTapCount(nextTaps)
    if (article?.id) {
      localStorage.setItem(`englipro_taps_${article.id}`, String(nextTaps))
    }
  }

  const toggleArticleAudio = () => {
    if (!('speechSynthesis' in window)) return
    if (isSpeaking) {
      window.speechSynthesis.cancel()
      setIsSpeaking(false)
      return
    }
    const fullText = [article?.title, ...paragraphs].filter(Boolean).join('. ')
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(fullText)
    utterance.lang = 'en-US'
    utterance.rate = 0.92
    utterance.onend = () => setIsSpeaking(false)
    utterance.onerror = () => setIsSpeaking(false)
    setIsSpeaking(true)
    window.speechSynthesis.speak(utterance)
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
    sm: 'text-[17px]',
    base: 'text-[19px]',
    lg: 'text-[21px]',
  }
  const lhMap: Record<LineHeightMode, string> = {
    compact: 'leading-[1.55]',
    normal: 'leading-[1.7]',
    relaxed: 'leading-[1.88]',
  }
  const textSizeClass = `${sizeMap[fontSize]} ${lhMap[lineHeightMode]} ${
    readerTheme === 'dark' ? 'text-slate-100' : 'text-[#1A2B24]'
  }`

  const themeBgClass =
    readerTheme === 'dark'
      ? 'bg-[#141A17] text-slate-100'
      : readerTheme === 'sepia'
        ? 'bg-[#F4ECD8] text-[#2B2118]'
        : 'bg-[#FAF9F5] text-[#11231D]'

  if (loading) {
    return (
      <div className="max-w-xl mx-auto px-4 py-24 text-center">
        <Loader2 size={32} className="animate-spin text-[#08543F] mx-auto mb-3" />
        <p className="text-slate-600 text-sm">আর্টিকেল খোলা হচ্ছে...</p>
      </div>
    )
  }

  if (!article) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center">
        <div className="w-14 h-14 rounded-2xl bg-[#DCF69A] text-[#11231D] flex items-center justify-center mx-auto mb-4">
          <BookOpen size={26} />
        </div>
        <h2 className="font-display text-2xl font-extrabold text-[#11231D]">
          আর্টিকেলটি পাওয়া যায়নি
        </h2>
        <p className="text-sm text-slate-600 mt-2">
          হয়তো এই লেখাটি এখনও প্রকাশিত হয়নি অথবা লিঙ্কটি সঠিক নয়।
        </p>
        <Link to="/" className="btn-primary inline-flex mt-5 text-sm py-2.5 px-6 rounded-full">
          হোম পেজে ফিরুন
        </Link>
      </div>
    )
  }

  const savedInArticleCount = Math.max(recycledWords.length, sessionSavedCount)
  const enableDropCap = bookChapters.length <= 1 || currentChapterIdx === 0

  return (
    <div className={`min-h-screen transition-colors ${themeBgClass}`}>
    <div className="max-w-xl mx-auto px-4 pt-3 pb-28 animate-fade-in">
      {/* ── Top Reading Progress Bar ────────────────────────────────────── */}
      <div className="fixed top-0 left-0 right-0 h-1 bg-[#EAE6DC] z-50">
        <div
          className="h-full bg-[#08543F] transition-all duration-150"
          style={{ width: `${scrollProgress}%` }}
        />
      </div>

      {/* ── Minimal Floating Top Controls ───────────────────────────────── */}
      <div className="flex items-center justify-between py-2 mb-4 relative">
        <Link
          to="/"
          className="w-10 h-10 rounded-full bg-white border border-[#EAE6DC] shadow-sm flex items-center justify-center text-[#11231D] hover:border-[#08543F] transition-colors"
          aria-label="Back"
        >
          <ChevronLeft size={20} />
        </Link>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowAaMenu(v => !v)}
            className="px-3.5 py-2 rounded-full bg-white border border-[#EAE6DC] shadow-sm text-xs font-extrabold text-[#11231D] hover:border-[#08543F] transition-colors"
          >
            Aa
          </button>
          <button
            onClick={handleShare}
            className="w-10 h-10 rounded-full bg-white border border-[#EAE6DC] shadow-sm flex items-center justify-center text-slate-600 hover:text-[#08543F] transition-colors"
            title="শেয়ার করুন"
          >
            {copied ? <Check size={16} className="text-[#08543F]" /> : <Share2 size={16} />}
          </button>
        </div>

        {/* Aa Popover Menu */}
        {showAaMenu && (
          <div className="absolute right-0 top-14 z-40 w-68 bg-white rounded-2xl border border-[#EAE6DC] shadow-xl p-4 space-y-3 animate-fade-in text-[#11231D]">
            <div>
              <p className="text-[11px] font-bold text-slate-500 uppercase mb-1.5">ফন্ট সাইজ</p>
              <div className="grid grid-cols-3 gap-1.5 bg-[#FAF9F5] p-1 rounded-xl">
                {(['sm', 'base', 'lg'] as FontSize[]).map((sz, i) => (
                  <button
                    key={sz}
                    onClick={() => setFontSize(sz)}
                    className={`py-1.5 rounded-lg text-xs font-bold transition-all ${
                      fontSize === sz
                        ? 'bg-[#08543F] text-white'
                        : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    {i === 0 ? 'A-' : i === 1 ? 'A' : 'A+'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-bold text-slate-500 uppercase mb-1.5">লাইনের ফাঁকা (Line Height)</p>
              <div className="grid grid-cols-3 gap-1.5 bg-[#FAF9F5] p-1 rounded-xl">
                {[
                  { id: 'compact' as LineHeightMode, label: 'কম' },
                  { id: 'normal' as LineHeightMode, label: 'মাঝারি' },
                  { id: 'relaxed' as LineHeightMode, label: 'বেশি' },
                ].map(lh => (
                  <button
                    key={lh.id}
                    onClick={() => setLineHeightMode(lh.id)}
                    className={`py-1.5 rounded-lg text-xs font-bold transition-all ${
                      lineHeightMode === lh.id
                        ? 'bg-[#08543F] text-white'
                        : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    {lh.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-bold text-slate-500 uppercase mb-1.5">থিম (Theme)</p>
              <div className="grid grid-cols-3 gap-1.5 bg-[#FAF9F5] p-1 rounded-xl">
                {[
                  { id: 'light' as ReaderTheme, label: 'Light' },
                  { id: 'sepia' as ReaderTheme, label: 'Sepia' },
                  { id: 'dark' as ReaderTheme, label: 'Dark' },
                ].map(th => (
                  <button
                    key={th.id}
                    onClick={() => setReaderTheme(th.id)}
                    className={`py-1.5 rounded-lg text-xs font-bold transition-all ${
                      readerTheme === th.id
                        ? 'bg-[#08543F] text-white'
                        : 'text-slate-600 hover:bg-white'
                    }`}
                  >
                    {th.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase mb-1.5">পড়ার ধরন</p>
              <div className="space-y-1">
                {[
                  { id: 'tap_only' as ReadingMode, label: 'শুধু ইংরেজি (Clean)', icon: EyeOff },
                  { id: 'paragraph' as ReadingMode, label: 'প্যারা + বাংলা অনুবাদ', icon: Layers },
                  { id: 'sentence' as ReadingMode, label: 'বাক্যে বাক্যে অনুবাদ', icon: BookOpen },
                ].map(m => {
                  const Icon = m.icon
                  return (
                    <button
                      key={m.id}
                      onClick={() => {
                        setReadingMode(m.id)
                        setShowAaMenu(false)
                      }}
                      className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-all ${
                        readingMode === m.id
                          ? 'bg-[#E8F5EE] text-[#08543F]'
                          : 'text-slate-600 hover:bg-[#FAF9F5]'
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

      {/* ── Editorial Article Header ────────────────────────────────────── */}
      <header className="space-y-3 mb-6">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="px-3 py-1 rounded-full text-[11px] font-extrabold bg-[#DCF69A] text-[#11231D]">
            {bookChapters.length > 1 || article.section === 'story'
              ? 'Book'
              : article.section === 'journal'
                ? 'Non-fiction'
                : article.section || 'সম্পাদকীয়'}
          </span>

          {article.level && (
            <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#F5F4EE] border border-[#EAE6DC] text-[#11231D] uppercase">
              {article.level}
            </span>
          )}

          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#F5F4EE] text-slate-700">
            ~{readMinutes} মিনিট
          </span>

          {chapterNewWordCount > 0 && (
            <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-[#EEF8D6] text-[#11231D]">
              ~{chapterNewWordCount}টি কঠিন শব্দ
            </span>
          )}

          {prevTapCount !== null && (
            <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-[#FFF5D6] text-[#92580A] inline-flex items-center gap-1">
              <RotateCcw size={11} />
              আগের বার {prevTapCount}টা ট্যাপ · এবার {tapCount}টা
            </span>
          )}
        </div>

        {/* Chapter List Bottom-Sheet Trigger (replaces horizontal tabs) */}
        {bookChapters.length > 1 && (
          <div>
            <button
              type="button"
              onClick={() => setShowChapterSheet(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white border border-[#EAE6DC] hover:border-[#08543F] text-xs font-extrabold text-[#11231D] shadow-sm transition-all"
            >
              <List size={14} className="text-[#08543F]" />
              <span>অধ্যায় তালিকা</span>
              <span className="px-2 py-0.5 rounded-full bg-[#E8F5EE] text-[#08543F] text-[11px]">
                {currentChapterIdx >= 0 ? `${currentChapterIdx + 1}/${bookChapters.length}` : bookChapters.length}
              </span>
            </button>
          </div>
        )}

        {/* Book title small & muted, then chapter title once (no redundant subtitle) */}
        {bookChapters.length > 1 || article.section === 'story' ? (
          <div className="space-y-1">
            {article.source && (
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                {article.source}
              </p>
            )}
            <h1 className="font-serif text-[26px] sm:text-[32px] font-bold leading-[1.22] tracking-tight">
              {article.subtitle || article.title}
            </h1>
          </div>
        ) : (
          <>
            <h1 className="font-serif text-[26px] sm:text-[32px] font-bold leading-[1.22] tracking-tight">
              {article.title}
            </h1>
            {article.subtitle && (
              <p className="font-serif italic text-base opacity-80 leading-snug">
                {article.subtitle}
              </p>
            )}
          </>
        )}

        <p className="text-xs text-slate-500 font-medium">
          {article.author || 'EngliPro Desk'} ·{' '}
          {new Date(article.published_at).toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          })}
        </p>

        {/* Word Recycling Banner */}
        {recycledWords.length > 0 && (
          <div className="p-3 rounded-2xl bg-[#E8F5EE] border border-[#BEE3CE] flex items-start gap-2.5">
            <Sparkles size={16} className="text-[#08543F] shrink-0 mt-0.5" />
            <div className="text-xs text-[#08543F]">
              <span className="font-extrabold">এই শব্দগুলো আবার এসেছে:</span>{' '}
              <span className="font-semibold">
                {recycledWords.join(', ')}
              </span>
            </div>
          </div>
        )}

        {article.cover_image && article.section !== 'story' && bookChapters.length <= 1 && (
          <figure className="mt-3 rounded-3xl overflow-hidden border border-[#EAE6DC] bg-white shadow-sm aspect-[16/9]">
            <img
              src={
                article.cover_image.includes('ichef.bbci.co.uk')
                  ? article.cover_image.replace(/\/(240|320|400|480)\//, '/976/')
                  : article.cover_image.includes('i.guim.co.uk')
                    ? article.cover_image.replace(/([?&])width=\d+/, '$1width=900')
                    : article.cover_image
              }
              alt={article.title}
              className="w-full h-full object-cover object-top"
              loading="lazy"
            />
          </figure>
        )}
      </header>

      {/* ── Clean Single-Column Editorial Body ──────────────────────────── */}
      <article className="space-y-6">
        {readingMode === 'paragraph' && (
          <div className="space-y-6 max-w-[65ch] mx-auto reader-body">
            {paragraphs.map((para, idx) => {
              const imgMatch = para.match(/^!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)$/)
              if (imgMatch) {
                const [, caption, url] = imgMatch
                return (
                  <figure key={idx} className="my-4 space-y-2">
                    <button
                      type="button"
                      onClick={() => setZoomedImage({ url, caption })}
                      className="block w-full overflow-hidden rounded-2xl border border-[#EAE6DC] bg-white shadow-soft cursor-zoom-in"
                    >
                      <img
                        src={url}
                        alt={caption || 'Book diagram'}
                        loading="lazy"
                        className="w-full h-auto object-contain"
                      />
                    </button>
                    {caption && (
                      <figcaption className="text-xs text-slate-600 text-center leading-relaxed font-ui px-2">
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
                    className="font-display text-lg font-extrabold text-[#11231D] tracking-tight pt-3"
                  >
                    {para.slice(3)}
                  </h2>
                )
              }
              return (
                <div key={idx} className="space-y-3">
                  <p className={`${textSizeClass} font-serif text-[#1A2B24]`}>
                    <TappableText
                      text={para}
                      onWordTap={handleWordTap}
                      isFirstParagraph={idx === 0}
                      enableDropCap={enableDropCap}
                      selectedWord={selectedWord}
                      savedWords={savedWords}
                    />
                  </p>
                  {banglaParagraphs[idx] && (
                    <div className="p-4 rounded-2xl bg-white border border-[#EAE6DC]">
                      <span className="text-[10px] font-bold text-[#08543F] uppercase tracking-wider block mb-1">
                        বাংলা অনুবাদ
                      </span>
                      <p className="bn text-slate-700 leading-relaxed">{banglaParagraphs[idx]}</p>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {readingMode === 'sentence' && (
          <div className="space-y-4 max-w-[65ch] mx-auto">
            {sentences.length > 0 ? (
              sentences.map((sent, idx) => (
                <div key={sent.id || idx} className="p-4 rounded-2xl bg-white border border-[#EAE6DC] space-y-2">
                  <div className="flex items-start gap-2.5">
                    <span className="text-[11px] font-bold text-white bg-[#08543F] w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-1">
                      {sent.position || idx + 1}
                    </span>
                    <p className={`${textSizeClass} font-serif text-[#1A2B24] flex-1`}>
                      <TappableText
                        text={sent.english}
                        onWordTap={handleWordTap}
                        selectedWord={selectedWord}
                        savedWords={savedWords}
                      />
                    </p>
                  </div>
                  <p className="bn text-[15px] text-[#08543F] pl-7 font-semibold border-t border-[#F2EFE7] pt-2">
                    {sent.bangla}
                  </p>
                </div>
              ))
            ) : (
              <div className="space-y-4">
                {paragraphs.map((para, idx) => (
                  <div key={idx} className="space-y-2">
                    <p className={`${textSizeClass} font-serif text-[#1A2B24]`}>
                      <TappableText
                        text={para}
                        onWordTap={handleWordTap}
                        selectedWord={selectedWord}
                        savedWords={savedWords}
                      />
                    </p>
                    {banglaParagraphs[idx] && (
                      <p className="bn text-slate-700 bg-white p-3.5 rounded-2xl border border-[#EAE6DC]">
                        {banglaParagraphs[idx]}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {readingMode === 'tap_only' && (
          <div className="space-y-5 max-w-[65ch] mx-auto reader-body">
            {paragraphs.map((para, idx) => {
              const imgMatch = para.match(/^!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)$/)
              if (imgMatch) {
                const [, caption, url] = imgMatch
                return (
                  <figure key={idx} className="my-4 space-y-2">
                    <button
                      type="button"
                      onClick={() => setZoomedImage({ url, caption })}
                      className="block w-full overflow-hidden rounded-2xl border border-[#EAE6DC] bg-white shadow-soft cursor-zoom-in"
                    >
                      <img
                        src={url}
                        alt={caption || 'Book diagram'}
                        loading="lazy"
                        className="w-full h-auto object-contain"
                      />
                    </button>
                    {caption && (
                      <figcaption className="text-xs text-slate-600 text-center leading-relaxed font-ui px-2">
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
                    className="font-display text-lg font-extrabold text-[#11231D] tracking-tight pt-3"
                  >
                    {para.slice(3)}
                  </h2>
                )
              }
              return (
                <p key={idx} className={`${textSizeClass} font-serif text-[#1A2B24]`}>
                  <TappableText
                    text={para}
                    onWordTap={handleWordTap}
                    isFirstParagraph={idx === 0}
                    enableDropCap={enableDropCap}
                    selectedWord={selectedWord}
                    savedWords={savedWords}
                  />
                </p>
              )
            })}
          </div>
        )}
      </article>

      {/* ── Next / Previous Chapter Navigation ─────────────────────────── */}
      {bookChapters.length > 1 && (
        <div className="mt-8 flex items-center justify-between gap-3">
          {prevChapter ? (
            <Link
              to={`/article/${prevChapter.id}`}
              className="px-4 py-3 rounded-full bg-white border border-[#EAE6DC] hover:border-[#08543F] text-xs font-extrabold text-[#11231D] inline-flex items-center gap-1.5 shadow-sm transition-all"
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
              className="px-5 py-3 rounded-full bg-[#C6F36B] hover:bg-[#b8ea55] text-xs font-extrabold text-[#11231D] inline-flex items-center gap-1.5 shadow-sm transition-all"
            >
              <span>পরের অধ্যায় (Next Chapter)</span>
              <ChevronRight size={15} />
            </Link>
          )}
        </div>
      )}

      {/* ── Post-Reading Comprehension Quick Check (2-3 questions) ──────── */}
      {quickQuestions.length > 0 && (
        <section className="mt-10 p-5 rounded-[26px] bg-white border border-[#EAE6DC] shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-extrabold text-[#11231D]">
              পড়া যাচাই (Quick Check)
            </h3>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#DCF69A] text-[#11231D]">
              {quickQuestions.length}টি প্রশ্ন
            </span>
          </div>

          <div className="space-y-4">
            {quickQuestions.map((q, qIdx) => {
              const picked = answers[qIdx]
              return (
                <div key={qIdx} className="space-y-2">
                  <p className="text-xs font-bold text-[#11231D]">{qIdx + 1}. {q.question}</p>
                  <div className="space-y-1.5">
                    {q.options.map((opt, oIdx) => {
                      const isPicked = picked === oIdx
                      const isCorrect = oIdx === q.correctIndex
                      const showResult = picked !== undefined
                      return (
                        <button
                          key={oIdx}
                          onClick={() => setAnswers(prev => ({ ...prev, [qIdx]: oIdx }))}
                          className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition-all ${
                            !showResult
                              ? 'bg-[#FAF9F5] border-[#EAE6DC] hover:border-[#08543F] text-[#11231D]'
                              : isCorrect
                                ? 'bg-[#E8F5EE] border-[#08543F] text-[#08543F]'
                                : isPicked
                                  ? 'bg-red-50 border-red-300 text-red-700'
                                  : 'bg-[#FAF9F5] border-[#EAE6DC] text-slate-400'
                          }`}
                        >
                          <span className="line-clamp-2">{opt}</span>
                          {showResult && isCorrect && <CheckCircle2 size={15} className="shrink-0 text-[#08543F]" />}
                          {showResult && isPicked && !isCorrect && <XCircle size={15} className="shrink-0 text-red-500" />}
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

      {/* ── Post-Reading Action Bar ─────────────────────────────────────── */}
      <div className="mt-6 p-5 rounded-[26px] bg-[#08543F] text-white text-center space-y-3 shadow-sm">
        <h3 className="font-display text-lg font-extrabold">
          আর্টিকেল পড়া শেষ?
        </h3>
        <p className="text-xs text-white/80 max-w-sm mx-auto">
          ট্যাপ করা ও সেভ করা শব্দগুলো ফ্ল্যাশকার্ড বা কুইজে ঝালাই করে নিন!
        </p>
        <div className="flex items-center justify-center gap-2.5 pt-1">
          <Link
            to="/articles"
            className="px-4 py-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white text-xs font-bold transition-colors"
          >
            আরও লেখা
          </Link>
          <Link
            to="/words"
            className="px-5 py-2.5 rounded-full bg-[#C6F36B] hover:bg-[#b8ea55] text-[#11231D] text-xs font-extrabold inline-flex items-center gap-1 transition-colors"
          >
            <span>সংরক্ষিত শব্দ</span>
            <ChevronRight size={14} />
          </Link>
        </div>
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
        <div className="bg-[#11231D] rounded-full p-1.5 shadow-[0_10px_28px_rgba(17,35,29,0.28)] border border-white/10 flex items-center gap-1.5">
          <button
            onClick={toggleArticleAudio}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
              isSpeaking ? 'bg-[#C6F36B] text-[#11231D]' : 'text-white hover:bg-white/10'
            }`}
            title={isSpeaking ? 'থামান' : 'সম্পূর্ণ লেখা শুনুন'}
          >
            {isSpeaking ? <Square size={15} /> : <Volume2 size={18} />}
          </button>
          {savedInArticleCount > 0 && (
            <Link
              to="/words"
              className="px-3.5 py-2 rounded-full bg-[#C6F36B] text-[#11231D] text-xs font-extrabold whitespace-nowrap"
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
        isOpen={isPopupOpen}
        onClose={() => {
          setIsPopupOpen(false)
          setSelectedWord(null)
          setSelectedSentence(null)
          setSelectedPhrase(null)
        }}
        onWordSaved={(w) => {
          setSavedWords(prev => new Set([...prev, w.toLowerCase()]))
          setSessionSavedCount(c => c + 1)
        }}
      />

      {/* ── Full-screen Zoomable Image Lightbox ─────────────────────────── */}
      {zoomedImage && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex flex-col items-center justify-center p-4 animate-fade-in"
          onClick={() => setZoomedImage(null)}
        >
          <button
            type="button"
            onClick={() => setZoomedImage(null)}
            className="absolute top-4 right-4 w-11 h-11 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center text-lg font-bold"
            aria-label="Close image"
          >
            ✕
          </button>
          <img
            src={zoomedImage.url}
            alt={zoomedImage.caption || 'Book figure'}
            className="max-w-full max-h-[82vh] object-contain rounded-xl shadow-2xl"
            onClick={e => e.stopPropagation()}
          />
          {zoomedImage.caption && (
            <p className="mt-3 text-xs sm:text-sm text-white/90 text-center max-w-lg px-3">
              {zoomedImage.caption}
            </p>
          )}
        </div>
      )}

      {/* ── Chapter List Bottom Sheet ────────────────────────────────────── */}
      {showChapterSheet && bookChapters.length > 1 && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#11231D]/45 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setShowChapterSheet(false)}
        >
          <div
            className="w-full max-w-md bg-white text-[#11231D] rounded-t-[28px] sm:rounded-[28px] p-5 shadow-2xl border border-[#EAE6DC] max-h-[70vh] flex flex-col animate-slide-up"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-[#EAE6DC]">
              <div>
                <p className="text-[11px] font-bold text-slate-500 uppercase">{article.source || 'অধ্যায়'}</p>
                <h3 className="font-display text-base font-extrabold text-[#11231D]">
                  অধ্যায় তালিকা ({bookChapters.length}টি)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowChapterSheet(false)}
                className="w-10 h-10 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <div className="overflow-y-auto divide-y divide-[#F2EFE7] mt-2">
              {bookChapters.map(ch => {
                const isCurrent = ch.id === article.id
                const label = ch.subtitle || ch.title
                return (
                  <Link
                    key={ch.id}
                    to={`/article/${ch.id}`}
                    onClick={() => setShowChapterSheet(false)}
                    className={`block px-3 py-3 rounded-xl text-sm font-bold transition-colors ${
                      isCurrent
                        ? 'bg-[#08543F] text-white'
                        : 'text-[#11231D] hover:bg-[#FAF9F5]'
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
    </div>
  )
}
