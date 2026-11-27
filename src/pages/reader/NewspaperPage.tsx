import { useState, useEffect } from 'react'
import { useParams, Link } from 'react-router-dom'
import { 
  ArrowLeft, BookOpen, Layers, EyeOff, 
  Calendar, Clock, User, 
  ChevronRight, Sparkles, Loader2, Share2, Check
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import type { Article, ArticleSentence } from '../../types'
import TappableText from '../../components/TappableText'
import WordPopup from '../../components/WordPopup'
import Logo from '../../components/Logo'

type ReadingMode = 'paragraph' | 'sentence' | 'tap_only'
type FontSize = 'sm' | 'base' | 'lg'

export default function NewspaperPage() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  
  const [article, setArticle] = useState<Article | null>(null)
  const [sentences, setSentences] = useState<ArticleSentence[]>([])
  const [loading, setLoading] = useState(true)

  // Reading preferences
  const [readingMode, setReadingMode] = useState<ReadingMode>('paragraph')
  const [fontSize, setFontSize] = useState<FontSize>('base')

  // Word Popup state
  const [selectedWord, setSelectedWord] = useState<string | null>(null)
  const [isPopupOpen, setIsPopupOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  // Track saved words for green dotted underline
  const [savedWords, setSavedWords] = useState<Set<string>>(new Set())

  useEffect(() => {
    async function fetchArticle() {
      setLoading(true)
      try {
        let query = supabase.from('articles').select('*')

        if (id && id !== 'today') {
          query = query.eq('id', id)
        } else {
          // Latest published article
          query = query.eq('is_published', true).order('published_at', { ascending: false }).limit(1)
        }

        const { data: art } = await query.maybeSingle()

        if (art) {
          setArticle(art as Article)

          // Fetch sentences for sentence-by-sentence mode
          const { data: sentData } = await supabase
            .from('article_sentences')
            .select('*')
            .eq('article_id', art.id)
            .order('position', { ascending: true })

          if (sentData) {
            setSentences(sentData as ArticleSentence[])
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

  // Load user's saved words for green dotted underline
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

  const handleWordTap = (word: string) => {
    setSelectedWord(word)
    setIsPopupOpen(true)
  }

  const handleShare = () => {
    if (navigator.share && article) {
      navigator.share({
        title: article.title,
        text: 'EngliPro-তে আজকের সম্পাদকীয় পড়ুন এবং নতুন ইংরেজি শব্দ শিখুন!',
        url: window.location.href,
      }).catch(() => {})
    } else {
      navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  // Split markdown body into paragraphs
  const paragraphs = article?.body_md 
    ? article.body_md.split(/\n\s*\n/).filter(p => p.trim().length > 0)
    : []

  const banglaParagraphs = article?.bangla_body 
    ? article.bangla_body.split(/\n\s*\n/).filter(p => p.trim().length > 0)
    : []

  // Dynamic font sizing (anchored at 18px per design spec)
  const textSizeClass = {
    sm:   'text-[16px] leading-[1.75]',
    base: 'text-[18px] leading-[1.85]',
    lg:   'text-[20px] leading-[1.9]',
  }[fontSize]

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-20 text-center font-ui">
        <Loader2 size={36} className="animate-spin text-[#0A5C46] mx-auto mb-3" />
        <p className="text-slate-600 text-sm">পত্রিকার পাতা খোলা হচ্ছে...</p>
      </div>
    )
  }

  if (!article) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 text-center font-ui">
        <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto mb-4">
          <BookOpen size={28} />
        </div>
        <h2 className="font-display text-2xl font-bold text-[#0B2A22]">
          আর্টিকেলটি পাওয়া যায়নি
        </h2>
        <p className="text-sm text-slate-600 mt-2">
          হয়তো এই পত্রিকাটি এখনও প্রকাশিত হয়নি অথবা লিঙ্কটি সঠিক নয়।
        </p>
        <Link to="/" className="btn-primary inline-flex mt-5 text-sm py-2 px-5">
          হোম পেজে ফিরুন
        </Link>
      </div>
    )
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-5 animate-fade-in font-ui">

      {/* ── Top Navigation Bar ──────────────────────────────────────────── */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-4">
        <Link 
          to="/" 
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0A5C46] transition-colors"
        >
          <ArrowLeft size={16} />
          <span>হোম (Home)</span>
        </Link>

        <div className="flex items-center gap-2">
          {/* Font size switcher */}
          <div className="flex items-center bg-white border border-slate-200 rounded-lg p-0.5 text-xs font-bold text-slate-600">
            <button
              onClick={() => setFontSize('sm')}
              className={`px-2 py-1 rounded ${fontSize === 'sm' ? 'bg-[#ECFDF5] text-[#0A5C46]' : 'hover:bg-slate-50'}`}
              title="ছোট টেক্সট"
            >
              A-
            </button>
            <button
              onClick={() => setFontSize('base')}
              className={`px-2 py-1 rounded ${fontSize === 'base' ? 'bg-[#ECFDF5] text-[#0A5C46]' : 'hover:bg-slate-50'}`}
              title="স্বাভাবিক টেক্সট"
            >
              A
            </button>
            <button
              onClick={() => setFontSize('lg')}
              className={`px-2 py-1 rounded ${fontSize === 'lg' ? 'bg-[#ECFDF5] text-[#0A5C46]' : 'hover:bg-slate-50'}`}
              title="বড় টেক্সট"
            >
              A+
            </button>
          </div>

          {/* Share button */}
          <button
            onClick={handleShare}
            className="p-2 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-[#0A5C46] shadow-sm transition-colors"
            title="শেয়ার করুন"
          >
            {copied ? <Check size={16} className="text-emerald-600" /> : <Share2 size={16} />}
          </button>
        </div>
      </div>

      {/* ── Newspaper Masthead ─────────────────────────────────────────── */}
      <header className="text-center pt-2 pb-5 border-b-2 border-slate-900/80 mb-5">
        <div className="flex justify-center mb-2">
          <Logo className="h-10 w-auto" />
        </div>
        <p className="text-[11px] uppercase tracking-widest text-slate-500 font-bold">
          {article.source || 'The Daily English · BCS & Career Special Edition'}
        </p>

        <div className="flex items-center justify-center gap-3 text-xs text-slate-600 mt-2 font-medium">
          <span className="flex items-center gap-1">
            <Calendar size={13} className="text-[#0A5C46]" />
            {new Date(article.published_at).toLocaleDateString('en-GB', {
              weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
            })}
          </span>
          <span>•</span>
          <span className="text-[#0A5C46] font-bold">ঢাকা সংস্করণ</span>
        </div>
      </header>

      {/* ── Article Header ─────────────────────────────────────────────── */}
      <div className="space-y-3 mb-6">
        <div className="flex items-center gap-2">
          <span className="pill-badge bg-[#ECFDF5] text-[#0A5C46] border border-[#A7F3D0] uppercase">
            {article.section || 'Editorial'}
          </span>
          <span className="text-xs text-slate-500 flex items-center gap-1">
            <Clock size={13} />
            {article.read_minutes || 4} মিনিট পঠন ({article.read_minutes || 4} min read)
          </span>
        </div>

        <h1 className="font-display text-3xl sm:text-4xl font-black text-[#0B2A22] leading-tight tracking-tight">
          {article.title}
        </h1>

        {article.subtitle && (
          <p className="font-body italic text-base sm:text-lg text-slate-700 leading-snug">
            {article.subtitle}
          </p>
        )}

        <div className="flex items-center gap-2 text-xs text-slate-500 pt-2 border-t border-slate-200/80">
          <User size={13} className="text-[#0A5C46]" />
          <span className="font-semibold text-slate-700">{article.author || 'Staff Correspondent'}</span>
        </div>

        {/* Newspaper Cover Image */}
        {article.cover_image && (
          <figure className="mt-4 rounded-2xl overflow-hidden border border-slate-200 bg-white shadow-sm">
            <img
              src={article.cover_image}
              alt={article.title}
              className="w-full max-h-72 object-cover"
              loading="lazy"
            />
            {article.source && (
              <figcaption className="px-3.5 py-2 text-[11px] text-slate-500 bg-slate-50 border-t border-slate-100 font-ui">
                ছবি ও সূত্র: {article.source}
              </figcaption>
            )}
          </figure>
        )}
      </div>

      {/* ── Reading Mode Switcher (3 Tabs) ─────────────────────────────── */}
      <div className="bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm mb-6">
        <div className="grid grid-cols-3 gap-1 text-xs font-semibold">
          <button
            onClick={() => setReadingMode('paragraph')}
            className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
              readingMode === 'paragraph'
                ? 'bg-[#0A5C46] text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Layers size={15} />
            <span className="hidden sm:inline">প্যারাগ্রাফ মোড</span>
            <span className="sm:hidden">প্যারা</span>
          </button>

          <button
            onClick={() => setReadingMode('sentence')}
            className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
              readingMode === 'sentence'
                ? 'bg-[#0A5C46] text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <BookOpen size={15} />
            <span className="hidden sm:inline">বাক্যভিত্তিক মোড</span>
            <span className="sm:hidden">বাক্য</span>
          </button>

          <button
            onClick={() => setReadingMode('tap_only')}
            className={`py-2 px-2 rounded-xl flex items-center justify-center gap-1.5 transition-all ${
              readingMode === 'tap_only'
                ? 'bg-[#0A5C46] text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <EyeOff size={15} />
            <span className="hidden sm:inline">ট্যাপ-অনলি মোড</span>
            <span className="sm:hidden">ট্যাপ</span>
          </button>
        </div>

        {/* Mode helper hint */}
        <p className="text-[11px] text-slate-500 text-center mt-2 px-2">
          {readingMode === 'paragraph' && '💡 প্যারাগ্রাফ মোড: প্রতিটি প্যারাগ্রাফের পর তার সম্পূর্ণ বাংলা অনুবাদ নিচে প্রদর্শিত হচ্ছে।'}
          {readingMode === 'sentence' && '💡 বাক্যভিত্তিক মোড: একটি ইংরেজি বাক্য, এরপরই তার বাংলা অনুবাদ—একসাথে মেলাতে সহজ।'}
          {readingMode === 'tap_only' && '💡 ট্যাপ-অনলি মোড: খাঁটি ইংরেজি পত্রিকা পড়ার অভিজ্ঞতা! অর্থ দেখতে যেকোনো শব্দে ট্যাপ করুন।'}
        </p>
      </div>

      {/* ── Hint Pill (Tap Word Instruction) ────────────────────────────── */}
      <div className="mb-6 p-3 rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] flex items-center gap-2.5 text-xs text-[#0A5C46]">
        <Sparkles size={18} className="shrink-0 text-[#0A5C46]" />
        <span>
          <strong>পরামর্শ:</strong> লেখার <strong>যেকোনো শব্দে ট্যাপ করুন</strong> — সাথে সাথে বাংলা অর্থ, ব্যাকরণ, উচ্চারণ এবং শব্দ সংরক্ষণের অপশন ভেসে উঠবে!
        </span>
      </div>

      {/* ── Article Content Body (According to chosen mode) ─────────────── */}
      <article className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-sm space-y-6">

        {/* ── MODE 1: Full Paragraph Mode ── */}
        {readingMode === 'paragraph' && (
          <div className="space-y-6 font-body text-slate-800 max-w-[65ch] mx-auto">
            {paragraphs.map((para, idx) => (
              <div key={idx} className="space-y-3">
                <p className={`${textSizeClass} text-slate-800 leading-relaxed font-body`}>
                  <TappableText
                    text={para}
                    onWordTap={handleWordTap}
                    isFirstParagraph={idx === 0}
                    selectedWord={selectedWord}
                    savedWords={savedWords}
                  />
                </p>

                {/* Corresponding Bangla translation below paragraph */}
                {banglaParagraphs[idx] && (
                  <div className="p-4 rounded-2xl bg-[#F0FAF5] border border-[#A7F3D0]">
                    <span className="text-[10px] font-bold text-[#0A5C46] uppercase tracking-wider font-ui block mb-1">
                      বাংলা অনুবাদ (Bangla Translation):
                    </span>
                    <p className="bn text-slate-800 leading-relaxed">
                      {banglaParagraphs[idx]}
                    </p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {/* ── MODE 2: Sentence-by-Sentence Mode ── */}
        {readingMode === 'sentence' && (
          <div className="space-y-5 max-w-[65ch] mx-auto">
            {sentences.length > 0 ? (
              sentences.map((sent, idx) => (
                <div key={sent.id || idx} className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                  <div className="flex items-start gap-2.5">
                    <span className="text-[11px] font-bold text-white bg-[#0A5C46] w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-1 font-ui">
                      {sent.position || idx + 1}
                    </span>
                    <p className={`${textSizeClass} text-slate-900 font-body leading-relaxed flex-1`}>
                      <TappableText
                        text={sent.english}
                        onWordTap={handleWordTap}
                        selectedWord={selectedWord}
                        savedWords={savedWords}
                      />
                    </p>
                  </div>

                  <p className="bn text-[16px] text-[#0A5C46] pl-7.5 leading-relaxed font-semibold border-t border-slate-200/60 pt-2">
                    {sent.bangla}
                  </p>
                </div>
              ))
            ) : (
              <div className="space-y-4">
                {paragraphs.map((para, idx) => (
                  <div key={idx} className="space-y-2">
                    <p className={`${textSizeClass} text-slate-800 font-body leading-relaxed`}>
                      <TappableText
                        text={para}
                        onWordTap={handleWordTap}
                        selectedWord={selectedWord}
                        savedWords={savedWords}
                      />
                    </p>
                    {banglaParagraphs[idx] && (
                      <p className="bn text-slate-700 bg-emerald-50/70 p-3 rounded-xl border border-emerald-100">
                        {banglaParagraphs[idx]}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── MODE 3: Tap-Only (Translations Hidden) ── */}
        {readingMode === 'tap_only' && (
          <div className="space-y-5 font-body text-slate-800 max-w-[65ch] mx-auto">
            {paragraphs.map((para, idx) => (
              <p key={idx} className={`${textSizeClass} text-slate-800 leading-relaxed`}>
                <TappableText
                  text={para}
                  onWordTap={handleWordTap}
                  isFirstParagraph={idx === 0}
                  selectedWord={selectedWord}
                  savedWords={savedWords}
                />
              </p>
            ))}
          </div>
        )}
      </article>

      {/* ── Post-Reading Action Bar ─────────────────────────────────────── */}
      <div className="mt-6 p-6 rounded-3xl bg-white border border-slate-200 shadow-sm text-center space-y-3">
        <h3 className="font-display text-xl font-bold text-[#0B2A22]">
          আর্টিকেল পড়া শেষ হয়েছে?
        </h3>
        <p className="text-xs text-slate-600 max-w-sm mx-auto">
          আজকের নতুন শব্দগুলো কুইজে যাচাই করুন এবং আপনার ধারাবাহিকতা (Streak) বজায় রাখুন!
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <Link to="/" className="btn-secondary text-xs py-2.5 px-4">
            <span>অন্যান্য সম্পাদকীয়</span>
          </Link>
          <Link to="/words" className="btn-primary text-xs py-2.5 px-5">
            <span>সংরক্ষিত শব্দ দেখুন</span>
            <ChevronRight size={16} />
          </Link>
        </div>
      </div>

      {/* ── Floating Word Card Drawer/Popup ─────────────────────────────── */}
      <WordPopup
        word={selectedWord}
        isOpen={isPopupOpen}
        onClose={() => {
          setIsPopupOpen(false)
          setSelectedWord(null)
        }}
        onWordSaved={(word) => {
          setSavedWords(prev => new Set([...prev, word.toLowerCase()]))
        }}
      />

    </div>
  )
}
