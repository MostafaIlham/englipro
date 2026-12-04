import {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
  type ChangeEvent,
  type DragEvent,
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
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  BookOpen,
  Trash2,
  Sparkles,
  Image as ImageIcon,
  EyeOff,
  FileText,
  SlidersHorizontal,
  Code2,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import {
  compileDraftBlocksForPublish,
  countWordsInBlocks,
} from '../../lib/bookBlockCompiler'
import { computeBoxOverlapRatio } from '../../lib/bookFigureAssets'
import {
  estimateBodyFontSize,
  parsePdfPageLocally,
  type LocalParsedBlock,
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
  BookRecord,
  DraftContentBlock,
} from '../../types/bookBlocks'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

const THUMBS_PER_PAGE = 18
const LOCAL_PARSE_BATCH_SIZE = 8

function toErrorDetail(err: unknown): string {
  if (err instanceof Error && err.message) return err.message
  if (err && typeof err === 'object' && 'message' in err) {
    const msg = (err as { message?: unknown }).message
    if (typeof msg === 'string' && msg.trim()) return msg
  }
  return String(err)
}

function cleanBookTitleFromFilename(fileName: string): string {
  const withoutExt = fileName.replace(/\.pdf$/i, '')
  const spaced = withoutExt.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!spaced) return 'Untitled Book'
  return spaced.replace(/\b([a-z])/g, (_, c: string) => c.toUpperCase())
}

function parseChapterHintsText(raw: string): ChapterHint[] {
  const hints: ChapterHint[] = []
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const pipeMatch = trimmed.match(/^(.+?)\s*[|:]\s*(\d+)$/)
    if (pipeMatch) {
      const startPage = Number(pipeMatch[2])
      if (Number.isFinite(startPage) && startPage >= 1) {
        hints.push({ title: pipeMatch[1].trim(), startPage: Math.trunc(startPage) })
      }
      continue
    }
    const numFirst = trimmed.match(/^(\d+)\s*[|:–-]\s*(.+)$/)
    if (numFirst) {
      const startPage = Number(numFirst[1])
      if (Number.isFinite(startPage) && startPage >= 1) {
        hints.push({ title: numFirst[2].trim(), startPage: Math.trunc(startPage) })
      }
    }
  }
  return hints.sort((a, b) => a.startPage - b.startPage)
}

interface StudioChapterEntry {
  chapter: BookChapterRecord
  draftBlocks: DraftContentBlock[]
  visibleCount: number
  quarantinedCount: number
  figureCount: number
  visualCount: number
  visualBytes: number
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

interface PendingAssetInsert {
  page: number
  storagePath: string
  width: number
  height: number
  bbox: [number, number, number, number]
}

function summarizeBlocks(blocks: DraftContentBlock[]): {
  visibleCount: number
  quarantinedCount: number
  figureCount: number
  visualCount: number
  visualBytes: number
} {
  let visibleCount = 0
  let quarantinedCount = 0
  let figureCount = 0
  let visualCount = 0
  let visualBytes = 0
  for (const b of blocks) {
    if (b.hidden) {
      quarantinedCount += 1
    } else {
      visibleCount += 1
      if (b.type === 'figure') figureCount += 1
      if (b.type === 'visual') {
        visualCount += 1
        visualBytes += new TextEncoder().encode(b.svg || '').length
      }
    }
  }
  return { visibleCount, quarantinedCount, figureCount, visualCount, visualBytes }
}

function quarantineOverlappingDiagramText(
  blocks: DraftContentBlock[],
): DraftContentBlock[] {
  const figuresByPage = new Map<number, Array<[number, number, number, number]>>()
  for (const b of blocks) {
    if (b.type === 'figure' && !b.hidden && b.imageUrl && b.src) {
      const list = figuresByPage.get(b.src.page) ?? []
      list.push(b.src.bbox)
      figuresByPage.set(b.src.page, list)
    }
  }
  if (figuresByPage.size === 0) return blocks

  return blocks.map((b) => {
    if (b.type === 'figure' || b.hidden || !b.src) return b
    const pageFigs = figuresByPage.get(b.src.page)
    if (!pageFigs) return b
    const overlaps = pageFigs.some(
      (figBbox) => computeBoxOverlapRatio(b.src!.bbox, figBbox) >= 0.6,
    )
    if (!overlaps) return b
    return {
      ...b,
      hidden: true,
      hiddenReason: 'diagram-label',
    }
  })
}

function PdfPageThumbnail({
  pdfDoc,
  pageNumber,
  isStart,
  isEnd,
  inRange,
  onSelect,
}: {
  pdfDoc: PDFDocumentProxy
  pageNumber: number
  isStart: boolean
  isEnd: boolean
  inRange: boolean
  onSelect: (page: number) => void
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [rendered, setRendered] = useState(false)

  useEffect(() => {
    let cancelled = false
    const renderThumb = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber)
        if (cancelled) return
        const viewport = page.getViewport({ scale: 0.3 })
        const canvas = canvasRef.current
        if (!canvas) return
        canvas.width = Math.max(1, Math.floor(viewport.width))
        canvas.height = Math.max(1, Math.floor(viewport.height))
        await page.render({ canvas, viewport }).promise
        if (!cancelled) setRendered(true)
      } catch {
        // Ignore transient thumbnail render error
      }
    }
    void renderThumb()
    return () => {
      cancelled = true
    }
  }, [pdfDoc, pageNumber])

  return (
    <button
      type="button"
      onClick={() => onSelect(pageNumber)}
      className={`group relative rounded-xl border p-1.5 text-left transition-all press ${
        isStart || isEnd
          ? 'border-brand bg-brand-50 ring-2 ring-brand/30'
          : inRange
            ? 'border-brand/35 bg-brand-50/40'
            : 'border-ink/10 bg-surface opacity-70 hover:opacity-100'
      }`}
    >
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-lg bg-paper border border-ink/10 flex items-center justify-center">
        <canvas
          ref={canvasRef}
          className={`w-full h-full object-contain ${rendered ? 'opacity-100' : 'opacity-0'}`}
        />
        {!rendered && <Loader2 size={14} className="animate-spin text-ink-3" />}
        {isStart && (
          <span className="absolute top-1 left-1 rounded-md bg-brand px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm">
            START
          </span>
        )}
        {isEnd && (
          <span className="absolute top-1 right-1 rounded-md bg-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm">
            END
          </span>
        )}
      </div>
      <div className="mt-1 flex items-center justify-between text-[11px] font-semibold text-ink-2">
        <span>পৃ. {pageNumber}</span>
        {inRange && !isStart && !isEnd && (
          <span className="h-1.5 w-1.5 rounded-full bg-brand" />
        )}
      </div>
    </button>
  )
}

export default function AdminBookStudioTab() {
  const { user } = useAuth()

  // Existing books library
  const [books, setBooks] = useState<BookRecord[]>([])
  const [chapterCountByBook, setChapterCountByBook] = useState<Record<string, number>>({})
  const [loadingBooks, setLoadingBooks] = useState(true)
  const [showBooksList, setShowBooksList] = useState(false)
  const [deletingBookId, setDeletingBookId] = useState<string | null>(null)

  // Active book & step state ('upload' = Step 1, 'processing' = Step 2, 'review' = Step 3)
  const [step, setStep] = useState<'upload' | 'processing' | 'review'>('upload')
  const [activeBook, setActiveBook] = useState<BookRecord | null>(null)
  const [chapters, setChapters] = useState<StudioChapterEntry[]>([])
  const [reviewingChapterId, setReviewingChapterId] = useState<string | null>(null)

  // Step 1 form + local PDF state
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null)
  const [loadingPdf, setLoadingPdf] = useState(false)
  const [totalPdfPages, setTotalPdfPages] = useState(0)
  const [title, setTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [category, setCategory] = useState<BookCategory>('story')
  const [level, setLevel] = useState<BookLevel>('easy')
  const [startPage, setStartPage] = useState(1)
  const [endPage, setEndPage] = useState(1)
  const [pickTarget, setPickTarget] = useState<'start' | 'end'>('start')
  const [thumbGridPage, setThumbGridPage] = useState(0)
  const [showChapterHints, setShowChapterHints] = useState(false)
  const [chapterHintsRaw, setChapterHintsRaw] = useState('')

  // Step 2 progress state
  const [progressLabel, setProgressLabel] = useState('')
  const [progressPct, setProgressPct] = useState(0)
  const [lowTextPageCount, setLowTextPageCount] = useState(0)

  // Step 3 publish state
  const [publishingAll, setPublishingAll] = useState(false)
  const [justPublishedBookId, setJustPublishedBookId] = useState<string | null>(null)

  // Shared error / feedback banner
  const [errorBanner, setErrorBanner] = useState<{
    message: string
    detail?: string
  } | null>(null)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const fetchBooksList = useCallback(async () => {
    const [booksRes, chapsRes] = await Promise.all([
      supabase
        .from('books')
        .select('*')
        .order('updated_at', { ascending: false }),
      supabase.from('book_chapters').select('book_id'),
    ])
    setLoadingBooks(false)

    if (booksRes.error) {
      setErrorBanner({
        message: 'বইয়ের তালিকা লোড করা যায়নি।',
        detail: booksRes.error.message,
      })
      return
    }

    const list = (booksRes.data ?? []) as BookRecord[]
    setBooks(list)

    const counts: Record<string, number> = {}
    for (const row of (chapsRes.data ?? []) as Array<{ book_id: string }>) {
      counts[row.book_id] = (counts[row.book_id] ?? 0) + 1
    }
    setChapterCountByBook(counts)
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      const [booksRes, chapsRes] = await Promise.all([
        supabase
          .from('books')
          .select('*')
          .order('updated_at', { ascending: false }),
        supabase.from('book_chapters').select('book_id'),
      ])
      if (!active) return
      setLoadingBooks(false)
      if (booksRes.error) {
        setErrorBanner({
          message: 'বইয়ের তালিকা লোড করা যায়নি।',
          detail: booksRes.error.message,
        })
        return
      }
      setBooks((booksRes.data ?? []) as BookRecord[])
      const counts: Record<string, number> = {}
      for (const row of (chapsRes.data ?? []) as Array<{ book_id: string }>) {
        counts[row.book_id] = (counts[row.book_id] ?? 0) + 1
      }
      setChapterCountByBook(counts)
    })()
    return () => {
      active = false
    }
  }, [])

  const loadPdfFromSignedUrl = useCallback(async (sourcePath: string) => {
    setLoadingPdf(true)
    try {
      const { data, error } = await supabase.storage
        .from('book-sources')
        .createSignedUrl(sourcePath, 3600)
      if (error || !data?.signedUrl) {
        throw error ?? new Error('Signed URL তৈরি করা যায়নি')
      }
      const loadingTask = pdfjsLib.getDocument({ url: data.signedUrl })
      const doc = await loadingTask.promise
      setPdfDoc(doc)
      setTotalPdfPages(doc.numPages)
      return doc
    } catch (err) {
      setErrorBanner({
        message: 'রিভিউয়ের জন্য PDF লোড করা যায়নি।',
        detail: toErrorDetail(err),
      })
      return null
    } finally {
      setLoadingPdf(false)
    }
  }, [])

  const loadBookChapters = useCallback(async (bookId: string) => {
    const { data, error } = await supabase
      .from('book_chapters')
      .select(
        'id, book_id, idx, title, start_page, end_page, published_blocks, word_count, published_at, created_at, draft:book_chapter_drafts(blocks)',
      )
      .eq('book_id', bookId)
      .order('idx', { ascending: true })

    if (error) {
      setErrorBanner({
        message: 'অধ্যায়ের তালিকা লোড করা যায়নি।',
        detail: error.message,
      })
      return
    }

    const rows = (data ?? []) as ExistingChapterJoin[]
    const entries: StudioChapterEntry[] = rows.map((row) => {
      const rawDraft = Array.isArray(row.draft) ? row.draft[0] : row.draft
      const draftBlocks = rawDraft?.blocks ?? []
      const summary = summarizeBlocks(draftBlocks)
      return {
        chapter: {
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
        },
        draftBlocks,
        ...summary,
      }
    })
    setChapters(entries)
  }, [])

  const handleOpenExistingBook = async (book: BookRecord) => {
    setErrorBanner(null)
    setJustPublishedBookId(book.status === 'published' ? book.id : null)
    setActiveBook(book)
    setReviewingChapterId(null)
    setShowBooksList(false)
    setStep('review')
    await loadBookChapters(book.id)
    if (book.source_path) {
      void loadPdfFromSignedUrl(book.source_path)
    }
  }

  const handleStartNewPdf = () => {
    setErrorBanner(null)
    setJustPublishedBookId(null)
    setActiveBook(null)
    setChapters([])
    setReviewingChapterId(null)
    setSelectedFile(null)
    setPdfDoc(null)
    setTotalPdfPages(0)
    setTitle('')
    setAuthor('')
    setCategory('story')
    setLevel('easy')
    setStartPage(1)
    setEndPage(1)
    setPickTarget('start')
    setThumbGridPage(0)
    setChapterHintsRaw('')
    setLowTextPageCount(0)
    setShowBooksList(false)
    setStep('upload')
  }

  const handleDeleteBook = async (book: BookRecord) => {
    const confirmed = window.confirm(
      `"${book.title}" বইটি ডিলিট করতে চান? এর সব অধ্যায় ও ড্রাফট মুছে যাবে।`,
    )
    if (!confirmed) return

    setDeletingBookId(book.id)
    setErrorBanner(null)
    try {
      if (book.source_path) {
        await supabase.storage.from('book-sources').remove([book.source_path])
      }
      const { error } = await supabase.from('books').delete().eq('id', book.id)
      if (error) throw error

      if (activeBook?.id === book.id) {
        handleStartNewPdf()
      }
      await fetchBooksList()
    } catch (err) {
      setErrorBanner({
        message: 'বইটি ডিলিট করা যায়নি।',
        detail: toErrorDetail(err),
      })
    } finally {
      setDeletingBookId(null)
    }
  }

  const loadLocalPdfFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setErrorBanner({ message: 'দয়া করে শুধু .pdf ফাইল নির্বাচন করুন।' })
      return
    }
    setErrorBanner(null)
    setSelectedFile(file)
    setTitle(cleanBookTitleFromFilename(file.name))
    setLoadingPdf(true)

    try {
      const buffer = await file.arrayBuffer()
      const loadingTask = pdfjsLib.getDocument({ data: buffer })
      const doc = await loadingTask.promise
      setPdfDoc(doc)
      setTotalPdfPages(doc.numPages)
      setStartPage(1)
      setEndPage(doc.numPages)
      setPickTarget('start')
      setThumbGridPage(0)
    } catch (err) {
      setSelectedFile(null)
      setPdfDoc(null)
      setTotalPdfPages(0)
      setErrorBanner({
        message: 'PDF ফাইলটি পড়া যায়নি। ফাইলটি সঠিক কি না দেখুন।',
        detail: toErrorDetail(err),
      })
    } finally {
      setLoadingPdf(false)
    }
  }

  const handleFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) void loadLocalPdfFile(file)
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setIsDraggingFile(false)
    const file = e.dataTransfer.files?.[0]
    if (file) void loadLocalPdfFile(file)
  }

  const handleThumbSelect = (page: number) => {
    if (pickTarget === 'start') {
      const clampedStart = Math.max(1, Math.min(page, totalPdfPages))
      setStartPage(clampedStart)
      if (clampedStart > endPage) setEndPage(clampedStart)
      setPickTarget('end')
    } else {
      const clampedEnd = Math.max(1, Math.min(page, totalPdfPages))
      setEndPage(clampedEnd)
      if (clampedEnd < startPage) setStartPage(clampedEnd)
    }
  }

  const thumbPages = useMemo(() => {
    if (totalPdfPages <= 0) return []
    const offset = thumbGridPage * THUMBS_PER_PAGE
    const count = Math.min(THUMBS_PER_PAGE, Math.max(0, totalPdfPages - offset))
    return Array.from({ length: count }, (_, idx) => offset + idx + 1)
  }, [totalPdfPages, thumbGridPage])

  const totalThumbGridPages = Math.max(
    1,
    Math.ceil(totalPdfPages / THUMBS_PER_PAGE),
  )

  const handleRunFreePipeline = async () => {
    if (!selectedFile || !pdfDoc) {
      setErrorBanner({ message: 'প্রথমে একটি PDF ফাইল দিন।' })
      return
    }
    const cleanTitle = title.trim() || cleanBookTitleFromFilename(selectedFile.name)
    const fromPage = Math.max(1, Math.min(startPage, totalPdfPages))
    const toPage = Math.max(fromPage, Math.min(endPage, totalPdfPages))
    const totalSelected = toPage - fromPage + 1

    setErrorBanner(null)
    setJustPublishedBookId(null)
    setLowTextPageCount(0)
    setStep('processing')
    setProgressPct(4)
    setProgressLabel('বইয়ের এন্ট্রি তৈরি ও PDF সংরক্ষণ হচ্ছে...')

    try {
      // 1. Create public.books row & upload PDF to book-sources
      const { data: insertedBook, error: insertErr } = await supabase
        .from('books')
        .insert({
          title: cleanTitle,
          author: author.trim() || null,
          language: 'en',
          category,
          level,
          page_count: totalPdfPages,
          start_page: fromPage,
          end_page: toPage,
          page_offset: 0,
          license: 'Public Domain',
          rights_note: null,
          rights_confirmed: false,
          status: 'parsing',
          created_by: user?.id ?? null,
        })
        .select('*')
        .single()

      if (insertErr || !insertedBook) {
        throw insertErr ?? new Error('বই তৈরি করা যায়নি')
      }

      const book = insertedBook as BookRecord
      const storagePath = `${book.id}/source.pdf`

      const { error: uploadErr } = await supabase.storage
        .from('book-sources')
        .upload(storagePath, selectedFile, {
          upsert: true,
          contentType: 'application/pdf',
        })
      if (uploadErr) throw uploadErr

      const { data: updatedBookRow, error: updateErr } = await supabase
        .from('books')
        .update({ source_path: storagePath })
        .eq('id', book.id)
        .select('*')
        .single()
      if (updateErr || !updatedBookRow) {
        throw updateErr ?? new Error('বইয়ের সোর্স পাথ আপডেট করা যায়নি')
      }

      const currentBook = updatedBookRow as BookRecord
      setActiveBook(currentBook)

      // 2. Estimate body font size and parse pages locally in batches of 8
      setProgressPct(10)
      setProgressLabel('ফন্ট সাইজ বিশ্লেষণ হচ্ছে...')
      const bodyFontSize = await estimateBodyFontSize(pdfDoc, fromPage, toPage)

      const parsedPages: Array<{
        page: number
        ocr: Record<string, unknown>
        detectedImages: Array<{
          bbox: [number, number, number, number]
          width: number
          height: number
        }>
        charCount: number
      }> = []

      let lowTextCounter = 0
      for (let batchStart = fromPage; batchStart <= toPage; batchStart += LOCAL_PARSE_BATCH_SIZE) {
        const batchEnd = Math.min(toPage, batchStart + LOCAL_PARSE_BATCH_SIZE - 1)
        setProgressLabel(`পেজ ${batchEnd - fromPage + 1}/${totalSelected} প্রসেস হচ্ছে...`)
        setProgressPct(
          12 + Math.round(((batchEnd - fromPage + 1) / totalSelected) * 42),
        )

        const batchNumbers: number[] = []
        for (let p = batchStart; p <= batchEnd; p++) batchNumbers.push(p)

        const batchParsed = await Promise.all(
          batchNumbers.map(async (pNum) => {
            const res = await parsePdfPageLocally(pdfDoc, pNum, bodyFontSize)
            return { page: pNum, ...res }
          }),
        )

        for (const item of batchParsed) {
          if (item.charCount < 25 && item.detectedImages.length === 0) {
            lowTextCounter += 1
          }
          parsedPages.push(item)
        }
      }
      setLowTextPageCount(lowTextCounter)

      // 3. Auto-crop detected pictures & diagrams at 2.5x WebP and upload to book-assets
      const totalFigures = parsedPages.reduce(
        (sum, p) => sum + p.detectedImages.length,
        0,
      )
      const pendingAssets: PendingAssetInsert[] = []

      if (totalFigures > 0) {
        let croppedDone = 0
        for (const pageEntry of parsedPages) {
          if (pageEntry.detectedImages.length === 0) continue

          const rawBlocks = Array.isArray(pageEntry.ocr.blocks)
            ? (pageEntry.ocr.blocks as LocalParsedBlock[])
            : []

          for (let figIdx = 0; figIdx < pageEntry.detectedImages.length; figIdx++) {
            const imgMeta = pageEntry.detectedImages[figIdx]
            croppedDone += 1
            setProgressLabel(
              `ছবি ও ডায়াগ্রাম ক্রপ হচ্ছে (${croppedDone}/${totalFigures})...`,
            )
            setProgressPct(56 + Math.round((croppedDone / totalFigures) * 24))

            try {
              const cropped = await cropPdfPageRegion(
                pdfDoc,
                pageEntry.page,
                imgMeta.bbox,
                2.5,
              )
              const ext = cropped.blob.type === 'image/webp' ? 'webp' : 'png'
              const assetPath = `${currentBook.id}/p${pageEntry.page}_fig${figIdx + 1}_${Date.now()}.${ext}`
              const { error: assetUploadErr } = await supabase.storage
                .from('book-assets')
                .upload(assetPath, cropped.blob, {
                  upsert: true,
                  contentType: cropped.blob.type || 'image/webp',
                })
              if (assetUploadErr) throw assetUploadErr

              const { data: pubData } = supabase.storage
                .from('book-assets')
                .getPublicUrl(assetPath)

              // Attach cropped URL + real dimensions onto the matching figure block
              let figureOrdinal = 0
              for (const b of rawBlocks) {
                if (b.type === 'figure') {
                  if (figureOrdinal === figIdx) {
                    b.imageUrl = pubData.publicUrl
                    b.width = cropped.width
                    b.height = cropped.height
                    break
                  }
                  figureOrdinal += 1
                }
              }

              pendingAssets.push({
                page: pageEntry.page,
                storagePath: assetPath,
                width: cropped.width,
                height: cropped.height,
                bbox: imgMeta.bbox,
              })
            } catch {
              // Keep figure placeholder if an individual crop fails; admin can re-crop in review
            }
          }
        }
      }

      // Persist all parsed & image-linked pages to book_pages
      setProgressLabel('পেজ ডাটাবেজে সংরক্ষণ হচ্ছে...')
      setProgressPct(84)

      const nowIso = new Date().toISOString()
      const pageRowsToUpsert = parsedPages.map((p) => ({
        book_id: currentBook.id,
        page: p.page,
        status: 'done' as const,
        ocr: p.ocr,
        error: null,
        updated_at: nowIso,
      }))

      for (let i = 0; i < pageRowsToUpsert.length; i += 16) {
        const chunk = pageRowsToUpsert.slice(i, i + 16)
        const { error: upsertErr } = await supabase
          .from('book_pages')
          .upsert(chunk, { onConflict: 'book_id,page' })
        if (upsertErr) throw upsertErr
      }

      // 4. Build clean chapters & auto-quarantine diagram labels overlapping cropped figures (>= 60%)
      setProgressLabel('অধ্যায় সাজানো হচ্ছে...')
      setProgressPct(90)

      const bookPageRecords: BookPageRecord[] = pageRowsToUpsert.map((row) => ({
        book_id: row.book_id,
        page: row.page,
        status: 'done',
        ocr: row.ocr,
        error: null,
        updated_at: row.updated_at,
      }))

      const hints = parseChapterHintsText(chapterHintsRaw)
      const builtChapters = buildDraftChaptersFromPages(bookPageRecords, {
        chapterHints: hints.length > 0 ? hints : undefined,
      }).map((ch) => ({
        ...ch,
        blocks: quarantineOverlappingDiagramText(ch.blocks),
      }))

      if (builtChapters.length === 0) {
        throw new Error('নির্বাচিত পেজগুলোতে কোনো অধ্যায় বা লেখা পাওয়া যায়নি।')
      }

      // 5. Save chapters & drafts + record book_assets
      setProgressLabel('ড্রাফট সেভ হচ্ছে...')
      setProgressPct(95)

      await supabase.from('book_chapters').delete().eq('book_id', currentBook.id)

      const chapterRowsToInsert = builtChapters.map((ch) => ({
        book_id: currentBook.id,
        idx: ch.idx,
        title: ch.title,
        start_page: ch.startPage,
        end_page: ch.endPage,
        word_count: countWordsInBlocks(ch.blocks.filter((b) => !b.hidden)),
      }))

      const { data: insertedChapters, error: chapInsertErr } = await supabase
        .from('book_chapters')
        .insert(chapterRowsToInsert)
        .select('*')
      if (chapInsertErr || !insertedChapters) {
        throw chapInsertErr ?? new Error('অধ্যায় সেভ করা যায়নি')
      }

      const savedChapters = (insertedChapters as BookChapterRecord[]).sort(
        (a, b) => a.idx - b.idx,
      )

      const draftRows = savedChapters.map((savedCh, i) => ({
        chapter_id: savedCh.id,
        blocks: builtChapters[i]?.blocks ?? [],
        updated_by: user?.id ?? null,
      }))

      const { error: draftErr } = await supabase
        .from('book_chapter_drafts')
        .upsert(draftRows, { onConflict: 'chapter_id' })
      if (draftErr) throw draftErr

      if (pendingAssets.length > 0) {
        const assetRows = pendingAssets.map((asset) => {
          const matchingChapter =
            savedChapters.find(
              (c) =>
                (c.start_page ?? 0) <= asset.page &&
                (c.end_page ?? Number.MAX_SAFE_INTEGER) >= asset.page,
            ) ?? savedChapters[0]

          return {
            book_id: currentBook.id,
            chapter_id: matchingChapter.id,
            page: asset.page,
            kind: 'figure' as const,
            storage_path: asset.storagePath,
            width: asset.width,
            height: asset.height,
            bbox: asset.bbox,
          }
        })
        await supabase.from('book_assets').insert(assetRows)
      }

      const { data: reviewBook, error: reviewStatusErr } = await supabase
        .from('books')
        .update({ status: 'review' })
        .eq('id', currentBook.id)
        .select('*')
        .single()
      if (!reviewStatusErr && reviewBook) {
        setActiveBook(reviewBook as BookRecord)
      }

      setProgressPct(100)
      await Promise.all([loadBookChapters(currentBook.id), fetchBooksList()])
      setStep('review')
    } catch (err) {
      setErrorBanner({
        message: 'PDF প্রসেস করতে সমস্যা হয়েছে।',
        detail: toErrorDetail(err),
      })
      setStep('upload')
    }
  }

  const handlePublishAllChapters = async () => {
    if (!activeBook || chapters.length === 0) return
    setPublishingAll(true)
    setErrorBanner(null)
    try {
      const nowIso = new Date().toISOString()

      for (const entry of chapters) {
        const compiled = compileDraftBlocksForPublish(entry.draftBlocks)
        const words = countWordsInBlocks(compiled)

        const { error: chapErr } = await supabase
          .from('book_chapters')
          .update({
            published_blocks: compiled,
            word_count: words,
            published_at: nowIso,
          })
          .eq('id', entry.chapter.id)
        if (chapErr) throw chapErr
      }

      const { data: publishedBook, error: bookErr } = await supabase
        .from('books')
        .update({
          rights_confirmed: true,
          status: 'published',
          published_at: nowIso,
        })
        .eq('id', activeBook.id)
        .select('*')
        .single()
      if (bookErr) throw bookErr

      if (publishedBook) {
        setActiveBook(publishedBook as BookRecord)
      }
      setJustPublishedBookId(activeBook.id)
      await Promise.all([loadBookChapters(activeBook.id), fetchBooksList()])
    } catch (err) {
      setErrorBanner({
        message: 'পাবলিশ করা যায়নি।',
        detail: toErrorDetail(err),
      })
    } finally {
      setPublishingAll(false)
    }
  }

  const reviewingEntry = useMemo(
    () => chapters.find((c) => c.chapter.id === reviewingChapterId) ?? null,
    [chapters, reviewingChapterId],
  )

  const publishedChapterCount = useMemo(
    () => chapters.filter((c) => c.chapter.published_at !== null).length,
    [chapters],
  )

  if (reviewingEntry && activeBook) {
    return (
      <BookChapterReviewEditor
        book={activeBook}
        chapter={reviewingEntry.chapter}
        initialBlocks={reviewingEntry.draftBlocks}
        pdfDoc={pdfDoc}
        loadingPdf={loadingPdf}
        publishedChapterCount={publishedChapterCount}
        onBack={() => setReviewingChapterId(null)}
        onChapterUpdated={(updatedChapter, latestDraftBlocks) => {
          const summary = summarizeBlocks(latestDraftBlocks)
          setChapters((prev) =>
            prev.map((entry) =>
              entry.chapter.id === updatedChapter.id
                ? { chapter: updatedChapter, draftBlocks: latestDraftBlocks, ...summary }
                : entry,
            ),
          )
          void fetchBooksList()
        }}
        onBookUpdated={(updatedBook) => {
          setActiveBook(updatedBook)
          if (updatedBook.status === 'published') {
            setJustPublishedBookId(updatedBook.id)
          }
          void fetchBooksList()
        }}
      />
    )
  }

  return (
    <div className="space-y-5">
      {/* ── Top Bar ────────────────────────────────────────────────────────── */}
      <section className="rounded-card border border-ink/10 bg-surface p-4 sm:p-5 shadow-e1">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-ink flex items-center gap-2">
              <Sparkles size={18} className="text-brand" />
              <span>Book Studio (ফ্রি PDF → বই)</span>
            </h2>
            <p className="text-xs text-ink-3 mt-0.5">
              ১০০% ফ্রি (৳০) — পেজ বাছাই, পরিষ্কার টেক্সট + অটো ডায়াগ্রাম ক্রপ এবং ১-ক্লিক পাবলিশ।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {books.length > 0 && (
              <button
                type="button"
                onClick={() => setShowBooksList((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-ink/15 bg-paper px-3 py-2 text-xs font-semibold text-ink-2 hover:bg-ink/5 press"
              >
                <BookOpen size={14} />
                <span>আমার বই ({books.length})</span>
                {showBooksList ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
            )}
            <button
              type="button"
              onClick={handleStartNewPdf}
              className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand/90 press shadow-e1"
            >
              <Plus size={15} />
              <span>+ নতুন PDF যোগ করুন</span>
            </button>
          </div>
        </div>

        {/* Compact Toggleable Existing Books List */}
        {showBooksList && (
          <div className="mt-4 pt-4 border-t border-ink/10 space-y-2">
            {loadingBooks ? (
              <div className="flex items-center gap-2 text-xs text-ink-3 py-2">
                <Loader2 size={14} className="animate-spin" />
                <span>লোড হচ্ছে...</span>
              </div>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {books.map((book) => {
                  const chapCount = chapterCountByBook[book.id] ?? 0
                  const isPublished = book.status === 'published'
                  return (
                    <div
                      key={book.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-ink/10 bg-paper p-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-bold text-ink">
                            {book.title}
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isPublished
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {isPublished ? 'Published' : 'Draft'}
                          </span>
                        </div>
                        <p className="text-[11px] text-ink-3 mt-0.5">
                          {chapCount} অধ্যায় · {book.page_count ?? 0} পৃষ্ঠা
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleOpenExistingBook(book)}
                          className="rounded-lg border border-brand/30 bg-brand-50 px-2.5 py-1.5 text-[11px] font-semibold text-brand hover:bg-brand/10 press"
                        >
                          খুলুন (Open)
                        </button>
                        {isPublished && (
                          <Link
                            to={`/book/${book.id}`}
                            className="rounded-lg border border-ink/15 bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-ink-2 hover:bg-ink/5 inline-flex items-center gap-1"
                          >
                            <span>রিডারে দেখুন</span>
                            <ExternalLink size={11} />
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteBook(book)}
                          disabled={deletingBookId === book.id}
                          title="ডিলিট"
                          className="rounded-lg border border-red-200 bg-red-50 p-1.5 text-red-600 hover:bg-red-100 disabled:opacity-50 press"
                        >
                          {deletingBookId === book.id ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Trash2 size={13} />
                          )}
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Error Banner */}
      {errorBanner && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
          <div className="flex items-start gap-2">
            <AlertCircle size={16} className="shrink-0 mt-0.5 text-red-600" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{errorBanner.message}</p>
              {errorBanner.detail && (
                <p className="mt-1 font-mono text-[11px] text-red-700 break-all">
                  {errorBanner.detail}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── STEP 1: PDF Upload & Visual Page Range Picker ─────────────────── */}
      {step === 'upload' && (
        <section className="rounded-card border border-ink/10 bg-surface p-4 sm:p-6 shadow-e1 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand">
              ধাপ ১/৩ · PDF দিন ও পেজ রেঞ্জ বাছাই করুন
            </span>
          </div>

          {/* Drag-and-Drop PDF Picker */}
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setIsDraggingFile(true)
            }}
            onDragLeave={() => setIsDraggingFile(false)}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
              isDraggingFile
                ? 'border-brand bg-brand-50/70'
                : 'border-ink/20 bg-paper hover:border-brand/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={handleFileInputChange}
              className="hidden"
            />
            {loadingPdf ? (
              <div className="flex flex-col items-center gap-2 py-2">
                <Loader2 size={28} className="animate-spin text-brand" />
                <p className="text-sm font-semibold text-ink">PDF লোড হচ্ছে...</p>
              </div>
            ) : selectedFile && pdfDoc ? (
              <div className="flex flex-col items-center gap-1.5">
                <FileText size={28} className="text-brand" />
                <p className="text-sm font-bold text-ink">{selectedFile.name}</p>
                <p className="text-xs text-ink-3">
                  মোট {totalPdfPages} পৃষ্ঠা · অন্য PDF দিতে এখানে ক্লিক করুন
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 py-2">
                <Upload size={28} className="text-brand" />
                <p className="text-sm font-bold text-ink">
                  এখানে PDF ড্র্যাগ করে ছাড়ুন বা ক্লিক করে ফাইল বাছাই করুন
                </p>
                <p className="text-xs text-ink-3">
                  ইংরেজি বই, গল্প বা যেকোনো ডিজিটাল PDF — সম্পূর্ণ ফ্রি (৳০)
                </p>
              </div>
            )}
          </div>

          {pdfDoc && totalPdfPages > 0 && (
            <div className="space-y-5 pt-2">
              {/* Book Metadata */}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block">
                  <span className="text-xs font-semibold text-ink-2">বইয়ের নাম *</span>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="যেমন: The Apology of Socrates"
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-paper px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-ink-2">লেখকের নাম (ঐচ্ছিক)</span>
                  <input
                    type="text"
                    value={author}
                    onChange={(e) => setAuthor(e.target.value)}
                    placeholder="যেমন: Plato"
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-paper px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-ink-2">ক্যাটাগরি</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as BookCategory)}
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-paper px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  >
                    <option value="story">Story (গল্প / সাহিত্য)</option>
                    <option value="nonfiction">Nonfiction (নন-ফিকশন)</option>
                    <option value="bcs">BCS (বিসিএস প্রস্তুতি)</option>
                    <option value="ielts">IELTS (আইইএলটিএস)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-xs font-semibold text-ink-2">লেভেল</span>
                  <select
                    value={level}
                    onChange={(e) => setLevel(e.target.value as BookLevel)}
                    className="mt-1 w-full rounded-xl border border-ink/15 bg-paper px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                  >
                    <option value="easy">Easy (সহজ)</option>
                    <option value="bcs">BCS (মাঝারি)</option>
                    <option value="advanced">Advanced (উচ্চতর)</option>
                  </select>
                </label>
              </div>

              {/* Visual Page Range Picker */}
              <div className="rounded-2xl border border-ink/10 bg-paper p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-ink">
                      পেজ রেঞ্জ সিলেক্ট করুন (মোট {totalPdfPages} পৃষ্ঠা)
                    </h3>
                    <p className="text-xs text-ink-3 mt-0.5">
                      কভার, সূচিপত্র বা শুরুর আজাইরা পেজ বাদ দিয়ে মূল লেখা যে পেজ থেকে শুরু সেটা Start দিন।
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPickTarget('start')}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors press ${
                        pickTarget === 'start'
                          ? 'bg-brand text-white'
                          : 'border border-ink/15 bg-surface text-ink-2'
                      }`}
                    >
                      শুরুর পেজ ধরুন
                    </button>
                    <button
                      type="button"
                      onClick={() => setPickTarget('end')}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors press ${
                        pickTarget === 'end'
                          ? 'bg-emerald-700 text-white'
                          : 'border border-ink/15 bg-surface text-ink-2'
                      }`}
                    >
                      শেষের পেজ ধরুন
                    </button>
                  </div>
                </div>

                {/* Direct Start / End Inputs */}
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-xs font-semibold text-ink-2">
                    <span>শুরুর পেজ (Start):</span>
                    <input
                      type="number"
                      min={1}
                      max={totalPdfPages}
                      value={startPage}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(Number(e.target.value) || 1, totalPdfPages))
                        setStartPage(val)
                        if (val > endPage) setEndPage(val)
                      }}
                      className="w-20 rounded-lg border border-ink/15 bg-surface px-2.5 py-1.5 text-sm font-bold text-ink"
                    />
                  </label>

                  <label className="flex items-center gap-2 text-xs font-semibold text-ink-2">
                    <span>শেষের পেজ (End):</span>
                    <input
                      type="number"
                      min={1}
                      max={totalPdfPages}
                      value={endPage}
                      onChange={(e) => {
                        const val = Math.max(1, Math.min(Number(e.target.value) || 1, totalPdfPages))
                        setEndPage(val)
                        if (val < startPage) setStartPage(val)
                      }}
                      className="w-20 rounded-lg border border-ink/15 bg-surface px-2.5 py-1.5 text-sm font-bold text-ink"
                    />
                  </label>

                  <span className="rounded-full bg-brand-50 px-2.5 py-1 text-[11px] font-bold text-brand">
                    নির্বাচিত: {Math.max(1, endPage - startPage + 1)} পৃষ্ঠা
                  </span>
                </div>

                {/* Paginated 0.3x Thumbnail Grid */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5 pt-1">
                  {thumbPages.map((pNum) => (
                    <PdfPageThumbnail
                      key={pNum}
                      pdfDoc={pdfDoc}
                      pageNumber={pNum}
                      isStart={pNum === startPage}
                      isEnd={pNum === endPage}
                      inRange={pNum >= startPage && pNum <= endPage}
                      onSelect={handleThumbSelect}
                    />
                  ))}
                </div>

                {totalThumbGridPages > 1 && (
                  <div className="flex items-center justify-between pt-2 border-t border-ink/10 text-xs">
                    <button
                      type="button"
                      disabled={thumbGridPage === 0}
                      onClick={() => setThumbGridPage((p) => Math.max(0, p - 1))}
                      className="inline-flex items-center gap-1 rounded-lg border border-ink/15 bg-surface px-2.5 py-1 font-semibold text-ink-2 disabled:opacity-40"
                    >
                      <ChevronLeft size={14} />
                      <span>আগের পেজগুলো</span>
                    </button>
                    <span className="text-ink-3 font-medium">
                      গ্রিড {thumbGridPage + 1} / {totalThumbGridPages}
                    </span>
                    <button
                      type="button"
                      disabled={thumbGridPage >= totalThumbGridPages - 1}
                      onClick={() =>
                        setThumbGridPage((p) =>
                          Math.min(totalThumbGridPages - 1, p + 1),
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-ink/15 bg-surface px-2.5 py-1 font-semibold text-ink-2 disabled:opacity-40"
                    >
                      <span>পরের পেজগুলো</span>
                      <ChevronRight size={14} />
                    </button>
                  </div>
                )}
              </div>

              {/* Optional Collapsible Chapter Hints */}
              <div className="rounded-xl border border-ink/10 bg-paper">
                <button
                  type="button"
                  onClick={() => setShowChapterHints((prev) => !prev)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 text-xs font-semibold text-ink-2"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <SlidersHorizontal size={14} />
                    <span>অধ্যায়ের পেজ (ঐচ্ছিক)</span>
                  </span>
                  {showChapterHints ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                {showChapterHints && (
                  <div className="px-3.5 pb-3.5 pt-1 border-t border-ink/10">
                    <p className="text-[11px] text-ink-3 mb-1.5">
                      অটো-স্প্লিট কাজ না করলে প্রতি লাইনে লিখুন: <code className="font-mono">অধ্যায়ের নাম | শুরুর পেজ</code> (যেমন <code className="font-mono">Chapter 1 | 7</code>)
                    </p>
                    <textarea
                      rows={3}
                      value={chapterHintsRaw}
                      onChange={(e) => setChapterHintsRaw(e.target.value)}
                      placeholder={'Chapter 1: Introduction | 7\nChapter 2: The Argument | 15'}
                      className="w-full rounded-xl border border-ink/15 bg-surface p-2.5 text-xs font-mono text-ink focus:border-brand focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* ONE Big Emerald Action Button */}
              <button
                type="button"
                onClick={() => void handleRunFreePipeline()}
                className="w-full rounded-2xl bg-brand py-3.5 px-5 text-sm font-bold text-white shadow-e2 hover:bg-brand/90 press flex items-center justify-center gap-2"
              >
                <Sparkles size={17} />
                <span>ফ্রি প্রসেস ও ড্রাফট তৈরি করুন (৳০)</span>
              </button>
            </div>
          )}
        </section>
      )}

      {/* ── STEP 2: Automatic All-in-One Pipeline Progress ─────────────────── */}
      {step === 'processing' && (
        <section className="rounded-card border border-ink/10 bg-surface p-6 sm:p-8 shadow-e1 text-center space-y-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand">
            ধাপ ২/৩ · সম্পূর্ণ অটোমেটিক প্রসেসিং (৳০)
          </span>
          <div className="flex justify-center">
            <Loader2 size={36} className="animate-spin text-brand" />
          </div>
          <div>
            <h3 className="text-base font-bold text-ink">{progressLabel}</h3>
            <p className="text-xs text-ink-3 mt-1">
              ট্যাব বন্ধ করবেন না — টেক্সট, ডায়াগ্রাম ক্রপ ও অধ্যায় একসাথে তৈরি হচ্ছে।
            </p>
          </div>
          <div className="max-w-md mx-auto">
            <div className="h-3 w-full overflow-hidden rounded-full bg-paper border border-ink/10">
              <div
                className="h-full bg-brand transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(4, progressPct))}%` }}
              />
            </div>
            <p className="mt-1.5 text-xs font-bold text-brand">{progressPct}%</p>
          </div>
        </section>
      )}

      {/* ── STEP 3: Review Summary, Diagram Fix & 1-Click Publish ─────────── */}
      {step === 'review' && activeBook && (
        <section className="space-y-4">
          {/* Amber warning if scanned image-only pages were encountered */}
          {lowTextPageCount > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 flex items-center gap-2">
              <AlertTriangle size={16} className="shrink-0 text-amber-600" />
              <span>
                {lowTextPageCount}টি পেজ স্ক্যান করা ছবির মতো — সেগুলো রিভিউ স্ক্রিনে ক্রপ করে বসাতে পারবেন।
              </span>
            </div>
          )}

          {/* Published Success Banner */}
          {justPublishedBookId === activeBook.id && (
            <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-emerald-900">
                <CheckCircle2 size={20} className="text-emerald-600 shrink-0" />
                <div>
                  <p className="text-sm font-bold">বইটি সফলভাবে পাবলিশ হয়েছে!</p>
                  <p className="text-xs text-emerald-700">
                    সব অধ্যায় এখন রিডারে পড়ার জন্য উন্মুক্ত।
                  </p>
                </div>
              </div>
              <Link
                to={`/book/${activeBook.id}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800 press"
              >
                <span>রিডারে বইটি খুলুন →</span>
              </Link>
            </div>
          )}

          {/* Top Publish Card */}
          <div className="rounded-card border border-ink/10 bg-surface p-4 sm:p-5 shadow-e1 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-3 py-1 text-[11px] font-bold text-brand mb-1.5">
                  ধাপ ৩/৩ · প্রিভিউ, ডায়াগ্রাম ফিক্স ও ১-ক্লিক পাবলিশ
                </span>
                <h3 className="text-base font-bold text-ink">{activeBook.title}</h3>
                <p className="text-xs text-ink-3">
                  {chapters.length} অধ্যায় · পৃষ্ঠা {activeBook.start_page ?? 1}–
                  {activeBook.end_page ?? activeBook.page_count ?? 1}
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handlePublishAllChapters()}
                disabled={publishingAll || chapters.length === 0}
                className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-bold text-white shadow-e2 hover:bg-brand/90 disabled:opacity-50 press"
              >
                {publishingAll ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={16} />
                )}
                <span>সব অধ্যায় একসাথে পাবলিশ করুন</span>
              </button>
            </div>

            {/* Chapters List */}
            <div className="space-y-2.5 pt-2 border-t border-ink/10">
              {chapters.map((entry) => {
                const words = countWordsInBlocks(
                  entry.draftBlocks.filter((b) => !b.hidden),
                )
                return (
                  <div
                    key={entry.chapter.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/10 bg-paper p-3.5"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-ink truncate">
                          {entry.chapter.idx}. {entry.chapter.title}
                        </span>
                        {entry.chapter.published_at && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            Published
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-[11px] text-ink-3">
                        <span>
                          পৃষ্ঠা {entry.chapter.start_page ?? '?'}–
                          {entry.chapter.end_page ?? '?'}
                        </span>
                        <span>{words.toLocaleString()} শব্দ</span>
                        <span className="inline-flex items-center gap-1">
                          <ImageIcon size={11} />
                          {entry.figureCount} ছবি/ডায়াগ্রাম
                        </span>
                        {entry.visualCount > 0 && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand tabular-nums">
                            <Code2 size={12} />
                            {entry.visualCount} SVG ({(entry.visualBytes / 1024).toFixed(1)} KB)
                          </span>
                        )}
                        {entry.quarantinedCount > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <EyeOff size={11} />
                            {entry.quarantinedCount} অটো-হাইড
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setReviewingChapterId(entry.chapter.id)}
                      className="rounded-xl border border-brand/30 bg-brand-50 px-3.5 py-2 text-xs font-bold text-brand hover:bg-brand/10 press"
                    >
                      রিভিউ / ডায়াগ্রাম ক্রপ করুন
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
