import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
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
import { runDictionaryCleanup } from '../../lib/dictionaryCleanup'
import type { PublishedContentBlock } from '../../types/bookBlocks'

interface ArticleSummary {
  id: string
  title: string
  subtitle: string | null
  source: string | null
  section: string | null
  body_md: string
}

interface BookRow {
  id: string
  title: string
  author: string | null
}

interface StudioChapterRow {
  id: string
  book_id: string
  idx: number
  title: string
  published_blocks: PublishedContentBlock[]
}

interface BookChapterItem {
  id: string
  contentKey: string
  label: string
  loadText: () => string
}

interface UnifiedBookGroup {
  groupKey: string
  title: string
  subtitle: string | null
  chapters: BookChapterItem[]
}

function extractChapterOrder(label: string): number {
  const numMatch = label.match(/(?:chapter|part|ch\.?)\s*(\d+)/i) || label.match(/\b(\d+)\b/)
  if (numMatch) return parseInt(numMatch[1], 10)
  const romanMatch = label.match(/\b(X|IX|VIII|VII|VI|IV|V|III|II|I)\b/)
  if (romanMatch) {
    const map: Record<string, number> = {
      I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10,
    }
    return map[romanMatch[1]] ?? 999
  }
  return 999
}

export default function AdminGlossaryTab() {
  const [rawArticles, setRawArticles] = useState<ArticleSummary[]>([])
  const [studioBooks, setStudioBooks] = useState<BookRow[]>([])
  const [studioChapters, setStudioChapters] = useState<StudioChapterRow[]>([])
  const [expandedBookKey, setExpandedBookKey] = useState<string | null>(null)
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
          .select('id, title, subtitle, source, section, body_md')
          .eq('is_published', true)
          .order('published_at', { ascending: false }),
        supabase
          .from('books')
          .select('id, title, author')
          .eq('status', 'published')
          .order('created_at', { ascending: false }),
        supabase
          .from('book_chapters')
          .select('id, book_id, idx, title, published_blocks')
          .not('published_at', 'is', null)
          .order('idx', { ascending: true }),
      ])
      if (!active) return
      setRawArticles((artRes.data ?? []) as ArticleSummary[])
      setStudioBooks((bookRes.data ?? []) as BookRow[])
      setStudioChapters((chapRes.data ?? []) as StudioChapterRow[])
      setLoading(false)
    }
    void loadContent()
    return () => {
      active = false
      abortCtrlRef.current?.abort()
    }
  }, [])

  const { books, articles } = useMemo(() => {
    const groupedMap = new Map<string, ArticleSummary[]>()
    for (const art of rawArticles) {
      if (art.source) {
        const sec = (art.section || 'newspaper').toLowerCase()
        const k = `${sec}::${art.source}`
        const list = groupedMap.get(k) || []
        list.push(art)
        groupedMap.set(k, list)
      }
    }

    const storyBookBuckets = new Map<string, { title: string; items: ArticleSummary[] }>()
    const standaloneArticles: ArticleSummary[] = []

    for (const art of rawArticles) {
      const sec = (art.section || 'newspaper').toLowerCase()
      const k = art.source ? `${sec}::${art.source}` : ''
      const group = k ? groupedMap.get(k) || [art] : [art]
      const isBook =
        sec === 'story' ||
        (Boolean(art.source) && group.length > 1 && group.every(c => c.title.startsWith(`${c.source} — `)))

      if (isBook) {
        const bookName = (art.source || art.title).trim()
        const bucketKey = `story:${bookName.toLowerCase()}`
        const bucket = storyBookBuckets.get(bucketKey) || { title: bookName, items: [] }
        bucket.items.push(art)
        storyBookBuckets.set(bucketKey, bucket)
      } else {
        standaloneArticles.push(art)
      }
    }

    const unifiedBooks: UnifiedBookGroup[] = []

    for (const b of studioBooks) {
      const chs = studioChapters.filter(c => c.book_id === b.id)
      unifiedBooks.push({
        groupKey: `studio:${b.id}`,
        title: b.title,
        subtitle: b.author,
        chapters: chs.map(ch => ({
          id: ch.id,
          contentKey: `chapter:${ch.id}`,
          label: ch.title,
          loadText: () =>
            extractTextFromBookBlocks(
              ch.title,
              Array.isArray(ch.published_blocks) ? ch.published_blocks : [],
            ),
        })),
      })
    }

    for (const [bucketKey, bucket] of storyBookBuckets.entries()) {
      const sorted = [...bucket.items].sort((a, b) => {
        const la = a.subtitle || a.title
        const lb = b.subtitle || b.title
        return extractChapterOrder(la) - extractChapterOrder(lb) || la.localeCompare(lb)
      })
      unifiedBooks.push({
        groupKey: bucketKey,
        title: bucket.title,
        subtitle: null,
        chapters: sorted.map(art => ({
          id: art.id,
          contentKey: `article:${art.id}`,
          label: art.subtitle || art.title.replace(`${bucket.title} — `, '').trim() || art.title,
          loadText: () => `${art.title}\n${art.body_md}`,
        })),
      })
    }

    return { books: unifiedBooks, articles: standaloneArticles }
  }, [rawArticles, studioBooks, studioChapters])

  const isAborted = () => Boolean(abortCtrlRef.current?.signal.aborted)

  const handleStop = () => {
    setStopping(true)
    abortCtrlRef.current?.abort()
  }

  const runGlossaryItem = async (
    contentKey: string,
    label: string,
    text: string,
  ): Promise<{ savedGlossary: number; error: string | null }> => {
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
      error: isAborted() ? null : glossRes.error,
    }
  }

  const handleRunBook = async (book: UnifiedBookGroup) => {
    if (runningKey) return
    abortCtrlRef.current = new AbortController()
    setStopping(false)
    setRunningKey(book.groupKey)
    setErrorMsg(null)
    setDoneMsg(null)
    let totalSaved = 0
    try {
      for (let i = 0; i < book.chapters.length; i++) {
        if (isAborted()) break
        const ch = book.chapters[i]
        const text = ch.loadText()
        if (!text.trim()) continue
        const res = await runGlossaryItem(
          ch.contentKey,
          `${book.title} (${i + 1}/${book.chapters.length})`,
          text,
        )
        totalSaved += res.savedGlossary
        if (res.error) {
          setErrorMsg(res.error)
          if (/login|Admin|configured|Unauthorized/i.test(res.error)) {
            abortCtrlRef.current?.abort()
            break
          }
        }
      }
      setDoneMsg(
        isAborted()
          ? `থামানো হয়েছে — ${totalSaved}টি গ্লসারি এন্ট্রি সেভ হয়েছে।`
          : `"${book.title}" সম্পন্ন: +${totalSaved}টি গ্লসারি এন্ট্রি সেভ হয়েছে।`,
      )
    } finally {
      setRunningKey(null)
      setStopping(false)
      setStatusText(null)
    }
  }

  const handleRunChapter = async (bookTitle: string, ch: BookChapterItem) => {
    if (runningKey) return
    abortCtrlRef.current = new AbortController()
    setStopping(false)
    setRunningKey(`ch:${ch.id}`)
    setErrorMsg(null)
    setDoneMsg(null)
    try {
      const text = ch.loadText()
      const res = await runGlossaryItem(ch.contentKey, `${bookTitle} · ${ch.label}`, text)
      if (res.error) setErrorMsg(res.error)
      else if (isAborted()) {
        setDoneMsg(`থামানো হয়েছে — ${res.savedGlossary}টি গ্লসারি এন্ট্রি সেভ হয়েছে।`)
      } else {
        setDoneMsg(`"${bookTitle} — ${ch.label}" সম্পন্ন: +${res.savedGlossary}টি গ্লসারি এন্ট্রি।`)
      }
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
        for (let i = 0; i < book.chapters.length; i++) {
          if (isAborted()) break
          const ch = book.chapters[i]
          const text = ch.loadText()
          if (!text.trim()) continue
          const res = await runGlossaryItem(
            ch.contentKey,
            `${book.title} (${i + 1}/${book.chapters.length})`,
            text,
          )
          totalSaved += res.savedGlossary
          if (res.error) {
            setErrorMsg(res.error)
            if (/login|Admin|configured|Unauthorized/i.test(res.error)) {
              abortCtrlRef.current?.abort()
              break
            }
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
          if (/login|Admin|configured|Unauthorized/i.test(res.error)) {
            abortCtrlRef.current?.abort()
            break
          }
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

  const handleDictionaryCleanup = async (mode: 'suspicious' | 'all') => {
    if (runningKey) return
    abortCtrlRef.current = new AbortController()
    setStopping(false)
    setRunningKey(`cleanup:${mode}`)
    setErrorMsg(null)
    setDoneMsg(null)
    setStatusText('ডিকশনারি স্ক্যান হচ্ছে...')
    try {
      const res = await runDictionaryCleanup({
        mode,
        signal: abortCtrlRef.current.signal,
        onProgress: p => {
          if (p.flaggedRows === 0) {
            setStatusText(`স্ক্যান হয়েছে ${p.scannedRows}টি শব্দ...`)
          } else {
            setStatusText(
              `ডিকশনারি ক্লিনআপ: ${p.processedRows}/${p.flaggedRows} যাচাই · ${p.fixedRows}টি ঠিক হয়েছে`,
            )
          }
        },
      })
      if (res.error) setErrorMsg(res.error)
      else if (isAborted()) {
        setDoneMsg(`থামানো হয়েছে — ${res.fixedRows}টি ডিকশনারি শব্দ ঠিক করা হয়েছে।`)
      } else {
        setDoneMsg(
          `ডিকশনারি অডিট সম্পন্ন: ${res.scannedRows}টির মধ্যে ${res.flaggedRows}টি যাচাই হয়ে ${res.fixedRows}টি শব্দ ঠিক হয়েছে ✓`,
        )
      }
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

        <div className="pt-2 border-t border-[#EFECE4] flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-slate-600">
            <span className="font-bold text-[#0B2A22]">ধাপ ৩ · পুরোনো ডিকশনারি ক্লিনআপ:</span>{' '}
            ভুল অর্থ, ভুল POS বা অদ্ভুত synonym ঠিক করুন
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(runningKey)}
              onClick={() => void handleDictionaryCleanup('suspicious')}
              className="px-3 py-1.5 rounded-lg bg-white border border-[#E8E3DA] hover:border-[#08543F] text-xs font-bold text-[#08543F] disabled:opacity-50 press"
            >
              সন্দেহজনক শব্দ ঠিক করুন
            </button>
            <button
              type="button"
              disabled={Boolean(runningKey)}
              onClick={() => void handleDictionaryCleanup('all')}
              className="px-3 py-1.5 rounded-lg bg-amber-50 border border-amber-200 hover:border-amber-400 text-xs font-bold text-amber-900 disabled:opacity-50 press"
            >
              সব ডিকশনারি অডিট করুন
            </button>
          </div>
        </div>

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
          {/* Books (grouped with expandable chapter list) */}
          <div className="card-plain space-y-2.5">
            <h3 className="text-sm font-bold text-[#0B2A22] flex items-center gap-1.5">
              <BookOpen size={15} className="text-[#08543F]" />
              <span>বইসমূহ ({books.length})</span>
            </h3>
            {books.length === 0 ? (
              <p className="text-xs text-slate-500">কোনো পাবলিশড বই নেই।</p>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                {books.map(book => {
                  const isExpanded = expandedBookKey === book.groupKey
                  return (
                    <div
                      key={book.groupKey}
                      className="rounded-xl border border-[#E8E3DA] bg-[#FCFBF8] overflow-hidden"
                    >
                      <div className="p-2.5 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBookKey(prev => (prev === book.groupKey ? null : book.groupKey))
                          }
                          className="min-w-0 flex-1 flex items-center gap-2 text-left"
                        >
                          {isExpanded ? (
                            <ChevronDown size={15} className="text-[#08543F] shrink-0" />
                          ) : (
                            <ChevronRight size={15} className="text-slate-500 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#0B2A22] truncate">{book.title}</p>
                            <p className="text-[11px] text-slate-500">
                              {book.chapters.length}টি অধ্যায় · ক্লিক করে দেখুন
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(runningKey) || book.chapters.length === 0}
                          onClick={() => void handleRunBook(book)}
                          className="px-3 py-1.5 rounded-lg bg-white border border-[#E8E3DA] hover:border-[#08543F] text-xs font-bold text-[#08543F] inline-flex items-center gap-1 shrink-0 disabled:opacity-50 press"
                        >
                          <RefreshCw size={12} />
                          <span>পুরো বই</span>
                        </button>
                      </div>

                      {isExpanded && book.chapters.length > 0 && (
                        <div className="border-t border-[#E8E3DA] bg-white/70 divide-y divide-[#EFECE4]">
                          {book.chapters.map((ch, idx) => (
                            <div
                              key={ch.id}
                              className="px-3 py-2 flex items-center justify-between gap-2"
                            >
                              <span className="text-xs text-[#0B2A22] truncate">
                                <span className="text-slate-400 mr-1.5">{idx + 1}.</span>
                                {ch.label}
                              </span>
                              <button
                                type="button"
                                disabled={Boolean(runningKey)}
                                onClick={() => void handleRunChapter(book.title, ch)}
                                className="px-2.5 py-1 rounded-md bg-white border border-[#E8E3DA] hover:border-[#08543F] text-[11px] font-bold text-[#08543F] inline-flex items-center gap-1 shrink-0 disabled:opacity-50 press"
                              >
                                <RefreshCw size={11} />
                                <span>চালান</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Newspaper / Standalone Articles */}
          <div className="card-plain space-y-2.5">
            <h3 className="text-sm font-bold text-[#0B2A22] flex items-center gap-1.5">
              <FileText size={15} className="text-[#08543F]" />
              <span>পত্রিকা ও আর্টিকেল ({articles.length})</span>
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
