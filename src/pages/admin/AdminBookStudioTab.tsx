import {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
  type ChangeEvent,
  type MouseEvent,
} from 'react'
import { Link } from 'react-router-dom'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  Plus,
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Play,
  RotateCcw,
  Layers,
  ChevronLeft,
  ChevronRight,
  FileText,
  Sparkles,
  Image as ImageIcon,
  EyeOff,
  Square,
  ExternalLink,
  BookOpen,
  ShieldCheck,
  AlertTriangle,
  Zap,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { countWordsInBlocks } from '../../lib/bookBlockCompiler'
import {
  applyCroppedFigureToBlocks,
  uploadAndRecordFigureAsset,
} from '../../lib/bookFigureAssets'
import {
  estimateBodyFontSize,
  parsePdfPageLocally,
} from '../../lib/localPdfPageParser'
import {
  buildDraftChaptersFromPages,
  type ChapterHint,
} from '../../lib/bookPostProcessor'
import { cropPdfPageRegion } from '../../components/admin/PdfPageCanvasCropper'
import BookChapterReviewEditor from '../../components/admin/BookChapterReviewEditor'
import type {
  BookCategory,
  BookChapterRecord,
  BookLevel,
  BookPageRecord,
  BookPageStatus,
  BookRecord,
  DraftContentBlock,
} from '../../types/bookBlocks'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const THUMBS_PER_PAGE = 24
const LOCAL_PARSE_BATCH_SIZE = 10
const OCR_CHUNK_SIZE = 20
const OCR_COST_PER_PAGE_USD = 0.004

function toErrorDetail(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message
    if (typeof msg === 'string' && msg.trim()) return msg
  }
  return String(err)
}

type BookPageStatusRow = Pick<
  BookPageRecord,
  'book_id' | 'page' | 'status' | 'error' | 'updated_at'
>

interface StudioChapterEntry {
  chapter: BookChapterRecord
  draftBlocks: DraftContentBlock[]
  visibleCount: number
  quarantinedCount: number
  figureCount: number
  uncroppedFigureCount: number
}

interface ExistingChapterJoin {
  id: string
  book_id: string
  idx: number
  title: string
  start_page: number | null
  end_page: number | null
  published_blocks: BookChapterRecord['published_blocks']
  word_count: number
  published_at: string | null
  created_at: string
  draft: { blocks: DraftContentBlock[] } | Array<{ blocks: DraftContentBlock[] }> | null
}

function summarizeBlocks(blocks: DraftContentBlock[]): {
  visibleCount: number
  quarantinedCount: number
  figureCount: number
  uncroppedFigureCount: number
} {
  let visibleCount = 0
  let quarantinedCount = 0
  let figureCount = 0
  let uncroppedFigureCount = 0
  for (const b of blocks) {
    if (b.hidden) {
      quarantinedCount += 1
    } else {
      visibleCount += 1
      if (b.type === 'figure') {
        figureCount += 1
        if (!b.imageUrl) uncroppedFigureCount += 1
      }
    }
  }
  return { visibleCount, quarantinedCount, figureCount, uncroppedFigureCount }
}

function buildStudioEntry(
  chapter: BookChapterRecord,
  draftBlocks: DraftContentBlock[],
): StudioChapterEntry {
  return {
    chapter,
    draftBlocks,
    ...summarizeBlocks(draftBlocks),
  }
}

function parseChapterHints(raw: string): ChapterHint[] {
  const hints: ChapterHint[] = []
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const match = trimmed.match(/^(\d+)\s*[:\-–|]\s*(.+)$/)
    if (!match) continue
    const startPage = Number.parseInt(match[1], 10)
    const title = match[2].trim()
    if (Number.isFinite(startPage) && startPage >= 1 && title) {
      hints.push({ startPage, title })
    }
  }
  return hints
}

function groupErrorSpans(
  errorPages: number[],
  maxChunk = OCR_CHUNK_SIZE,
): Array<{ from: number; to: number }> {
  const sorted = Array.from(new Set(errorPages)).sort((a, b) => a - b)
  const spans: Array<{ from: number; to: number }> = []
  for (const p of sorted) {
    const prev = spans[spans.length - 1]
    if (prev && p === prev.to + 1 && prev.to - prev.from + 1 < maxChunk) {
      prev.to = p
    } else {
      spans.push({ from: p, to: p })
    }
  }
  return spans
}

async function extractInvokeError(data: unknown, error: unknown): Promise<string> {
  if (data && typeof data === 'object' && 'error' in data) {
    const val = (data as { error?: unknown }).error
    if (typeof val === 'string' && val.trim()) return val
  }
  if (error && typeof error === 'object' && 'context' in error) {
    const ctx = (error as { context?: unknown }).context
    if (ctx instanceof Response) {
      try {
        const json = (await ctx.clone().json()) as { error?: unknown }
        if (typeof json?.error === 'string' && json.error.trim()) {
          return json.error
        }
      } catch {
        // Ignore JSON parse errors on fallback response body
      }
    }
  }
  if (error instanceof Error) return error.message
  return 'OCR invocation failed'
}

function BookStatusBadge({ status }: { status: BookRecord['status'] }) {
  const map: Record<BookRecord['status'], { label: string; cls: string }> = {
    draft: { label: 'Draft', cls: 'bg-surface-2 text-ink-2 border-ink/10' },
    parsing: { label: 'Parsing OCR', cls: 'bg-gold-soft text-gold-ink border-gold/25' },
    review: { label: 'Ready for Review', cls: 'bg-brand-50 text-brand border-brand/20' },
    published: { label: 'Published', cls: 'bg-leaf-soft text-brand-900 border-brand/25' },
  }
  const meta = map[status]
  return (
    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${meta.cls}`}>
      {meta.label}
    </span>
  )
}

interface PdfPageThumbProps {
  pdfDoc: PDFDocumentProxy
  pageNumber: number
  isSelected: boolean
  isStart: boolean
  isEnd: boolean
  pageStatus?: BookPageStatus
  onPick: (pageNumber: number, shiftKey: boolean) => void
}

function PdfPageThumb({
  pdfDoc,
  pageNumber,
  isSelected,
  isStart,
  isEnd,
  pageStatus,
  onPick,
}: PdfPageThumbProps) {
  const containerRef = useRef<HTMLButtonElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [rendered, setRendered] = useState(false)
  const [shouldRender, setShouldRender] = useState(false)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldRender(true)
          observer.disconnect()
        }
      },
      { rootMargin: '140px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!shouldRender) return
    let cancelled = false

    async function drawThumbnail() {
      try {
        const page = await pdfDoc.getPage(pageNumber)
        if (cancelled) return
        const canvas = canvasRef.current
        if (!canvas) return
        const viewport = page.getViewport({ scale: 0.3 })
        canvas.width = Math.max(1, Math.floor(viewport.width))
        canvas.height = Math.max(1, Math.floor(viewport.height))
        await page.render({ canvas, viewport }).promise
        if (!cancelled) {
          setRendered(true)
        }
      } catch {
        // Ignore transient cancellation/cleanup errors during pagination switches
      }
    }

    drawThumbnail()
    return () => {
      cancelled = true
    }
  }, [pdfDoc, pageNumber, shouldRender])

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    onPick(pageNumber, e.shiftKey)
  }

  return (
    <button
      ref={containerRef}
      type="button"
      onClick={handleClick}
      className={`group relative rounded-xl p-1.5 border text-left transition-all press bg-surface ${
        isStart || isEnd
          ? 'border-brand ring-2 ring-brand/40 bg-brand-50/40'
          : isSelected
            ? 'border-brand/50 bg-brand-50/25'
            : 'border-ink/10 hover:border-brand/40'
      }`}
    >
      <div className="aspect-[3/4] w-full rounded-lg overflow-hidden bg-surface-2/60 flex items-center justify-center relative">
        <canvas
          ref={canvasRef}
          className={`max-w-full max-h-full object-contain transition-opacity ${
            rendered ? 'opacity-100' : 'opacity-0'
          }`}
        />
        {!rendered && (
          <span className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-ink-3 tabular-nums">
            {pageNumber}
          </span>
        )}
        {isStart && (
          <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-brand text-white text-[9px] font-bold">
            START
          </span>
        )}
        {isEnd && (
          <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-gold text-white text-[9px] font-bold">
            END
          </span>
        )}
        {pageStatus && (
          <span
            className={`absolute bottom-1 right-1 w-2.5 h-2.5 rounded-full border border-white ${
              pageStatus === 'done'
                ? 'bg-brand'
                : pageStatus === 'error'
                  ? 'bg-terra'
                  : pageStatus === 'processing'
                    ? 'bg-gold animate-pulse'
                    : 'bg-ink-3/40'
            }`}
            title={`OCR: ${pageStatus}`}
          />
        )}
      </div>
      <p className="mt-1 text-center text-[11px] font-semibold text-ink tabular-nums">
        p.{pageNumber}
      </p>
    </button>
  )
}

export default function AdminBookStudioTab() {
  const { user } = useAuth()

  const [books, setBooks] = useState<BookRecord[]>([])
  const [loadingBooks, setLoadingBooks] = useState(true)
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null)
  const [reviewingChapterId, setReviewingChapterId] = useState<string | null>(null)

  // New Book Drawer state
  const [showNewBookDrawer, setShowNewBookDrawer] = useState(false)
  const [creatingBook, setCreatingBook] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newAuthor, setNewAuthor] = useState('')
  const [newCategory, setNewCategory] = useState<BookCategory>('nonfiction')
  const [newLevel, setNewLevel] = useState<BookLevel>('bcs')
  const [newLicense, setNewLicense] = useState('Public Domain')
  const [newRightsNote, setNewRightsNote] = useState('')
  const [newPageOffset, setNewPageOffset] = useState(0)

  // Step 1: PDF upload & thumbnail state
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null)
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null)
  const loadedPdfBookIdRef = useRef<string | null>(null)
  const [loadingPdf, setLoadingPdf] = useState(false)
  const [uploadingPdf, setUploadingPdf] = useState(false)
  const [thumbBatchIdx, setThumbBatchIdx] = useState(0)
  const [pickTarget, setPickTarget] = useState<'start' | 'end'>('start')
  const [rangeStart, setRangeStart] = useState<number>(1)
  const [rangeEnd, setRangeEnd] = useState<number>(1)
  const [savingRange, setSavingRange] = useState(false)

  // Step 2: OCR / Local parser runner & live book_pages state
  const [pageRows, setPageRows] = useState<BookPageStatusRow[]>([])
  const [runningOcr, setRunningOcr] = useState(false)
  const [ocrProgressLabel, setOcrProgressLabel] = useState<string | null>(null)
  const [ocrCompletedChunks, setOcrCompletedChunks] = useState(0)
  const [ocrTotalChunks, setOcrTotalChunks] = useState(0)
  const [scannedPageCount, setScannedPageCount] = useState(0)
  const abortOcrRef = useRef(false)

  // Step 3 & Step 4: Draft chapter builder, batch figure cropper & book visibility
  const [chapterHintsText, setChapterHintsText] = useState('')
  const [buildingChapters, setBuildingChapters] = useState(false)
  const [studioChapters, setStudioChapters] = useState<StudioChapterEntry[]>([])
  const [autoCroppingAll, setAutoCroppingAll] = useState(false)
  const [togglingBookLive, setTogglingBookLive] = useState(false)

  // Status banner
  const [feedback, setFeedback] = useState<{
    ok: boolean
    msg: string
    detail?: string
  } | null>(null)

  const selectedBook = useMemo(
    () => books.find((b) => b.id === selectedBookId) ?? null,
    [books, selectedBookId],
  )
  const selectedSourcePath = selectedBook?.source_path ?? null
  const booksRef = useRef<BookRecord[]>([])

  useEffect(() => {
    booksRef.current = books
  }, [books])

  const replacePdfDoc = useCallback((nextDoc: PDFDocumentProxy | null) => {
    if (pdfDocRef.current && pdfDocRef.current !== nextDoc) {
      Promise.resolve(pdfDocRef.current.cleanup()).catch(() => {})
    }
    pdfDocRef.current = nextDoc
    setPdfDoc(nextDoc)
  }, [])

  useEffect(() => {
    return () => {
      if (pdfDocRef.current) {
        Promise.resolve(pdfDocRef.current.cleanup()).catch(() => {})
      }
      pdfDocRef.current = null
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    async function initBooks() {
      try {
        const { data, error } = await supabase
          .from('books')
          .select('*')
          .order('updated_at', { ascending: false })

        if (error) throw error
        if (cancelled) return
        const list = (data as BookRecord[] | null) ?? []
        setBooks(list)
        setSelectedBookId((prev) =>
          prev && list.some((b) => b.id === prev) ? prev : list[0]?.id ?? null,
        )
      } catch (err) {
        console.error('Error loading books:', err)
        if (!cancelled) {
          setFeedback({
            ok: false,
            msg: 'বইয়ের তালিকা লোড করা যায়নি।',
            detail: toErrorDetail(err),
          })
        }
      } finally {
        if (!cancelled) setLoadingBooks(false)
      }
    }
    initBooks()
    return () => {
      cancelled = true
    }
  }, [])

  const fetchBookPagesStatus = useCallback(async (bookId: string) => {
    const { data, error } = await supabase
      .from('book_pages')
      .select('book_id, page, status, error, updated_at')
      .eq('book_id', bookId)
      .order('page', { ascending: true })

    if (!error && data) {
      setPageRows(data as BookPageStatusRow[])
    }
  }, [])

  const fetchExistingChapterEntries = useCallback(async (bookId: string) => {
    const { data, error } = await supabase
      .from('book_chapters')
      .select(
        'id, book_id, idx, title, start_page, end_page, word_count, published_at, published_blocks, created_at, draft:book_chapter_drafts(blocks)',
      )
      .eq('book_id', bookId)
      .order('idx', { ascending: true })

    if (error || !data) {
      setStudioChapters([])
      return
    }

    const mapped: StudioChapterEntry[] = (data as ExistingChapterJoin[]).map((row) => {
      const draftObj = Array.isArray(row.draft) ? row.draft[0] : row.draft
      const blocks = Array.isArray(draftObj?.blocks) ? draftObj.blocks : []
      const chapterRecord: BookChapterRecord = {
        id: row.id,
        book_id: row.book_id,
        idx: row.idx,
        title: row.title,
        start_page: row.start_page,
        end_page: row.end_page,
        published_blocks: row.published_blocks,
        word_count: row.word_count,
        published_at: row.published_at,
        created_at: row.created_at,
      }
      return buildStudioEntry(chapterRecord, blocks)
    })
    setStudioChapters(mapped)
  }, [])

  // Sync range & book sub-data whenever selectedBookId or source_path changes
  useEffect(() => {
    if (!selectedBookId) return
    const targetBookId = selectedBookId
    let cancelled = false

    async function loadSelectedBookDetails() {
      const targetBook = booksRef.current.find((b) => b.id === targetBookId)
      setReviewingChapterId(null)
      setThumbBatchIdx(0)
      setPickTarget('start')
      setScannedPageCount(0)
      const maxP = Math.max(1, targetBook?.page_count ?? 1)
      const initStart = targetBook?.start_page ?? 1
      const initEnd = targetBook?.end_page ?? Math.min(maxP, initStart + 19)
      setRangeStart(initStart)
      setRangeEnd(Math.max(initStart, Math.min(maxP, initEnd)))

      await Promise.all([
        fetchBookPagesStatus(targetBookId),
        fetchExistingChapterEntries(targetBookId),
      ])

      if (cancelled) return

      if (!selectedSourcePath) {
        loadedPdfBookIdRef.current = null
        replacePdfDoc(null)
        return
      }

      if (loadedPdfBookIdRef.current === targetBookId && pdfDocRef.current) {
        return
      }

      setLoadingPdf(true)
      try {
        const { data: signedData, error: signedErr } = await supabase.storage
          .from('book-sources')
          .createSignedUrl(selectedSourcePath, 3600)

        if (signedErr || !signedData?.signedUrl) {
          throw new Error(signedErr?.message || 'Signed URL তৈরি করা যায়নি')
        }

        const doc = await pdfjsLib.getDocument({ url: signedData.signedUrl }).promise
        if (cancelled) {
          Promise.resolve(doc.cleanup()).catch(() => {})
          return
        }
        loadedPdfBookIdRef.current = targetBookId
        replacePdfDoc(doc)
        const docMax = doc.numPages
        setRangeEnd((prev) =>
          targetBook?.end_page
            ? Math.min(docMax, targetBook.end_page)
            : Math.min(docMax, Math.max(prev, 1)),
        )
      } catch (err) {
        if (!cancelled) {
          loadedPdfBookIdRef.current = null
          replacePdfDoc(null)
          console.error('PDF preview load error:', err)
        }
      } finally {
        if (!cancelled) setLoadingPdf(false)
      }
    }

    loadSelectedBookDetails()
    return () => {
      cancelled = true
    }
  }, [
    selectedBookId,
    selectedSourcePath,
    fetchBookPagesStatus,
    fetchExistingChapterEntries,
    replacePdfDoc,
  ])

  const handleCreateBook = async () => {
    if (!newTitle.trim()) {
      setFeedback({ ok: false, msg: 'বইয়ের শিরোনাম লিখুন।' })
      return
    }
    setCreatingBook(true)
    setFeedback(null)
    try {
      const { data, error } = await supabase
        .from('books')
        .insert({
          title: newTitle.trim(),
          author: newAuthor.trim() || null,
          category: newCategory,
          level: newLevel,
          license: newLicense.trim() || null,
          rights_note: newRightsNote.trim() || null,
          page_offset: Number.isFinite(newPageOffset) ? Math.trunc(newPageOffset) : 0,
          status: 'draft',
          created_by: user?.id ?? null,
        })
        .select('*')
        .single()

      if (error) throw error
      const created = data as BookRecord
      setBooks((prev) => [created, ...prev])
      setSelectedBookId(created.id)
      setShowNewBookDrawer(false)
      setNewTitle('')
      setNewAuthor('')
      setNewLicense('Public Domain')
      setNewRightsNote('')
      setNewPageOffset(0)
      setFeedback({ ok: true, msg: `"${created.title}" তৈরি হয়েছে। এবার PDF আপলোড করুন।` })
    } catch (err) {
      setFeedback({
        ok: false,
        msg: 'নতুন বই তৈরি করা যায়নি।',
        detail: toErrorDetail(err),
      })
    } finally {
      setCreatingBook(false)
    }
  }

  const handleUploadPdf = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || !selectedBook) return

    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setFeedback({ ok: false, msg: 'অনুগ্রহ করে শুধুমাত্র .pdf ফাইল সিলেক্ট করুন।' })
      return
    }

    setUploadingPdf(true)
    setFeedback(null)
    try {
      const arrayBuf = await file.arrayBuffer()
      const localDoc = await pdfjsLib.getDocument({ data: arrayBuf.slice(0) }).promise
      const pageCount = localDoc.numPages

      const storagePath = `${selectedBook.id}/source.pdf`
      const { error: uploadErr } = await supabase.storage
        .from('book-sources')
        .upload(storagePath, file, {
          upsert: true,
          contentType: 'application/pdf',
        })

      if (uploadErr) {
        Promise.resolve(localDoc.cleanup()).catch(() => {})
        throw uploadErr
      }

      const defaultEnd = Math.min(pageCount, 20)
      const nowIso = new Date().toISOString()
      const { data: updatedBook, error: updateErr } = await supabase
        .from('books')
        .update({
          source_path: storagePath,
          page_count: pageCount,
          start_page: selectedBook.start_page ?? 1,
          end_page: selectedBook.end_page ?? defaultEnd,
          updated_at: nowIso,
        })
        .eq('id', selectedBook.id)
        .select('*')
        .single()

      if (updateErr) throw updateErr

      loadedPdfBookIdRef.current = selectedBook.id
      replacePdfDoc(localDoc)
      setThumbBatchIdx(0)
      setRangeStart(selectedBook.start_page ?? 1)
      setRangeEnd(selectedBook.end_page ?? defaultEnd)
      setBooks((prev) =>
        prev.map((b) => (b.id === selectedBook.id ? (updatedBook as BookRecord) : b)),
      )
      setFeedback({
        ok: true,
        msg: `PDF আপলোড সম্পন্ন (${pageCount} পৃষ্ঠা)। থাম্বনেইল থেকে Start–End পেজ নির্বাচন করুন।`,
      })
    } catch (err) {
      setFeedback({
        ok: false,
        msg: 'PDF আপলোড ব্যর্থ হয়েছে।',
        detail: toErrorDetail(err),
      })
    } finally {
      setUploadingPdf(false)
    }
  }

  const totalPdfPages = pdfDoc?.numPages ?? selectedBook?.page_count ?? 0

  const handleThumbPick = (pageNum: number, shiftKey: boolean) => {
    if (shiftKey || pickTarget === 'end') {
      if (pageNum < rangeStart) {
        setRangeStart(pageNum)
        setRangeEnd(rangeStart)
      } else {
        setRangeEnd(pageNum)
      }
      if (!shiftKey) setPickTarget('start')
      return
    }

    setRangeStart(pageNum)
    if (pageNum > rangeEnd) {
      setRangeEnd(pageNum)
    }
    setPickTarget('end')
  }

  const normalizedRange = useMemo(() => {
    if (totalPdfPages <= 0) return { from: 0, to: 0, count: 0 }
    const from = Math.max(1, Math.min(rangeStart, totalPdfPages))
    const to = Math.max(from, Math.min(rangeEnd, totalPdfPages))
    return { from, to, count: to - from + 1 }
  }, [rangeStart, rangeEnd, totalPdfPages])

  const handleSaveRange = async () => {
    if (!selectedBook || normalizedRange.count <= 0) return
    setSavingRange(true)
    setFeedback(null)
    try {
      const { data, error } = await supabase
        .from('books')
        .update({
          start_page: normalizedRange.from,
          end_page: normalizedRange.to,
          updated_at: new Date().toISOString(),
        })
        .eq('id', selectedBook.id)
        .select('*')
        .single()

      if (error) throw error
      setBooks((prev) => prev.map((b) => (b.id === selectedBook.id ? (data as BookRecord) : b)))
      setFeedback({
        ok: true,
        msg: `রেঞ্জ সেভ হয়েছে: Page ${normalizedRange.from} – ${normalizedRange.to} (${normalizedRange.count} পৃষ্ঠা)।`,
      })
    } catch (err) {
      setFeedback({
        ok: false,
        msg: 'রেঞ্জ সেভ করা যায়নি।',
        detail: toErrorDetail(err),
      })
    } finally {
      setSavingRange(false)
    }
  }

  const runChunks = async (spans: Array<{ from: number; to: number }>, setParsingStatus: boolean) => {
    if (!selectedBook || spans.length === 0) return
    abortOcrRef.current = false
    setRunningOcr(true)
    setOcrCompletedChunks(0)
    setOcrTotalChunks(spans.length)
    setFeedback(null)

    try {
      if (setParsingStatus) {
        const { data: updated } = await supabase
          .from('books')
          .update({
            status: 'parsing',
            start_page: normalizedRange.from,
            end_page: normalizedRange.to,
            updated_at: new Date().toISOString(),
          })
          .eq('id', selectedBook.id)
          .select('*')
          .single()
        if (updated) {
          setBooks((prev) =>
            prev.map((b) => (b.id === selectedBook.id ? (updated as BookRecord) : b)),
          )
        }
      }

      let failedCount = 0
      for (let i = 0; i < spans.length; i++) {
        if (abortOcrRef.current) {
          setOcrProgressLabel('OCR রান থামানো হয়েছে।')
          break
        }

        const span = spans[i]
        setOcrProgressLabel(
          `Chunk ${i + 1}/${spans.length}: পৃষ্ঠা ${span.from}–${span.to} প্রসেস হচ্ছে...`,
        )

        const { data, error } = await supabase.functions.invoke('ingest-ocr', {
          body: {
            bookId: selectedBook.id,
            fromPage: span.from,
            toPage: span.to,
          },
        })

        const isOk = Boolean(data && typeof data === 'object' && (data as { ok?: boolean }).ok)
        if (error || !isOk) {
          failedCount += 1
          const errText = await extractInvokeError(data, error)
          setFeedback({
            ok: false,
            msg: `পৃষ্ঠা ${span.from}–${span.to}: ${errText}`,
          })
        }

        setOcrCompletedChunks(i + 1)
        await fetchBookPagesStatus(selectedBook.id)
      }

      if (!abortOcrRef.current && failedCount === 0) {
        setFeedback({
          ok: true,
          msg: 'সব নির্বাচিত পৃষ্ঠার OCR সম্পন্ন হয়েছে! এবার Step 3-এ Draft Chapters তৈরি করুন।',
        })
      }
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'OCR রান ব্যর্থ হয়েছে।',
      })
    } finally {
      setRunningOcr(false)
      setOcrProgressLabel(null)
    }
  }

  const handleRunLocalParse = async () => {
    if (!selectedBook || !pdfDoc || normalizedRange.count <= 0) return
    abortOcrRef.current = false
    setRunningOcr(true)
    setScannedPageCount(0)
    setFeedback(null)

    const batches: number[][] = []
    for (let p = normalizedRange.from; p <= normalizedRange.to; p += LOCAL_PARSE_BATCH_SIZE) {
      const end = Math.min(p + LOCAL_PARSE_BATCH_SIZE - 1, normalizedRange.to)
      const pagesInBatch: number[] = []
      for (let k = p; k <= end; k++) pagesInBatch.push(k)
      batches.push(pagesInBatch)
    }

    setOcrCompletedChunks(0)
    setOcrTotalChunks(batches.length)

    try {
      const nowInit = new Date().toISOString()
      const { data: updatedBook, error: bookUpdErr } = await supabase
        .from('books')
        .update({
          status: 'parsing',
          start_page: normalizedRange.from,
          end_page: normalizedRange.to,
          updated_at: nowInit,
        })
        .eq('id', selectedBook.id)
        .select('*')
        .single()

      if (bookUpdErr) throw bookUpdErr
      if (updatedBook) {
        setBooks((prev) =>
          prev.map((b) => (b.id === selectedBook.id ? (updatedBook as BookRecord) : b)),
        )
      }

      setOcrProgressLabel('ফন্ট সাইজ ও লেআউট বিশ্লেষণ হচ্ছে...')
      const bodyFontSizeHint = await estimateBodyFontSize(
        pdfDoc,
        normalizedRange.from,
        normalizedRange.to,
      )

      let lowTextPages = 0
      for (let i = 0; i < batches.length; i++) {
        if (abortOcrRef.current) {
          setOcrProgressLabel('লোকাল পার্সিং থামানো হয়েছে।')
          break
        }

        const batch = batches[i]
        setOcrProgressLabel(
          `Local Parse ${i + 1}/${batches.length}: পৃষ্ঠা ${batch[0]}–${batch[batch.length - 1]}...`,
        )

        const parsedRows: Array<{
          book_id: string
          page: number
          status: 'done'
          ocr: Record<string, unknown>
          error: null
          updated_at: string
        }> = []

        const batchNow = new Date().toISOString()
        for (const pNum of batch) {
          const { ocr, charCount } = await parsePdfPageLocally(
            pdfDoc,
            pNum,
            bodyFontSizeHint,
          )
          if (charCount < 25) lowTextPages += 1
          parsedRows.push({
            book_id: selectedBook.id,
            page: pNum,
            status: 'done',
            ocr,
            error: null,
            updated_at: batchNow,
          })
        }

        const { error: upsertErr } = await supabase
          .from('book_pages')
          .upsert(parsedRows, { onConflict: 'book_id,page' })

        if (upsertErr) throw upsertErr

        setOcrCompletedChunks(i + 1)
        await fetchBookPagesStatus(selectedBook.id)
      }

      setScannedPageCount(lowTextPages)
      if (!abortOcrRef.current) {
        setFeedback({
          ok: true,
          msg: `ফ্রি লোকাল পার্সিং সম্পন্ন (${normalizedRange.count} পৃষ্ঠা, ৳0)! এবার নিচে "Build / Rebuild Draft Chapters" চাপুন।`,
        })
      }
    } catch (err) {
      setFeedback({
        ok: false,
        msg: 'লোকাল PDF পার্সিং সেভ করতে সমস্যা হয়েছে।',
        detail: toErrorDetail(err),
      })
    } finally {
      setRunningOcr(false)
      setOcrProgressLabel(null)
    }
  }

  const handleRunRangeOcr = async () => {
    if (!selectedBook || !selectedBook.source_path || normalizedRange.count <= 0) return
    const spans: Array<{ from: number; to: number }> = []
    for (let p = normalizedRange.from; p <= normalizedRange.to; p += OCR_CHUNK_SIZE) {
      spans.push({ from: p, to: Math.min(p + OCR_CHUNK_SIZE - 1, normalizedRange.to) })
    }
    await runChunks(spans, true)
  }

  const errorPagesList = useMemo(
    () => pageRows.filter((r) => r.status === 'error'),
    [pageRows],
  )

  const handleRetryFailedOcr = async () => {
    if (errorPagesList.length === 0) return
    const spans = groupErrorSpans(errorPagesList.map((r) => r.page), OCR_CHUNK_SIZE)
    await runChunks(spans, false)
  }

  const pageStatusMap = useMemo(() => {
    const map = new Map<number, BookPageStatus>()
    for (const row of pageRows) {
      map.set(row.page, row.status)
    }
    return map
  }, [pageRows])

  const ocrCounts = useMemo(() => {
    let done = 0
    let processing = 0
    let error = 0
    for (const row of pageRows) {
      if (row.status === 'done') done += 1
      else if (row.status === 'processing') processing += 1
      else if (row.status === 'error') error += 1
    }
    const targetTotal = Math.max(normalizedRange.count, pageRows.length)
    const pending = Math.max(0, targetTotal - done - processing - error)
    return { done, processing, error, pending, total: targetTotal }
  }, [pageRows, normalizedRange.count])

  const handleBuildDraftChapters = async () => {
    if (!selectedBook) return
    setBuildingChapters(true)
    setFeedback(null)
    try {
      let query = supabase
        .from('book_pages')
        .select('book_id, page, status, ocr, error, updated_at')
        .eq('book_id', selectedBook.id)
        .eq('status', 'done')
        .order('page', { ascending: true })

      if (normalizedRange.count > 0) {
        query = query
          .gte('page', normalizedRange.from)
          .lte('page', normalizedRange.to)
      }

      const { data: rawDonePages, error: pagesErr } = await query

      if (pagesErr) throw pagesErr
      const donePages = (rawDonePages as BookPageRecord[] | null) ?? []
      if (donePages.length === 0) {
        setFeedback({
          ok: false,
          msg: 'নির্বাচিত রেঞ্জে কোনো Done OCR পেজ পাওয়া যায়নি। আগে Step 2 থেকে OCR চালান।',
        })
        return
      }

      const hints = parseChapterHints(chapterHintsText)
      const builtChapters = buildDraftChaptersFromPages(donePages, {
        chapterHints: hints.length > 0 ? hints : undefined,
      })

      if (builtChapters.length === 0) {
        setFeedback({ ok: false, msg: 'OCR ডেটা থেকে কোনো অধ্যায় তৈরি করা যায়নি।' })
        return
      }

      const nowIso = new Date().toISOString()

      // Upsert chapters cleanly without overwriting existing `published_blocks`
      const { data: upsertedChapters, error: chapErr } = await supabase
        .from('book_chapters')
        .upsert(
          builtChapters.map((ch) => ({
            book_id: selectedBook.id,
            idx: ch.idx,
            title: ch.title,
            start_page: ch.startPage,
            end_page: ch.endPage,
            word_count: countWordsInBlocks(ch.blocks),
          })),
          { onConflict: 'book_id,idx' },
        )
        .select('*')

      if (chapErr || !upsertedChapters) {
        throw chapErr || new Error('book_chapters সেভ করা যায়নি')
      }

      const chapterRecordByIdx = new Map<number, BookChapterRecord>()
      for (const row of upsertedChapters as BookChapterRecord[]) {
        chapterRecordByIdx.set(row.idx, row)
      }

      const draftRows = builtChapters
        .map((ch) => {
          const rec = chapterRecordByIdx.get(ch.idx)
          if (!rec) return null
          return {
            chapter_id: rec.id,
            blocks: ch.blocks,
            updated_at: nowIso,
          }
        })
        .filter((r): r is NonNullable<typeof r> => r !== null)

      if (draftRows.length > 0) {
        const { error: draftErr } = await supabase
          .from('book_chapter_drafts')
          .upsert(draftRows, { onConflict: 'chapter_id' })

        if (draftErr) throw draftErr
      }

      // Prune stale unpublished draft chapters beyond new idx count
      await supabase
        .from('book_chapters')
        .delete()
        .eq('book_id', selectedBook.id)
        .gt('idx', builtChapters.length)
        .is('published_at', null)

      const nextStatus: BookRecord['status'] =
        selectedBook.status === 'published' ? 'published' : 'review'

      const { data: updatedBook } = await supabase
        .from('books')
        .update({ status: nextStatus, updated_at: nowIso })
        .eq('id', selectedBook.id)
        .select('*')
        .single()

      if (updatedBook) {
        setBooks((prev) =>
          prev.map((b) => (b.id === selectedBook.id ? (updatedBook as BookRecord) : b)),
        )
      }

      const entries: StudioChapterEntry[] = builtChapters
        .map((ch) => {
          const rec = chapterRecordByIdx.get(ch.idx)
          return rec ? buildStudioEntry(rec, ch.blocks) : null
        })
        .filter((item): item is StudioChapterEntry => item !== null)
      setStudioChapters(entries)

      setFeedback({
        ok: true,
        msg: `${builtChapters.length}টি চ্যাপ্টার ড্রাফট তৈরি ও সেভ হয়েছে! নিচে "Review & Publish" দিয়ে সম্পাদনা ও প্রকাশ করুন।`,
      })
    } catch (err) {
      setFeedback({
        ok: false,
        msg: 'চ্যাপ্টার ড্রাফট তৈরি ব্যর্থ হয়েছে।',
        detail: toErrorDetail(err),
      })
    } finally {
      setBuildingChapters(false)
    }
  }

  const totalUncroppedFigures = useMemo(
    () => studioChapters.reduce((sum, ch) => sum + ch.uncroppedFigureCount, 0),
    [studioChapters],
  )

  const publishedChapterCount = useMemo(
    () => studioChapters.filter((ch) => Boolean(ch.chapter.published_at)).length,
    [studioChapters],
  )

  const handleAutoCropAllFigures = async () => {
    if (!selectedBook || !pdfDoc || totalUncroppedFigures === 0) return
    setAutoCroppingAll(true)
    setFeedback(null)
    let croppedTotal = 0
    let quarantinedTotal = 0

    try {
      const updatedEntries: StudioChapterEntry[] = []

      for (const entry of studioChapters) {
        if (entry.uncroppedFigureCount === 0) {
          updatedEntries.push(entry)
          continue
        }

        let nextBlocks = [...entry.draftBlocks]
        let modified = false

        for (let idx = 0; idx < nextBlocks.length; idx++) {
          const b = nextBlocks[idx]
          if (b.hidden || b.type !== 'figure' || b.imageUrl || !b.src?.bbox) {
            continue
          }

          const { page, bbox } = b.src
          const { blob, width, height } = await cropPdfPageRegion(pdfDoc, page, bbox, 2.5)
          const publicUrl = await uploadAndRecordFigureAsset({
            bookId: selectedBook.id,
            chapterId: entry.chapter.id,
            page,
            blob,
            width,
            height,
            bbox,
            suffix: String(croppedTotal),
          })

          const applied = applyCroppedFigureToBlocks({
            blocks: nextBlocks,
            targetFigureId: b.id,
            imageUrl: publicUrl,
            width,
            height,
            page,
            bbox,
          })
          nextBlocks = applied.blocks
          quarantinedTotal += applied.quarantinedCount
          croppedTotal += 1
          modified = true
        }

        if (modified) {
          const { error: saveErr } = await supabase
            .from('book_chapter_drafts')
            .upsert(
              {
                chapter_id: entry.chapter.id,
                blocks: nextBlocks,
                updated_at: new Date().toISOString(),
              },
              { onConflict: 'chapter_id' },
            )
          if (saveErr) throw saveErr
        }

        updatedEntries.push(buildStudioEntry(entry.chapter, nextBlocks))
      }

      setStudioChapters(updatedEntries)
      setFeedback({
        ok: true,
        msg: `${croppedTotal}টি ফিগার ২.৫× রেজুলেশনে ক্রপ হয়েছে এবং ${quarantinedTotal}টি ওভারল্যাপিং লেবেল কোয়ারেন্টাইন করা হয়েছে!`,
      })
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Auto-crop ব্যর্থ হয়েছে।',
      })
    } finally {
      setAutoCroppingAll(false)
    }
  }

  const handleConfirmRightsFromHeader = async (checked: boolean) => {
    if (!selectedBook || !checked || selectedBook.rights_confirmed) return
    try {
      const { data, error } = await supabase
        .from('books')
        .update({
          rights_confirmed: true,
          updated_at: new Date().toISOString(),
        })
        .eq('id', selectedBook.id)
        .select('*')
        .single()

      if (error) throw error
      if (data) {
        setBooks((prev) =>
          prev.map((b) => (b.id === selectedBook.id ? (data as BookRecord) : b)),
        )
      }
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Rights আপডেট করা যায়নি।',
      })
    }
  }

  const handleToggleBookLive = async () => {
    if (!selectedBook) return
    const nextPublished = selectedBook.status !== 'published'
    if (nextPublished) {
      if (!selectedBook.rights_confirmed) {
        setFeedback({
          ok: false,
          msg: 'বই লাইভ করার আগে নিচের Rights Confirmation চেকবক্সে টিক দিন।',
        })
        return
      }
      if (publishedChapterCount === 0) {
        setFeedback({
          ok: false,
          msg: 'বই লাইভ করার আগে কমপক্ষে ১টি অধ্যায় Review & Publish করুন।',
        })
        return
      }
    }

    setTogglingBookLive(true)
    setFeedback(null)
    try {
      const nowIso = new Date().toISOString()
      const { data, error } = await supabase
        .from('books')
        .update({
          status: nextPublished ? 'published' : 'review',
          published_at: nextPublished ? selectedBook.published_at || nowIso : null,
          updated_at: nowIso,
        })
        .eq('id', selectedBook.id)
        .select('*')
        .single()

      if (error) throw error
      if (data) {
        setBooks((prev) =>
          prev.map((b) => (b.id === selectedBook.id ? (data as BookRecord) : b)),
        )
      }
      setFeedback({
        ok: true,
        msg: nextPublished
          ? `"${selectedBook.title}" এখন পাঠাগারে লাইভ হয়েছে!`
          : `"${selectedBook.title}" Unpublish করে Draft/Review মোডে নেওয়া হয়েছে।`,
      })
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'বইয়ের স্ট্যাটাস পরিবর্তন করা যায়নি।',
      })
    } finally {
      setTogglingBookLive(false)
    }
  }

  const reviewingEntry = useMemo(
    () =>
      reviewingChapterId
        ? studioChapters.find((entry) => entry.chapter.id === reviewingChapterId) ?? null
        : null,
    [studioChapters, reviewingChapterId],
  )

  const totalBatches = Math.max(1, Math.ceil(totalPdfPages / THUMBS_PER_PAGE))
  const safeBatchIdx = Math.min(thumbBatchIdx, totalBatches - 1)
  const batchStartPage = safeBatchIdx * THUMBS_PER_PAGE + 1
  const batchEndPage = Math.min(totalPdfPages, batchStartPage + THUMBS_PER_PAGE - 1)
  const visibleBatchPages = useMemo(() => {
    if (!pdfDoc || totalPdfPages <= 0) return []
    const arr: number[] = []
    for (let p = batchStartPage; p <= batchEndPage; p++) {
      arr.push(p)
    }
    return arr
  }, [pdfDoc, totalPdfPages, batchStartPage, batchEndPage])

  if (selectedBook && reviewingEntry) {
    return (
      <BookChapterReviewEditor
        key={reviewingEntry.chapter.id}
        book={selectedBook}
        chapter={reviewingEntry.chapter}
        initialBlocks={reviewingEntry.draftBlocks}
        pdfDoc={pdfDoc}
        loadingPdf={loadingPdf}
        publishedChapterCount={publishedChapterCount}
        onBack={() => setReviewingChapterId(null)}
        onChapterUpdated={(updatedChapter, latestDraftBlocks) => {
          setStudioChapters((prev) =>
            prev.map((entry) =>
              entry.chapter.id === updatedChapter.id
                ? buildStudioEntry(updatedChapter, latestDraftBlocks)
                : entry,
            ),
          )
        }}
        onBookUpdated={(updatedBook) => {
          setBooks((prev) =>
            prev.map((b) => (b.id === updatedBook.id ? updatedBook : b)),
          )
        }}
      />
    )
  }

  return (
    <div className="space-y-4">
      {/* ── Book Selector & New Book Header ─────────────────────────────── */}
      <div className="bg-surface border border-ink/10 rounded-card p-4 sm:p-5 space-y-4 shadow-e1">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div>
            <h2 className="font-serif text-xl font-semibold text-ink">
              Book Studio (OCR & Review Pipeline)
            </h2>
            <p className="text-xs text-ink-3 mt-0.5">
              প্রাইভেট PDF থেকে Mistral OCR চালিয়ে ব্লক রিভিউ, ডায়াগ্রাম ক্রপ ও পাবলিশ করুন।
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewBookDrawer((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-brand text-white text-xs font-semibold press"
          >
            <Plus size={14} />
            <span>{showNewBookDrawer ? 'বন্ধ করুন' : 'নতুন বই (New Book)'}</span>
          </button>
        </div>

        {/* New Book Drawer */}
        {showNewBookDrawer && (
          <div className="p-4 rounded-card bg-surface-2/60 border border-ink/10 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-2">
              নতুন বইয়ের তথ্য দিন
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="বইয়ের নাম (Title) *"
                className="px-3 py-2 rounded-xl border border-ink/15 bg-surface text-xs text-ink focus:outline-none focus:border-brand"
              />
              <input
                type="text"
                value={newAuthor}
                onChange={(e) => setNewAuthor(e.target.value)}
                placeholder="লেখকের নাম (Author)"
                className="px-3 py-2 rounded-xl border border-ink/15 bg-surface text-xs text-ink focus:outline-none focus:border-brand"
              />
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as BookCategory)}
                className="px-3 py-2 rounded-xl border border-ink/15 bg-surface text-xs text-ink focus:outline-none focus:border-brand"
              >
                <option value="nonfiction">Nonfiction</option>
                <option value="ielts">IELTS</option>
                <option value="bcs">BCS</option>
                <option value="story">Story</option>
              </select>
              <select
                value={newLevel}
                onChange={(e) => setNewLevel(e.target.value as BookLevel)}
                className="px-3 py-2 rounded-xl border border-ink/15 bg-surface text-xs text-ink focus:outline-none focus:border-brand"
              >
                <option value="easy">Easy</option>
                <option value="bcs">BCS</option>
                <option value="advanced">Advanced</option>
              </select>
              <input
                type="text"
                value={newLicense}
                onChange={(e) => setNewLicense(e.target.value)}
                placeholder="License (e.g. Public Domain / CC-BY)"
                className="px-3 py-2 rounded-xl border border-ink/15 bg-surface text-xs text-ink focus:outline-none focus:border-brand"
              />
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-ink-3 block">
                  Page Offset (সাধারণত 0)
                </label>
                <input
                  type="number"
                  value={newPageOffset}
                  onChange={(e) => setNewPageOffset(Number.parseInt(e.target.value || '0', 10) || 0)}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-xl border border-ink/15 bg-surface text-xs text-ink tabular-nums focus:outline-none focus:border-brand"
                />
              </div>
            </div>
            <input
              type="text"
              value={newRightsNote}
              onChange={(e) => setNewRightsNote(e.target.value)}
              placeholder="Rights / Source note (ঐচ্ছিক)"
              className="w-full px-3 py-2 rounded-xl border border-ink/15 bg-surface text-xs text-ink focus:outline-none focus:border-brand"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleCreateBook}
                disabled={creatingBook}
                className="px-4 py-2 rounded-full bg-brand text-white text-xs font-semibold inline-flex items-center gap-1.5 press disabled:opacity-60"
              >
                {creatingBook && <Loader2 size={14} className="animate-spin" />}
                <span>বই তৈরি করুন</span>
              </button>
            </div>
          </div>
        )}

        {/* Books Selector List */}
        {loadingBooks ? (
          <div className="py-6 flex items-center justify-center text-xs text-ink-3 gap-2">
            <Loader2 size={16} className="animate-spin text-brand" />
            <span>বইয়ের তালিকা লোড হচ্ছে...</span>
          </div>
        ) : books.length === 0 ? (
          <div className="p-4 rounded-xl bg-surface-2/50 border border-ink/10 text-center text-xs text-ink-3">
            এখনও কোনো Book Studio বই নেই। ওপরের "নতুন বই" বাটনে ক্লিক করে শুরু করুন।
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {books.map((b) => {
              const isSelected = b.id === selectedBookId
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => {
                    setSelectedBookId(b.id)
                    setFeedback(null)
                  }}
                  className={`p-3 rounded-xl border text-left transition-all press space-y-1.5 ${
                    isSelected
                      ? 'border-brand bg-brand-50/60 shadow-e1'
                      : 'border-ink/10 bg-surface hover:border-brand/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-serif text-sm font-semibold text-ink line-clamp-1">
                      {b.title}
                    </p>
                    <BookStatusBadge status={b.status} />
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-ink-3 tabular-nums">
                    <span>{b.page_count ? `${b.page_count} পৃষ্ঠা` : 'PDF নেই'}</span>
                    {b.start_page && b.end_page && (
                      <span>
                        · রেঞ্জ {b.start_page}–{b.end_page}
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        )}

        {/* Selected Book Publish Live / Rights Controls */}
        {selectedBook && (
          <div className="pt-3 border-t border-ink/10 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {selectedBook.rights_confirmed ? (
                <span className="inline-flex items-center gap-1 text-brand font-semibold">
                  <ShieldCheck size={14} />
                  <span>Rights confirmed</span>
                </span>
              ) : (
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-gold-soft/70 border border-gold/30 text-ink font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={false}
                    onChange={(e) => handleConfirmRightsFromHeader(e.target.checked)}
                    className="rounded border-ink/30 text-brand"
                  />
                  <span>Publish rights confirmed</span>
                </label>
              )}

              {(selectedBook.status === 'published' || publishedChapterCount > 0) && (
                <Link
                  to={`/book/${selectedBook.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-leaf-soft text-brand-900 border border-brand/20 font-semibold press"
                >
                  <span>Open Reader</span>
                  <ExternalLink size={12} />
                </Link>
              )}
            </div>

            <button
              type="button"
              onClick={handleToggleBookLive}
              disabled={
                togglingBookLive ||
                (selectedBook.status !== 'published' &&
                  (!selectedBook.rights_confirmed || publishedChapterCount === 0))
              }
              title={
                selectedBook.status !== 'published' &&
                (!selectedBook.rights_confirmed || publishedChapterCount === 0)
                  ? 'Rights confirm করুন এবং কমপক্ষে ১টি অধ্যায় পাবলিশ করুন'
                  : undefined
              }
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border font-semibold press disabled:opacity-45 ${
                selectedBook.status === 'published'
                  ? 'bg-terra-soft border-terra/30 text-terra'
                  : 'bg-brand text-white border-brand shadow-e1'
              }`}
            >
              {togglingBookLive ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <BookOpen size={13} />
              )}
              <span>
                {selectedBook.status === 'published'
                  ? 'Unpublish to Draft'
                  : 'Publish Book Live'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-card border text-xs font-semibold flex items-start gap-2 ${
            feedback.ok
              ? 'bg-brand-50 border-brand/25 text-brand'
              : 'bg-terra-soft border-terra/25 text-terra'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
          ) : (
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
          )}
          <div className="min-w-0 flex-1">
            <span>{feedback.msg}</span>
            {feedback.detail && (
              <code className="block text-[11px] font-mono opacity-80 mt-1 break-all font-normal">
                {feedback.detail}
              </code>
            )}
          </div>
        </div>
      )}

      {selectedBook && (
        <>
          {/* ── STEP 1: PDF Upload & Thumbnail Range Picker ───────────────── */}
          <section className="bg-surface border border-ink/10 rounded-card p-4 sm:p-5 space-y-4 shadow-e1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-brand">
                  Step 1 · PDF Upload & Range Picker
                </span>
                <h3 className="font-serif text-lg font-semibold text-ink">
                  {selectedBook.title}
                </h3>
              </div>

              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-surface-2 hover:bg-brand-50 border border-ink/15 text-xs font-semibold text-ink cursor-pointer press">
                {uploadingPdf ? (
                  <Loader2 size={14} className="animate-spin text-brand" />
                ) : (
                  <Upload size={14} className="text-brand" />
                )}
                <span>
                  {uploadingPdf
                    ? 'আপলোড হচ্ছে...'
                    : selectedBook.source_path
                      ? 'নতুন PDF আপলোড'
                      : '.PDF আপলোড করুন'}
                </span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  onChange={handleUploadPdf}
                  disabled={uploadingPdf}
                  className="hidden"
                />
              </label>
            </div>

            {loadingPdf && (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-ink-3">
                <Loader2 size={16} className="animate-spin text-brand" />
                <span>PDF থাম্বনেইল লোড হচ্ছে...</span>
              </div>
            )}

            {!loadingPdf && totalPdfPages > 0 && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-surface-2/60 border border-ink/10">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-ink-3 mr-1">
                      ট্যাপ মোড:
                    </span>
                    <button
                      type="button"
                      onClick={() => setPickTarget('start')}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border press ${
                        pickTarget === 'start'
                          ? 'bg-brand text-white border-brand'
                          : 'bg-surface text-ink-2 border-ink/15'
                      }`}
                    >
                      Select Start
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickTarget('end')}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border press ${
                        pickTarget === 'end'
                          ? 'bg-gold text-white border-gold'
                          : 'bg-surface text-ink-2 border-ink/15'
                      }`}
                    >
                      Select End
                    </button>
                    <span className="hidden sm:inline text-[11px] text-ink-3 ml-1">
                      (অথবা Click = Start, Shift+Click = End)
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs">
                    <label className="flex items-center gap-1 text-ink-2">
                      <span>Start</span>
                      <input
                        type="number"
                        min={1}
                        max={totalPdfPages}
                        value={normalizedRange.from}
                        onChange={(e) => {
                          const v = Number.parseInt(e.target.value || '1', 10) || 1
                          setRangeStart(Math.max(1, Math.min(totalPdfPages, v)))
                        }}
                        className="w-16 px-2 py-1 rounded-lg border border-ink/15 bg-surface text-ink tabular-nums text-xs"
                      />
                    </label>
                    <label className="flex items-center gap-1 text-ink-2">
                      <span>End</span>
                      <input
                        type="number"
                        min={1}
                        max={totalPdfPages}
                        value={normalizedRange.to}
                        onChange={(e) => {
                          const v = Number.parseInt(e.target.value || '1', 10) || 1
                          setRangeEnd(Math.max(1, Math.min(totalPdfPages, v)))
                        }}
                        className="w-16 px-2 py-1 rounded-lg border border-ink/15 bg-surface text-ink tabular-nums text-xs"
                      />
                    </label>
                  </div>
                </div>

                {pdfDoc && visibleBatchPages.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-ink-2 tabular-nums">
                        পৃষ্ঠা {batchStartPage}–{batchEndPage} (মোট {totalPdfPages} পৃষ্ঠা)
                      </span>
                      {totalBatches > 1 && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setThumbBatchIdx((idx) => Math.max(0, idx - 1))}
                            disabled={safeBatchIdx === 0}
                            className="p-1.5 rounded-lg border border-ink/15 bg-surface disabled:opacity-40 press"
                            aria-label="Previous thumbnails"
                          >
                            <ChevronLeft size={14} />
                          </button>
                          <span className="text-[11px] font-semibold text-ink-2 tabular-nums px-1">
                            {safeBatchIdx + 1}/{totalBatches}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setThumbBatchIdx((idx) => Math.min(totalBatches - 1, idx + 1))
                            }
                            disabled={safeBatchIdx >= totalBatches - 1}
                            className="p-1.5 rounded-lg border border-ink/15 bg-surface disabled:opacity-40 press"
                            aria-label="Next thumbnails"
                          >
                            <ChevronRight size={14} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                      {visibleBatchPages.map((pNum) => (
                        <PdfPageThumb
                          key={`${selectedBook.id}-${pNum}`}
                          pdfDoc={pdfDoc}
                          pageNumber={pNum}
                          isSelected={
                            pNum >= normalizedRange.from && pNum <= normalizedRange.to
                          }
                          isStart={pNum === normalizedRange.from}
                          isEnd={pNum === normalizedRange.to}
                          pageStatus={pageStatusMap.get(pNum)}
                          onPick={handleThumbPick}
                        />
                      ))}
                    </div>
                  </div>
                )}

                <div className="p-3.5 rounded-xl bg-brand-50 border border-brand/20 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-brand tabular-nums">
                        Selected: Page {normalizedRange.from} – {normalizedRange.to} (
                        {normalizedRange.count} pages) · Local Parse: ফ্রি (৳0)
                      </p>
                      <p className="text-[11px] text-ink-3 tabular-nums mt-0.5">
                        স্ক্যান করা ছবির PDF-এর জন্য Mistral OCR (~$
                        {(normalizedRange.count * OCR_COST_PER_PAGE_USD).toFixed(2)}) ব্যবহার করতে পারেন।
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleSaveRange}
                      disabled={savingRange || runningOcr}
                      className="px-3.5 py-2 rounded-full bg-surface border border-brand/30 text-xs font-semibold text-brand press disabled:opacity-50"
                    >
                      {savingRange ? 'Saving...' : 'Save Range'}
                    </button>
                    <button
                      type="button"
                      onClick={handleRunLocalParse}
                      disabled={runningOcr || !pdfDoc || normalizedRange.count <= 0}
                      className="px-4 py-2 rounded-full bg-brand text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-e1 press disabled:opacity-50"
                    >
                      {runningOcr ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Zap size={14} />
                      )}
                      <span>ফ্রি লোকাল পার্স করুন (৳0)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleRunRangeOcr}
                      disabled={runningOcr || !selectedBook.source_path}
                      className="px-3.5 py-2 rounded-full bg-surface border border-ink/20 text-ink text-xs font-semibold inline-flex items-center gap-1.5 hover:border-brand/40 press disabled:opacity-50"
                    >
                      <Play size={13} />
                      <span>Mistral OCR (Scanned PDF)</span>
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>

          {/* ── STEP 2: Chunked OCR Runner Status ────────────────────────── */}
          <section className="bg-surface border border-ink/10 rounded-card p-4 sm:p-5 space-y-3.5 shadow-e1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-brand">
                  Step 2 · Chunked OCR Runner (20 pages/chunk)
                </span>
                <h3 className="font-serif text-base font-semibold text-ink">
                  OCR প্রসেসিং ও পেজ স্ট্যাটাস
                </h3>
              </div>

              <div className="flex items-center gap-2">
                {runningOcr && (
                  <button
                    type="button"
                    onClick={() => {
                      abortOcrRef.current = true
                    }}
                    className="px-3 py-1.5 rounded-full bg-terra-soft border border-terra/30 text-terra text-xs font-semibold inline-flex items-center gap-1 press"
                  >
                    <Square size={12} />
                    <span>Stop</span>
                  </button>
                )}

                {errorPagesList.length > 0 && (
                  <button
                    type="button"
                    onClick={handleRetryFailedOcr}
                    disabled={runningOcr}
                    className="px-3.5 py-1.5 rounded-full bg-gold-soft border border-gold/30 text-gold-ink text-xs font-semibold inline-flex items-center gap-1.5 press disabled:opacity-50"
                  >
                    <RotateCcw size={13} />
                    <span>Retry Failed Pages ({errorPagesList.length})</span>
                  </button>
                )}
              </div>
            </div>

            {runningOcr && ocrTotalChunks > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-brand tabular-nums">
                  <span>{ocrProgressLabel || 'OCR চলছে...'}</span>
                  <span>
                    {ocrCompletedChunks}/{ocrTotalChunks} chunks
                  </span>
                </div>
                <div className="h-2 rounded-full bg-brand-100 overflow-hidden">
                  <div
                    className="h-full bg-brand transition-all duration-300"
                    style={{
                      width: `${Math.round((ocrCompletedChunks / ocrTotalChunks) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
              <div className="p-2.5 rounded-xl bg-brand-50 border border-brand/20">
                <span className="text-[11px] text-ink-3 block">Done</span>
                <span className="text-base font-bold text-brand">{ocrCounts.done}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-gold-soft border border-gold/25">
                <span className="text-[11px] text-gold-ink block">Processing</span>
                <span className="text-base font-bold text-gold-ink">{ocrCounts.processing}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-terra-soft border border-terra/25">
                <span className="text-[11px] text-terra block">Error</span>
                <span className="text-base font-bold text-terra">{ocrCounts.error}</span>
              </div>
              <div className="p-2.5 rounded-xl bg-surface-2/70 border border-ink/10">
                <span className="text-[11px] text-ink-3 block">Pending</span>
                <span className="text-base font-bold text-ink">{ocrCounts.pending}</span>
              </div>
            </div>

            {scannedPageCount > 0 && (
              <div className="p-3 rounded-xl bg-gold-soft border border-gold/30 flex items-start gap-2 text-xs font-semibold text-gold-ink">
                <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                <span>
                  {scannedPageCount}টি পেজে সিলেক্টেবল টেক্সট পাওয়া যায়নি (সম্ভবত স্ক্যান করা ছবি) — ওগুলোর জন্য Mistral OCR বা Draw-Crop ব্যবহার করুন।
                </span>
              </div>
            )}

            {errorPagesList.length > 0 && (
              <div className="p-3 rounded-xl bg-terra-soft border border-terra/20 space-y-1 text-xs text-terra">
                {errorPagesList.slice(0, 5).map((row) => (
                  <p key={row.page} className="truncate tabular-nums">
                    p.{row.page}: {row.error || 'Unknown error'}
                  </p>
                ))}
                {errorPagesList.length > 5 && (
                  <p className="text-[11px] opacity-80">
                    +{errorPagesList.length - 5}টি আরও এরর পেজ আছে।
                  </p>
                )}
              </div>
            )}
          </section>

          {/* ── STEP 3 & 4: Build Draft Chapters + Review & Publish List ───── */}
          <section className="bg-surface border border-ink/10 rounded-card p-4 sm:p-5 space-y-4 shadow-e1">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-brand">
                Step 3 & 4 · Draft Chapters, Review & Publish
              </span>
              <h3 className="font-serif text-base font-semibold text-ink">
                চ্যাপ্টার ড্রাফট তৈরি, রিভিউ ও পাবলিশ
              </h3>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-ink-2 block">
                ঐচ্ছিক Manual Chapter Start Pages (অটো-ডিটেক্ট করতে চাইলে খালি রাখুন):
              </label>
              <textarea
                rows={3}
                value={chapterHintsText}
                onChange={(e) => setChapterHintsText(e.target.value)}
                placeholder={'12: Chapter 1 - The Surprising Power\n34: Chapter 2 - Identity'}
                className="w-full p-3 rounded-xl border border-ink/15 bg-surface-2/40 text-xs font-mono text-ink focus:outline-none focus:border-brand"
              />
            </div>

            <button
              type="button"
              onClick={handleBuildDraftChapters}
              disabled={buildingChapters || ocrCounts.done === 0}
              className="w-full py-3 px-4 rounded-full bg-brand text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 press disabled:opacity-50"
            >
              {buildingChapters ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Layers size={16} />
              )}
              <span>
                {buildingChapters
                  ? 'চ্যাপ্টার ড্রাফট তৈরি হচ্ছে...'
                  : 'Build / Rebuild Draft Chapters'}
              </span>
            </button>

            {studioChapters.length > 0 && (
              <div className="space-y-3 pt-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink-2 flex items-center gap-1.5">
                    <FileText size={14} className="text-brand" />
                    <span>
                      অধ্যায় তালিকা ({studioChapters.length}টি · {publishedChapterCount} Published)
                    </span>
                  </span>

                  {totalUncroppedFigures > 0 && (
                    <button
                      type="button"
                      onClick={handleAutoCropAllFigures}
                      disabled={autoCroppingAll || !pdfDoc}
                      className="px-3 py-1.5 rounded-full bg-gold-soft border border-gold/30 text-gold-ink text-xs font-semibold inline-flex items-center gap-1.5 press disabled:opacity-50"
                    >
                      {autoCroppingAll ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Sparkles size={12} />
                      )}
                      <span>
                        Auto-Crop All Figures ({totalUncroppedFigures})
                      </span>
                    </button>
                  )}
                </div>

                <div className="divide-y divide-ink/10 rounded-xl border border-ink/10 overflow-hidden">
                  {studioChapters.map((entry) => {
                    const { chapter } = entry
                    const isPublished = Boolean(chapter.published_at)
                    return (
                      <div
                        key={chapter.id}
                        className="p-3 bg-surface-2/30 flex flex-col gap-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-serif font-semibold text-ink truncate">
                                {chapter.idx}. {chapter.title}
                              </p>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                  isPublished
                                    ? 'bg-leaf-soft text-brand-900 border-brand/25'
                                    : 'bg-surface border-ink/15 text-ink-3'
                                }`}
                              >
                                {isPublished ? 'Published ✓' : 'Draft'}
                              </span>
                            </div>
                            <p className="text-[11px] text-ink-3 tabular-nums mt-0.5">
                              {chapter.start_page && chapter.end_page
                                ? `Page ${chapter.start_page}–${chapter.end_page}`
                                : 'Page range N/A'}{' '}
                              · {chapter.word_count} শব্দ
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isPublished && (
                              <Link
                                to={`/book/${selectedBook.id}?chapter=${chapter.idx}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1.5 rounded-full bg-surface border border-ink/15 text-ink-2 hover:text-brand font-semibold inline-flex items-center gap-1 press"
                              >
                                <span>Read</span>
                                <ExternalLink size={11} />
                              </Link>
                            )}
                            <button
                              type="button"
                              onClick={() => setReviewingChapterId(chapter.id)}
                              className="px-3.5 py-1.5 rounded-full bg-brand text-white font-semibold inline-flex items-center gap-1 press shadow-e1"
                            >
                              <span>Review & Publish</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 flex-wrap text-[11px] font-semibold tabular-nums">
                          <span className="px-2 py-0.5 rounded-full bg-brand-50 text-brand">
                            {entry.visibleCount} visible
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-gold-soft text-gold-ink inline-flex items-center gap-1">
                            <EyeOff size={11} />
                            {entry.quarantinedCount} hidden
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-surface border border-ink/15 text-ink-2 inline-flex items-center gap-1">
                            <ImageIcon size={11} />
                            {entry.figureCount} figures
                            {entry.uncroppedFigureCount > 0 &&
                              ` (${entry.uncroppedFigureCount} uncropped)`}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
