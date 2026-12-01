import { useState, useEffect, useRef, type ChangeEvent, type FormEvent } from 'react'
import {
  ImagePlus, Sparkles, FileText, Trash2, Eye, EyeOff,
  CheckCircle2, AlertCircle, Loader2, CheckSquare, Square,
  Newspaper, BookOpen, GraduationCap, BookText, Globe
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { cleanArticleText } from '../../lib/cleanArticleText'
import type { Article } from '../../types'

interface ExtractedWord {
  word: string
  word_root?: string
  phonetic?: string
  part_of_speech?: string
  difficulty?: 'basic' | 'bcs' | 'advanced'
  bangla_meaning: string
  synonyms?: string[]
  antonyms?: string[]
  example_en?: string
  example_bn?: string
  selected?: boolean
}

interface SentencePair {
  english: string
  bangla: string
}

interface AdminArticlesTabProps {
  defaultSection?: 'newspaper' | 'story' | 'journal' | 'passage'
  onPublished?: () => void
  compact?: boolean
}

export default function AdminArticlesTab({
  defaultSection,
  onPublished,
  compact = false,
}: AdminArticlesTabProps = {}) {
  const { user } = useAuth()

  // Existing articles
  const [articles, setArticles] = useState<Article[]>([])
  const [loadingList, setLoadingList] = useState(true)
  const [listFilter, setListFilter] = useState<'all' | 'newspaper' | 'story' | 'journal' | 'passage'>('all')

  // AI Importer state
  const [aiImagePreview, setAiImagePreview] = useState<string | null>(null)
  const [aiImageBase64, setAiImageBase64] = useState<string | null>(null)
  const [aiMimeType, setAiMimeType] = useState<string>('image/jpeg')
  const [aiRawText, setAiRawText] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [aiError, setAiError] = useState<string | null>(null)

  // Manual / Review Article Form state
  const [title, setTitle] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [source, setSource] = useState('The Daily Star Editorial')
  const [author, setAuthor] = useState('Academic Feature Desk')
  const [coverImage, setCoverImage] = useState('')
  const [publishedAt, setPublishedAt] = useState(() => new Date().toISOString().split('T')[0])
  const [section, setSection] = useState<'newspaper' | 'story' | 'journal' | 'passage'>(
    defaultSection || 'newspaper'
  )
  const [level, setLevel] = useState<'easy' | 'bcs' | 'advanced'>('bcs')
  const [readMinutes, setReadMinutes] = useState(4)
  const [bodyMd, setBodyMd] = useState('')
  const [banglaBody, setBanglaBody] = useState('')
  const [isPublished, setIsPublished] = useState(true)

  // Live News Fetcher (The Guardian Open API)
  const [newsSection, setNewsSection] = useState('world')
  const [newsQuery, setNewsQuery] = useState('')
  const [newsLoading, setNewsLoading] = useState(false)
  const [newsResults, setNewsResults] = useState<any[]>([])
  const [newsError, setNewsError] = useState<string | null>(null)

  // AI-extracted extras for review before saving
  const [sentences, setSentences] = useState<SentencePair[]>([])
  const [extractedWords, setExtractedWords] = useState<ExtractedWord[]>([])

  const [saving, setSaving] = useState(false)
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; msg: string } | null>(null)
  const editorRef = useRef<HTMLFormElement>(null)

  const fetchArticles = async () => {
    setLoadingList(true)
    const { data } = await supabase
      .from('articles')
      .select('*')
      .order('published_at', { ascending: false })
      .limit(20)
    if (data) setArticles(data as Article[])
    setLoadingList(false)
  }

  useEffect(() => {
    if (defaultSection) setSection(defaultSection)
  }, [defaultSection])

  useEffect(() => {
    if (!compact) fetchArticles()
  }, [compact])

  const handleImageSelect = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setAiError(null)

    const reader = new FileReader()
    reader.onload = ev => {
      const rawDataUrl = String(ev.target?.result || '')
      setAiImagePreview(rawDataUrl)

      // Compress/resize image via canvas so large newspaper photos stay well under Edge Function limits
      const img = new Image()
      img.onload = () => {
        const maxDim = 1600
        let { width, height } = img
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height)
          width = Math.round(width * ratio)
          height = Math.round(height * ratio)
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height)
          const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.82)
          setAiMimeType('image/jpeg')
          setAiImageBase64(compressedDataUrl.split(',')[1] || '')
        } else {
          setAiMimeType(file.type || 'image/jpeg')
          setAiImageBase64(rawDataUrl.split(',')[1] || '')
        }
      }
      img.onerror = () => {
        setAiMimeType(file.type || 'image/jpeg')
        setAiImageBase64(rawDataUrl.split(',')[1] || '')
      }
      img.src = rawDataUrl
    }
    reader.readAsDataURL(file)
  }

  const handleRunAiExtract = async () => {
    if (!aiImageBase64 && !aiRawText.trim()) {
      setAiError('অনুগ্রহ করে একটি ছবি আপলোড করুন অথবা ইংরেজি টেক্সট পেস্ট করুন।')
      return
    }
    setAiLoading(true)
    setAiError(null)
    setSaveMsg(null)

    try {
      const { data, error } = await supabase.functions.invoke('ai-import-article', {
        body: {
          imageBase64: aiImageBase64,
          mimeType: aiMimeType,
          rawText: aiRawText.trim() || undefined,
          sectionHint: section,
        },
      })

      if (error) {
        let detailedMsg = error.message
        try {
          if (error.context && typeof error.context.json === 'function') {
            const errBody = await error.context.json()
            if (errBody?.error) detailedMsg = errBody.error
            else if (errBody?.msg) detailedMsg = errBody.msg
          } else if (error.context && typeof error.context.text === 'function') {
            const txt = await error.context.text()
            if (txt) detailedMsg = txt
          }
        } catch {
          // ignore parse failure
        }
        throw new Error(detailedMsg)
      }
      if (data?.error) throw new Error(data.error)

      // Populate review form with extracted data
      if (data.title) setTitle(data.title)
      if (data.subtitle) setSubtitle(data.subtitle)
      if (data.source) setSource(data.source)
      if (data.author) setAuthor(data.author)
      if (['newspaper', 'story', 'journal', 'passage'].includes(data.section)) {
        setSection(data.section)
      }
      if (['easy', 'bcs', 'advanced'].includes(data.level)) {
        setLevel(data.level)
      }
      if (data.read_minutes) setReadMinutes(Number(data.read_minutes) || 4)
      if (data.body_md) setBodyMd(data.body_md)
      if (data.bangla_body) setBanglaBody(data.bangla_body)
      if (Array.isArray(data.sentences)) setSentences(data.sentences)
      if (Array.isArray(data.extracted_words)) {
        setExtractedWords(
          data.extracted_words.map((w: ExtractedWord) => ({ ...w, selected: true }))
        )
      }
    } catch (err: any) {
      console.error('AI extract error:', err)
      setAiError(
        err?.message ||
          'AI Edge Function কল করা যায়নি। Supabase-এ `ai-import-article` ফাংশন এবং `GEMINI_API_KEY` সেট করা আছে কিনা দেখুন — অথবা নিচের ম্যানুয়াল ফর্মে সরাসরি লিখে পাবলিশ করুন।'
      )
    } finally {
      setAiLoading(false)
    }
  }

  const toggleWordSelection = (idx: number) => {
    setExtractedWords(prev =>
      prev.map((w, i) => (i === idx ? { ...w, selected: !w.selected } : w))
    )
  }

  const handlePublishArticle = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !bodyMd.trim()) {
      setSaveMsg({ ok: false, msg: 'অবশ্যই শিরোনাম এবং ইংরেজি লেখা (Body) দিতে হবে।' })
      return
    }
    setSaving(true)
    setSaveMsg(null)

    try {
      const safePublishedAt = /^\d{4}-\d{2}-\d{2}$/.test(publishedAt)
        ? publishedAt
        : new Date().toISOString().split('T')[0]

      // 1. Insert article
      const { data: artRow, error: artErr } = await supabase
        .from('articles')
        .insert({
          title: title.trim(),
          subtitle: subtitle.trim() || null,
          source: source.trim() || null,
          author: author.trim() || null,
          published_at: safePublishedAt,
          section,
          level,
          read_minutes: readMinutes,
          cover_image: coverImage.trim() || null,
          body_md: bodyMd.trim(),
          bangla_body: banglaBody.trim() || null,
          is_published: isPublished,
          created_by: user?.id || null,
        })
        .select()
        .single()

      if (artErr) throw artErr

      // 2. Insert sentences (from AI or auto-split fallback)
      if (artRow) {
        let sentencePairs = sentences
        if (sentencePairs.length === 0 && banglaBody.trim()) {
          const enParts = bodyMd.trim().split(/(?<=[.!?])\s+/).filter(Boolean)
          const bnParts = banglaBody.trim().split(/(?<=[।!?])\s+/).filter(Boolean)
          sentencePairs = enParts.map((en, i) => ({
            english: en,
            bangla: bnParts[i] || '',
          }))
        }

        if (sentencePairs.length > 0) {
          await supabase.from('article_sentences').insert(
            sentencePairs.map((s, idx) => ({
              article_id: artRow.id,
              position: idx + 1,
              english: s.english,
              bangla: s.bangla || '',
            }))
          )
        }
      }

      // 3. Upsert selected AI-extracted words into dictionary
      const wordsToSave = extractedWords.filter(w => w.selected && w.word && w.bangla_meaning)
      if (wordsToSave.length > 0) {
        await supabase.from('dictionary').upsert(
          wordsToSave.map(w => ({
            word: w.word.toLowerCase().trim(),
            word_root: (w.word_root || w.word).toLowerCase().trim(),
            phonetic: w.phonetic || null,
            part_of_speech: w.part_of_speech || 'word',
            difficulty: w.difficulty || 'bcs',
            bangla_meaning: w.bangla_meaning,
            synonyms: w.synonyms || null,
            antonyms: w.antonyms || null,
            example_en: w.example_en || null,
            example_bn: w.example_bn || null,
          })),
          { onConflict: 'word' }
        )
      }

      setSaveMsg({
        ok: true,
        msg: `আর্টিকেল "${title.trim()}"${
          wordsToSave.length > 0 ? ` এবং ${wordsToSave.length}টি নতুন শব্দ` : ''
        } সফলভাবে সেভ হয়েছে!`,
      })

      // Reset form
      setTitle('')
      setSubtitle('')
      setCoverImage('')
      setBodyMd('')
      setBanglaBody('')
      setSentences([])
      setExtractedWords([])
      setAiImagePreview(null)
      setAiImageBase64(null)
      setAiRawText('')
      if (!compact) fetchArticles()
      onPublished?.()
    } catch (err: any) {
      console.error('Error publishing article:', err)
      setSaveMsg({ ok: false, msg: err?.message || 'আর্টিকেল সেভ করা যায়নি।' })
    } finally {
      setSaving(false)
    }
  }

  const RSS_FEEDS: Record<string, { label: string; source: string; url: string }> = {
    bangladesh: {
      label: 'Daily Star (BD)',
      source: 'The Daily Star',
      url: 'https://www.thedailystar.net/frontpage/rss.xml',
    },
    world: {
      label: 'BBC World',
      source: 'BBC News',
      url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    },
    business: {
      label: 'BBC Business',
      source: 'BBC Business',
      url: 'https://feeds.bbci.co.uk/news/business/rss.xml',
    },
    technology: {
      label: 'BBC Tech',
      source: 'BBC Technology',
      url: 'https://feeds.bbci.co.uk/news/technology/rss.xml',
    },
    environment: {
      label: 'BBC Science',
      source: 'BBC Science & Environment',
      url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml',
    },
    guardian: {
      label: 'The Guardian',
      source: 'The Guardian',
      url: 'https://www.theguardian.com/world/rss',
    },
  }

  const handleFetchGuardianNews = async () => {
    setNewsLoading(true)
    setNewsError(null)
    try {
      // If The Guardian is selected, try server-side full-article API first
      if (newsSection === 'guardian') {
        try {
          const { data, error } = await supabase.functions.invoke('ai-import-article', {
            body: {
              mode: 'guardian',
              section: 'all',
              q: newsQuery.trim() || undefined,
            },
          })
          if (!error && Array.isArray(data?.results) && data.results.length > 0) {
            const fullItems = data.results.map((r: any) => ({
              ...r,
              sourceName: 'The Guardian',
            }))
            setNewsResults(fullItems)
            return
          }
        } catch {
          // fall back to RSS below
        }
      }

      const feed = RSS_FEEDS[newsSection] || RSS_FEEDS.world
      const apiUrl = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(feed.url)}`
      const resp = await fetch(apiUrl)
      if (!resp.ok) throw new Error('নিউজ ফিড লোড করা যায়নি।')
      const json = await resp.json()
      if (json.status !== 'ok' || !Array.isArray(json.items)) {
        throw new Error(json.message || 'নিউজ পাওয়া যায়নি।')
      }

      const q = newsQuery.trim().toLowerCase()
      const mapped = json.items
        .map((it: any, idx: number) => {
          const cleanDesc = cleanArticleText(it.description || it.content || '')
          const thumb =
            it.thumbnail ||
            it.enclosure?.link ||
            (it.content?.match(/<img[^>]+src="([^"]+)"/)?.[1] || '')
          return {
            id: it.guid || it.link || String(idx),
            link: it.link || '',
            webTitle: it.title || '',
            webPublicationDate: it.pubDate || '',
            sourceName: feed.source,
            fields: {
              headline: it.title || '',
              trailText: cleanDesc.slice(0, 140),
              bodyText: cleanDesc,
              thumbnail: thumb,
              byline: it.author || `${feed.source} Desk`,
            },
          }
        })
        .filter((it: any) => {
          if (!q) return true
          return (
            it.webTitle.toLowerCase().includes(q) ||
            it.fields.bodyText.toLowerCase().includes(q)
          )
        })
        .slice(0, 8)

      setNewsResults(mapped)
      if (mapped.length === 0) {
        setNewsError('এই সার্চ শব্দ দিয়ে কোনো নিউজ পাওয়া যায়নি। সার্চ বক্স খালি রেখে আবার চেষ্টা করুন।')
      }
    } catch (err: any) {
      setNewsError(err?.message || 'লাইভ নিউজ লোড করতে সমস্যা হয়েছে।')
    } finally {
      setNewsLoading(false)
    }
  }

  const handleLoadNewsIntoEditor = async (item: any) => {
    const f = item.fields || {}
    const cleanSubtitle = (f.trailText || '').replace(/<[^>]+>/g, '').trim()
    let rawBody = cleanArticleText(f.bodyText || '')
    let resolvedCover = f.thumbnail || ''

    // If RSS only returned a short/truncated summary ("Continue reading...") and we have a link, fetch full paragraphs + HD og:image
    if ((rawBody.length < 1000 || /continue reading/i.test(rawBody)) && item.link) {
      setNewsLoading(true)
      try {
        const { data, error } = await supabase.functions.invoke('ai-import-article', {
          body: { mode: 'extract_url', url: item.link },
        })
        if (!error && data?.bodyText && data.bodyText.length > rawBody.length) {
          rawBody = cleanArticleText(data.bodyText)
        }
        if (!error && data?.coverImage) {
          resolvedCover = data.coverImage
        }
      } catch {
        // keep RSS summary if extraction fails
      } finally {
        setNewsLoading(false)
      }
    }
    rawBody = rawBody.replace(/\s*Continue reading\s*\.{0,3}\s*$/i, '').trim()

    let formattedBody = rawBody
    if (rawBody && !rawBody.includes('\n\n')) {
      const sents = rawBody
        .split(/(?<=[.!?])\s+/)
        .filter((s: string) => s && !/addEventListener|querySelector|innerHTML|navigator\.clipboard|classList\.toggle/i.test(s))
      const paras: string[] = []
      for (let i = 0; i < sents.length; i += 3) {
        paras.push(sents.slice(i, i + 3).join(' '))
      }
      formattedBody = paras.slice(0, 6).join('\n\n')
    } else if (rawBody) {
      formattedBody = rawBody
        .split(/\n\s*\n/)
        .filter((p: string) => !/addEventListener|querySelector|innerHTML|navigator\.clipboard|classList\.toggle/i.test(p))
        .join('\n\n')
    }

    const parsedPubDate = item.webPublicationDate ? new Date(item.webPublicationDate) : null
    const safeDate =
      parsedPubDate && !isNaN(parsedPubDate.getTime())
        ? parsedPubDate.toISOString().split('T')[0]
        : new Date().toISOString().split('T')[0]

    setSection('newspaper')
    setLevel('bcs')
    setTitle(f.headline || item.webTitle || '')
    setSubtitle(cleanSubtitle)
    setSource(item.sourceName || 'International Desk')
    setAuthor(f.byline || 'News Desk')
    setCoverImage(resolvedCover)
    setPublishedAt(safeDate)
    setReadMinutes(Math.max(2, Math.min(8, Math.round(formattedBody.split(/\s+/).length / 150))))
    setBodyMd(formattedBody)
    setBanglaBody('')
    setSentences([])
    setExtractedWords([])
    setSaveMsg({ ok: true, msg: 'নিউজ ও ছবি এডিটরে লোড হয়েছে! নিচে দেখে Publish করুন।' })
    setTimeout(() => {
      editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
  }

  const togglePublish = async (art: Article) => {
    await supabase
      .from('articles')
      .update({ is_published: !art.is_published })
      .eq('id', art.id)
    fetchArticles()
  }

  const deleteArticle = async (id: string) => {
    await supabase.from('articles').delete().eq('id', id)
    fetchArticles()
  }

  return (
    <div className="space-y-5">
      {/* ── 0. Content Classification Selector ─────────────────────────── */}
      <div className="card-plain space-y-3">
        <div>
          <h2 className="font-display text-base font-bold text-[#0B2A22]">
            ১. কী আপলোড করছেন? (বিভাগ নির্বাচন করুন)
          </h2>
          <p className="text-[11px] text-slate-500">
            আপনি যা আপলোড করবেন তা লাইব্রেরির কোন সেগমেন্টে যাবে এখান থেকে ঠিক করে দিন:
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          {(
            [
              { id: 'newspaper', label: 'পত্রিকা / আর্টিকেল', sub: 'Newspaper',    icon: Newspaper },
              { id: 'story',     label: 'গল্পের বই',         sub: 'Book / Story', icon: BookOpen },
              { id: 'journal',   label: 'জার্নাল',            sub: 'Journal',      icon: GraduationCap },
              { id: 'passage',   label: 'বিসিএস প্যাসেজ',     sub: 'Exam Passage', icon: BookText },
            ] as const
          ).map(cat => {
            const Icon = cat.icon
            const active = section === cat.id
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSection(cat.id)}
                className={`p-3 rounded-2xl border text-left transition-all flex flex-col gap-1 ${
                  active
                    ? 'bg-[#0A5C46] text-white border-[#0A5C46] shadow-sm'
                    : 'bg-white text-[#0B2A22] border-[#E8E3DA] hover:border-[#0A5C46]'
                }`}
              >
                <Icon size={17} className={active ? 'text-white' : 'text-[#0A5C46]'} />
                <span className="font-bold leading-tight">{cat.label}</span>
                <span className={`text-[10px] ${active ? 'text-emerald-100' : 'text-slate-400'}`}>
                  {cat.sub}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* ── 1A. 1-Click Live Newspaper Fetcher (With Real Photos) ─────── */}
      <div className="card-plain space-y-3">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-emerald-50 text-[#0A5C46] border border-emerald-200">
            <Globe size={18} />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-[#0B2A22]">
              ১-ক্লিক লাইভ পত্রিকা (আসল ছবি ও নিউজ)
            </h2>
            <p className="text-[11px] text-slate-500">
              The Guardian থেকে আসল ছবিসহ আন্তর্জাতিক নিউজ এনে সরাসরি এডিটরে লোড করুন (কোনো Gemini 503 ঝামেলা নেই!)।
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none text-[11px]">
          {[
            { id: 'bangladesh',  label: 'Daily Star (BD)' },
            { id: 'world',       label: 'BBC World' },
            { id: 'business',    label: 'BBC Business' },
            { id: 'technology',  label: 'BBC Tech' },
            { id: 'environment', label: 'BBC Science' },
            { id: 'guardian',    label: 'The Guardian' },
          ].map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setNewsSection(t.id)}
              className={`px-3 py-1 rounded-full font-bold border shrink-0 ${
                newsSection === t.id
                  ? 'bg-[#0A5C46] text-white border-[#0A5C46]'
                  : 'bg-white text-slate-600 border-[#E8E3DA]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={newsQuery}
            onChange={e => setNewsQuery(e.target.value)}
            placeholder="ঐচ্ছিক সার্চ (যেমন: Bangladesh, AI, Economy)..."
            className="flex-1 p-2.5 rounded-xl border border-[#E8E3DA] bg-white text-xs focus:outline-none focus:border-[#0A5C46]"
          />
          <button
            type="button"
            onClick={handleFetchGuardianNews}
            disabled={newsLoading}
            className="btn-primary text-xs py-2 px-4 shrink-0"
          >
            {newsLoading ? <Loader2 size={14} className="animate-spin" /> : <Globe size={14} />}
            <span>{newsLoading ? 'লোড হচ্ছে...' : 'খবর আনুন'}</span>
          </button>
        </div>

        {newsError && (
          <p className="text-xs text-red-600">{newsError}</p>
        )}

        {newsResults.length > 0 && (
          <div className="grid sm:grid-cols-2 gap-2.5 pt-1 max-h-80 overflow-y-auto">
            {newsResults.map(item => (
              <div key={item.id} className="p-2.5 rounded-2xl border border-slate-200 bg-slate-50 flex flex-col justify-between gap-2">
                <div>
                  {item.fields?.thumbnail && (
                    <img
                      src={item.fields.thumbnail}
                      alt={item.webTitle}
                      className="w-full h-28 object-cover rounded-xl mb-2"
                    />
                  )}
                  <p className="font-bold text-xs text-[#0B2A22] line-clamp-2 leading-snug">
                    {item.fields?.headline || item.webTitle}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleLoadNewsIntoEditor(item)}
                  className="w-full py-1.5 px-3 rounded-xl bg-[#0A5C46] text-white text-[11px] font-bold hover:bg-[#084837]"
                >
                  এডিটরে লোড করুন
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ── 1B. AI Photo / Text Importer Card ──────────────────────────── */}
      <div className="card-plain space-y-4">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-emerald-50 text-[#0A5C46] border border-emerald-200">
            <Sparkles size={18} />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-[#0B2A22]">
              AI আর্টিকেল ইম্পোর্টার (Gemini Vision)
            </h2>
            <p className="text-[11px] text-slate-500">
              পত্রিকা বা বইয়ের পাতার ছবি তুলুন/আপলোড করুন — AI ইংরেজি লেখা, বাংলা অনুবাদ ও গুরুত্বপূর্ণ শব্দ বের করে দেবে।
            </p>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          <label className="flex flex-col items-center justify-center gap-2 p-4 rounded-2xl border-2 border-dashed border-emerald-300 bg-emerald-50/40 hover:bg-emerald-50 cursor-pointer transition-colors text-xs font-bold text-[#0A5C46] text-center">
            <ImagePlus size={22} />
            <span>পত্রিকা / বইয়ের ছবি আপলোড করুন</span>
            <input type="file" accept="image/*" onChange={handleImageSelect} className="hidden" />
          </label>

          <textarea
            rows={3}
            value={aiRawText}
            onChange={e => setAiRawText(e.target.value)}
            placeholder="অথবা শুধু ইংরেজি প্যাসেজ এখানে পেস্ট করুন (AI অনুবাদ ও শব্দ বের করবে)..."
            className="w-full p-3 rounded-2xl border border-[#E8E3DA] bg-white text-xs text-slate-800 focus:outline-none focus:border-[#0A5C46]"
          />
        </div>

        {aiImagePreview && (
          <div className="relative rounded-2xl overflow-hidden border border-slate-200 max-h-48">
            <img src={aiImagePreview} alt="Preview" className="w-full h-full object-contain bg-slate-50" />
            <button
              type="button"
              onClick={() => {
                setAiImagePreview(null)
                setAiImageBase64(null)
              }}
              className="absolute top-2 right-2 text-xs font-bold bg-white/90 text-red-600 px-2.5 py-1 rounded-lg border border-red-200"
            >
              মুছুন
            </button>
          </div>
        )}

        {aiError && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{aiError}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handleRunAiExtract}
          disabled={aiLoading}
          className="btn-secondary w-full text-xs py-2.5 border-emerald-300 text-[#0A5C46] hover:bg-emerald-50"
        >
          {aiLoading ? (
            <>
              <Loader2 size={15} className="animate-spin" />
              <span>Gemini AI বিশ্লেষণ করছে...</span>
            </>
          ) : (
            <>
              <Sparkles size={15} />
              <span>AI দিয়ে এক্সট্র্যাক্ট করুন (Review-এ লোড হবে)</span>
            </>
          )}
        </button>
      </div>

      {/* ── 2. Manual / Review Article Editor ──────────────────────────── */}
      <form ref={editorRef} onSubmit={handlePublishArticle} className="card-plain space-y-4">
        <div className="flex items-center gap-2">
          <FileText size={18} className="text-[#0A5C46]" />
          <h2 className="font-display text-lg font-bold text-[#0B2A22]">
            আর্টিকেল এডিটর ও পাবলিশ (Review & Publish)
          </h2>
        </div>

        <div className="grid sm:grid-cols-2 gap-3 text-xs">
          <div className="sm:col-span-2 space-y-1">
            <label className="font-bold text-slate-600">শিরোনাম (Title) *</label>
            <input
              type="text"
              required
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="e.g., Digital Governance in Bangladesh"
              className="w-full p-2.5 rounded-xl border border-[#E8E3DA] bg-white focus:outline-none focus:border-[#0A5C46]"
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label className="font-bold text-slate-600">সাবটাইটেল (Subtitle)</label>
            <input
              type="text"
              value={subtitle}
              onChange={e => setSubtitle(e.target.value)}
              placeholder="One-line summary..."
              className="w-full p-2.5 rounded-xl border border-[#E8E3DA] bg-white focus:outline-none focus:border-[#0A5C46]"
            />
          </div>

          <div className="space-y-1">
            <label className="font-bold text-slate-600">বিভাগ (Section)</label>
            <select
              value={section}
              onChange={e => setSection(e.target.value as any)}
              className="w-full p-2.5 rounded-xl border border-[#E8E3DA] bg-white focus:outline-none focus:border-[#0A5C46]"
            >
              <option value="newspaper">পত্রিকা ও সম্পাদকীয় (Newspaper)</option>
              <option value="story">ইংরেজি গল্পের বই (Storybook)</option>
              <option value="journal">জার্নাল ও আর্টিকেল (Journal)</option>
              <option value="passage">বিসিএস প্যাসেজ (Exam Passage)</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="font-bold text-slate-600">লেভেল (Level Badge)</label>
            <select
              value={level}
              onChange={e => setLevel(e.target.value as any)}
              className="w-full p-2.5 rounded-xl border border-[#E8E3DA] bg-white focus:outline-none focus:border-[#0A5C46]"
            >
              <option value="easy">Easy (সহজ)</option>
              <option value="bcs">BCS</option>
              <option value="advanced">Advanced</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="font-bold text-slate-600">উৎস (Source)</label>
            <input
              type="text"
              value={source}
              onChange={e => setSource(e.target.value)}
              className="w-full p-2.5 rounded-xl border border-[#E8E3DA] bg-white focus:outline-none focus:border-[#0A5C46]"
            />
          </div>

          <div className="space-y-1">
            <label className="font-bold text-slate-600">তারিখ (Published Date)</label>
            <input
              type="date"
              value={publishedAt}
              onChange={e => setPublishedAt(e.target.value)}
              className="w-full p-2.5 rounded-xl border border-[#E8E3DA] bg-white focus:outline-none focus:border-[#0A5C46]"
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label className="font-bold text-slate-600">কভার ছবির লিংক (Cover Image URL — ঐচ্ছিক)</label>
            <input
              type="text"
              value={coverImage}
              onChange={e => setCoverImage(e.target.value)}
              placeholder="https://... (লাইভ নিউজ আনলে অটোমেটিক বসে যাবে)"
              className="w-full p-2.5 rounded-xl border border-[#E8E3DA] bg-white focus:outline-none focus:border-[#0A5C46]"
            />
            {coverImage && (
              <img
                src={coverImage}
                alt="Cover preview"
                className="mt-2 rounded-xl max-h-36 object-cover border border-slate-200"
              />
            )}
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label className="font-bold text-slate-600">ইংরেজি মূল লেখা (English Body) *</label>
            <textarea
              rows={5}
              required
              value={bodyMd}
              onChange={e => setBodyMd(e.target.value)}
              placeholder="Paste or type English paragraphs separated by blank lines..."
              className="w-full p-3 rounded-xl border border-[#E8E3DA] bg-white font-body text-sm focus:outline-none focus:border-[#0A5C46]"
            />
          </div>

          <div className="sm:col-span-2 space-y-1">
            <label className="font-bold text-slate-600">বাংলা অনুবাদ (Bangla Translation)</label>
            <textarea
              rows={4}
              value={banglaBody}
              onChange={e => setBanglaBody(e.target.value)}
              placeholder="প্যারাগ্রাফ অনুযায়ী বাংলা অনুবাদ লিখুন..."
              className="w-full p-3 rounded-xl border border-[#E8E3DA] bg-white text-sm focus:outline-none focus:border-[#0A5C46]"
            />
          </div>
        </div>

        {/* AI Extracted Words Review Checklist */}
        {extractedWords.length > 0 && (
          <div className="p-3.5 rounded-2xl bg-[#F0FAF5] border border-[#A7F3D0] space-y-2">
            <p className="text-xs font-bold text-[#0A5C46]">
              AI থেকে পাওয়া শব্দ ({extractedWords.filter(w => w.selected).length}/{extractedWords.length} নির্বাচিত):
            </p>
            <div className="space-y-1.5 max-h-48 overflow-auto">
              {extractedWords.map((w, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => toggleWordSelection(idx)}
                  className="w-full text-left p-2 rounded-xl bg-white border border-emerald-200 flex items-center gap-2 text-xs"
                >
                  {w.selected ? (
                    <CheckSquare size={15} className="text-[#0A5C46] shrink-0" />
                  ) : (
                    <Square size={15} className="text-slate-400 shrink-0" />
                  )}
                  <span className="font-bold text-[#0B2A22]">{w.word}</span>
                  <span className="text-slate-500 truncate">— {w.bangla_meaning}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={isPublished}
            onChange={e => setIsPublished(e.target.checked)}
            className="rounded border-slate-300 text-[#0A5C46]"
          />
          <span>সরাসরি পাবলিশ করুন (Published immediately)</span>
        </label>

        {saveMsg && (
          <div
            className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 ${
              saveMsg.ok
                ? 'bg-emerald-50 border-emerald-200 text-[#0A5C46]'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}
          >
            {saveMsg.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{saveMsg.msg}</span>
          </div>
        )}

        <button type="submit" disabled={saving} className="btn-primary w-full text-sm py-3">
          {saving ? 'সেভ হচ্ছে...' : 'আর্টিকেল পাবলিশ করুন (Publish Article)'}
        </button>
      </form>

      {/* ── 3. Existing Articles List ──────────────────────────────────── */}
      {!compact && (
      <div className="card-plain space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            প্রকাশিত ও ড্রাফট কনটেন্ট ({articles.length})
          </h3>
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none text-[11px]">
            {(
              [
                { id: 'all', label: 'সব' },
                { id: 'newspaper', label: 'পত্রিকা' },
                { id: 'story', label: 'বই' },
                { id: 'journal', label: 'জার্নাল' },
                { id: 'passage', label: 'প্যাসেজ' },
              ] as const
            ).map(f => (
              <button
                key={f.id}
                type="button"
                onClick={() => setListFilter(f.id)}
                className={`px-2.5 py-1 rounded-full font-bold border ${
                  listFilter === f.id
                    ? 'bg-[#0A5C46] text-white border-[#0A5C46]'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        {loadingList ? (
          <Loader2 size={20} className="animate-spin text-[#0A5C46] mx-auto my-4" />
        ) : (
          <div className="divide-y divide-slate-100">
            {articles
              .filter(art => {
                if (listFilter === 'all') return true
                const sec = art.section?.toLowerCase() || 'newspaper'
                if (listFilter === 'newspaper') {
                  return sec === 'newspaper' || sec === 'editorial' || sec === 'front_page'
                }
                return sec === listFilter
              })
              .map(art => (
              <div key={art.id} className="py-3 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-bold text-[#0B2A22] truncate">{art.title}</p>
                  <p className="text-[11px] text-slate-500">
                    {art.section} · {art.level || 'bcs'} · {art.published_at}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => togglePublish(art)}
                    title={art.is_published ? 'Unpublish' : 'Publish'}
                    className={`p-1.5 rounded-lg border ${
                      art.is_published
                        ? 'bg-emerald-50 border-emerald-200 text-[#0A5C46]'
                        : 'bg-slate-100 border-slate-200 text-slate-500'
                    }`}
                  >
                    {art.is_published ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteArticle(art.id)}
                    title="Delete"
                    className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      )}
    </div>
  )
}
