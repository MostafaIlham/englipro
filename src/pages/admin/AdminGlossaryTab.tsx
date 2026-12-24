import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FileText,
  Loader2,
  Play,
  RefreshCw,
  Square,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import {
  extractTextFromBookBlocks,
  prewarmContentGlossary,
} from '../../lib/contentGlossary'
import type { PublishedContentBlock } from '../../types/bookBlocks'

interface ArticleSummary {
  id: string
  title: string
  subtitle: string | null
  section: string | null
  body_md: string
}

interface BookSummary {
  id: string
  title: string
  author: string | null
  chapterCount: number
}

interface ChapterRow {
  id: string
  idx: number
  title: string
  published_blocks: PublishedContentBlock[]
}

export default function AdminGlossaryTab() {
  const [articles, setArticles] = useState<ArticleSummary[]>([])
  const [books, setBooks] = useState<BookSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [forceRefresh, setForceRefresh] = useState(false)

  const [runningKey, setRunningKey] = useState<string | null>(null)
  const [stopping, setStopping] = useState(false)
  const [statusText, setStatusText] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [doneMsg, setDoneMsg] = useState<string | null>(null)
  const abortCtrlRef = useRef<AbortController | null>(null)

  useEffect(() => {
    let active = true
    async function loadContent() {
      setLoading(true)
      const [artRes, bookRes, chapRes] = await Promise.all([
        supabase
          .from('articles')
          .select('id, title, subtitle, section, body_md')
          .eq('is_published', true)
          .order('published_at', { ascending: false }),
        supabase
          .from('books')
          .select('id, title, author')
          .eq('status', 'published')
          .order('created_at', { ascending: false }),
        supabase
          .from('book_chapters')
          .select('id, book_id')
          .not('published_at', 'is', null),
      ])
      if (!active) return
      setArticles((artRes.data ?? []) as ArticleSummary[])
      const counts = new Map<string, number>()
      for (const ch of (chapRes.data ?? []) as Array<{ id: string; book_id: string }>) {
        counts.set(ch.book_id, (counts.get(ch.book_id) ?? 0) + 1)
      }
      setBooks(
        ((bookRes.data ?? []) as Array<{ id: string; title: string; author: string | null }>).map(b => ({
          ...b,
          chapterCount: counts.get(b.id) ?? 0,
        })),
      )
      setLoading(false)
    }
    void loadContent()
    return () => {
      active = false
      abortCtrlRef.current?.abort()
    }
  }, [])

  const isAborted = () => Boolean(abortCtrlRef.current?.signal.aborted)

  const handleStop = () => {
    setStopping(true)
    abortCtrlRef.current?.abort()
  }

  const runGlossaryItem = async (
    contentKey: string,
    label: string,
    text: string,
  ): Promise<{ savedGlossary: number; savedDict: number; error: string | null }> => {
    setStatusText(`${label}: গ্লসারি তৈরি হচ্ছে...`)
    const glossRes = await prewarmContentGlossary(
      contentKey,
      text,
      (doneSent, totalSent, savedRows) => {
        if (totalSent > 0) {
          setStatusText(`${label}: বাক্য ${doneSent}/${totalSent} (${savedRows} শব্দ)`)
        }
      },
      {
        forceRefresh,
        shouldAbort: isAborted,
        signal: abortCtrlRef.current?.signal,
      },
    )
    return {
      savedGlossary: glossRes.savedRows,
      savedDict: 0,
      error: isAborted() ? null : glossRes.error,
    }
  }

  const handleRunBook = async (book: BookSummary) => {
    if (runningKey) return
    abortCtrlRef.current = new AbortController()
    setStopping(false)
    setRunningKey(`book:${book.id}`)
    setErrorMsg(null)
    setDoneMsg(null)
    let totalSaved = 0
    try {
      const { data: chapters, error } = await supabase
        .from('book_chapters')
        .select('id, idx, title, published_blocks')
        .eq('book_id', book.id)
        .not('published_at', 'is', null)
        .order('idx', { ascending: true })
      if (error) throw error
      const list = (chapters ?? []) as ChapterRow[]
      for (let i = 0; i < list.length; i++) {
        if (isAborted()) break
        const ch = list[i]
        const text = extractTextFromBookBlocks(
          ch.title,
          Array.isArray(ch.published_blocks) ? ch.published_blocks : [],
        )
        if (!text.trim()) continue
        const res = await runGlossaryItem(
          `chapter:${ch.id}`,
          `${book.title} (${i + 1}/${list.length})`,
          text,
        )
        totalSaved += res.savedGlossary
        if (res.error) {
          setErrorMsg(res.error)
          break
        }
      }
      setDoneMsg(
        isAborted()
          ? `থামানো হয়েছে — ${totalSaved}টি গ্লসারি এন্ট্রি সেভ হয়েছে।`
          : `"${book.title}" সম্পন্ন: +${totalSaved}টি গ্লসারি এন্ট্রি সেভ হয়েছে।`,
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'গ্লসারি তৈরিতে ত্রুটি হয়েছে')
    } finally {
      setRunningKey(null)
      setStopping(false)
      setStatusText(null)
    }
  }

  const handleRunArticle = async (article: ArticleSummary) => {
    if (runningKey) return
    abortCtrlRef.current = new AbortController()
    setStopping(false)
    setRunningKey(`article:${article.id}`)
    setErrorMsg(null)
    setDoneMsg(null)
    try {
      const text = `${article.title}\n${article.body_md}`
      const res = await runGlossaryItem(`article:${article.id}`, article.title.slice(0, 36), text)
      if (res.error) setErrorMsg(res.error)
      else if (isAborted()) {
        setDoneMsg(`থামানো হয়েছে — ${res.savedGlossary}টি গ্লসারি এন্ট্রি সেভ হয়েছে।`)
      } else {
        setDoneMsg(`"${article.title}" সম্পন্ন: +${res.savedGlossary}টি গ্লসারি এন্ট্রি সেভ হয়েছে।`)
      }
    } finally {
      setRunningKey(null)
      setStopping(false)
      setStatusText(null)
    }
  }

  const handleRunAll = async () => {
    if (runningKey) return
    abortCtrlRef.current = new AbortController()
    setStopping(false)
    setRunningKey('all')
    setErrorMsg(null)
    setDoneMsg(null)
    let totalSaved = 0

    try {
      for (const book of books) {
        if (isAborted()) break
        const { data: chapters } = await supabase
          .from('book_chapters')
          .select('id, idx, title, published_blocks')
          .eq('book_id', book.id)
          .not('published_at', 'is', null)
          .order('idx', { ascending: true })
        const list = (chapters ?? []) as ChapterRow[]
        for (let i = 0; i < list.length; i++) {
          if (isAborted()) break
          const ch = list[i]
          const text = extractTextFromBookBlocks(
            ch.title,
            Array.isArray(ch.published_blocks) ? ch.published_blocks : [],
          )
          if (!text.trim()) continue
          const res = await runGlossaryItem(
            `chapter:${ch.id}`,
            `${book.title} (${i + 1}/${list.length})`,
            text,
          )
          totalSaved += res.savedGlossary
          if (res.error) {
            setErrorMsg(res.error)
            abortCtrlRef.current?.abort()
            break
          }
        }
      }

      for (let i = 0; i < articles.length; i++) {
        if (isAborted()) break
        const art = articles[i]
        const res = await runGlossaryItem(
          `article:${art.id}`,
          `আর্টিকেল ${i + 1}/${articles.length}: ${art.title.slice(0, 24)}`,
          `${art.title}\n${art.body_md}`,
        )
        totalSaved += res.savedGlossary
        if (res.error) {
          setErrorMsg(res.error)
          break
        }
      }

      setDoneMsg(
        isAborted()
          ? `থামানো হয়েছে — মোট +${totalSaved}টি কনটেক্সট গ্লসারি এন্ট্রি সেভ হয়েছে।`
          : `মোট +${totalSaved}টি কনটেক্সট গ্লসারি এন্ট্রি সেভ হয়েছে।`,
      )
    } finally {
      setRunningKey(null)
      setStopping(false)
      setStatusText(null)
    }
  }

  return (
    <div className="space-y-4">
      <div className="card-plain space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0B2A22]">
              কনটেক্সট গ্লসারি ও Synonym/Antonym জেনারেটর
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              প্রতিটি বই ও আর্টিকেলের প্রতিটি শব্দের জন্য বাক্যভিত্তিক অর্থ, সাধারণ অর্থ (আলাদা হলে), ও
              সমার্থক/বিপরীত শব্দ একবারে সেভ করে রাখে — পাঠকদের আর AI বাটন চাপতে হবে না।
            </p>
          </div>

          <div className="flex items-center gap-2">
            {runningKey ? (
              <button
                type="button"
                disabled={stopping}
                onClick={handleStop}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-bold inline-flex items-center gap-1.5 press disabled:opacity-60"
              >
                <Square size={13} />
                <span>{stopping ? 'থামানো হচ্ছে...' : 'থামান'}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={loading || (books.length === 0 && articles.length === 0)}
                onClick={() => void handleRunAll()}
                className="px-4 py-2 rounded-xl bg-[#08543F] text-white text-xs font-bold inline-flex items-center gap-1.5 press disabled:opacity-50"
              >
                <Play size={13} />
                <span>সব বই ও আর্টিকেলে চালান</span>
              </button>
            )}
          </div>
        </div>

        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={forceRefresh}
            disabled={Boolean(runningKey)}
            onChange={e => setForceRefresh(e.target.checked)}
            className="rounded border-slate-300 text-[#08543F] focus:ring-[#08543F]"
          />
          <span>আগে সেভ করা বাক্যগুলোও নতুন Synonym/Antonym-সহ রিফ্রেশ করুন</span>
        </label>

        {statusText && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2">
            <Loader2 size={15} className="animate-spin shrink-0" />
            <span className="truncate">{statusText}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-800 flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {doneMsg && !errorMsg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center gap-2">
            <CheckCircle2 size={15} className="shrink-0" />
            <span>{doneMsg}</span>
          </div>
        )}
      </div>

      {loading ? (
        <div className="card-plain py-8 flex items-center justify-center text-xs text-slate-500 gap-2">
          <Loader2 size={16} className="animate-spin" />
          <span>বই ও আর্টিকেল লোড হচ্ছে...</span>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {/* Books */}
          <div className="card-plain space-y-2.5">
            <h3 className="text-sm font-bold text-[#0B2A22] flex items-center gap-1.5">
              <BookOpen size={15} className="text-[#08543F]" />
              <span>বইসমূহ ({books.length})</span>
            </h3>
            {books.length === 0 ? (
              <p className="text-xs text-slate-500">কোনো পাবলিশড বই নেই।</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {books.map(book => (
                  <div
                    key={book.id}
                    className="p-2.5 rounded-xl border border-[#E8E3DA] bg-[#FCFBF8] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0B2A22] truncate">{book.title}</p>
                      <p className="text-[11px] text-slate-500">{book.chapterCount}টি অধ্যায়</p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(runningKey)}
                      onClick={() => void handleRunBook(book)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-[#E8E3DA] hover:border-[#08543F] text-xs font-bold text-[#08543F] inline-flex items-center gap-1 shrink-0 disabled:opacity-50 press"
                    >
                      <RefreshCw size={12} />
                      <span>চালান</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Articles & Legacy Story Chapters */}
          <div className="card-plain space-y-2.5">
            <h3 className="text-sm font-bold text-[#0B2A22] flex items-center gap-1.5">
              <FileText size={15} className="text-[#08543F]" />
              <span>আর্টিকেল ও স্টোরি ({articles.length})</span>
            </h3>
            {articles.length === 0 ? (
              <p className="text-xs text-slate-500">কোনো পাবলিশড আর্টিকেল নেই।</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {articles.map(art => (
                  <div
                    key={art.id}
                    className="p-2.5 rounded-xl border border-[#E8E3DA] bg-[#FCFBF8] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#0B2A22] truncate">{art.title}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {art.section || 'editorial'}
                        {art.subtitle ? ` · ${art.subtitle}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(runningKey)}
                      onClick={() => void handleRunArticle(art)}
                      className="px-3 py-1.5 rounded-lg bg-white border border-[#E8E3DA] hover:border-[#08543F] text-xs font-bold text-[#08543F] inline-flex items-center gap-1 shrink-0 disabled:opacity-50 press"
                    >
                      <RefreshCw size={12} />
                      <span>চালান</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
