import {
  useState,
  useMemo,
  useRef,
  useCallback,
  type ReactNode,
} from 'react'
import { Link } from 'react-router-dom'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import {
  ArrowLeft,
  Save,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  EyeOff,
  ArrowUp,
  ArrowDown,
  Merge,
  Scissors,
  Crop,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Sparkles,
  ExternalLink,
  BookOpen,
  SkipForward,
  Loader2,
  ShieldCheck,
  Plus,
  Wand2,
  Code2,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import {
  compileDraftBlocksForPublish,
  countWordsInBlocks,
} from '../../lib/bookBlockCompiler'
import {
  applyCroppedFigureToBlocks,
  uploadAndRecordFigureAsset,
} from '../../lib/bookFigureAssets'
import {
  MAX_SVG_VISUAL_BYTES,
  autoFixSvgHardcodedColors,
  lintSvgHardcodedColors,
  sanitizeVisualSvg,
} from '../../lib/svgVisualSanitizer'
import BookBlockRenderer, {
  type ReaderThemeMode,
} from '../books/BookBlockRenderer'
import PdfPageCanvasCropper, {
  cropPdfPageRegion,
  type CropCompleteResult,
} from './PdfPageCanvasCropper'
import type {
  BookChapterRecord,
  BookRecord,
  ContentBlockBody,
  DraftContentBlock,
  HiddenReason,
} from '../../types/bookBlocks'

export interface BookChapterReviewEditorProps {
  book: BookRecord
  chapter: BookChapterRecord
  initialBlocks: DraftContentBlock[]
  pdfDoc: PDFDocumentProxy | null
  loadingPdf?: boolean
  publishedChapterCount: number
  onBack: () => void
  onChapterUpdated: (chapter: BookChapterRecord, latestDraftBlocks: DraftContentBlock[]) => void
  onBookUpdated: (book: BookRecord) => void
}

interface FlaggedIssue {
  blockId: string
  label: string
  page?: number
}

const BLOCK_TYPE_OPTIONS: Array<{ value: ContentBlockBody['type']; label: string }> = [
  { value: 'paragraph', label: 'Paragraph' },
  { value: 'heading', label: 'Heading' },
  { value: 'quote', label: 'Quote' },
  { value: 'list', label: 'List' },
  { value: 'box', label: 'Callout Box' },
  { value: 'figure', label: 'Figure' },
  { value: 'visual', label: 'SVG Visual' },
  { value: 'table', label: 'Table' },
  { value: 'divider', label: 'Divider' },
]

function countWordsSimple(text: string): number {
  const clean = text.trim()
  if (!clean) return 0
  return clean.split(/\s+/).length
}

function getBlockPreviewText(block: DraftContentBlock): string {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
      return block.text
    case 'quote':
      return block.text
    case 'list':
      return block.items.join('\n')
    case 'box':
      return block.paragraphs.join('\n\n')
    case 'figure':
      return block.caption || block.alt || ''
    case 'visual':
      return block.caption || block.title || '[SVG Visual]'
    case 'table':
      return block.rows.map((r) => r.join(' | ')).join('\n')
    case 'divider':
      return ''
  }
}

function convertBlockType(
  block: DraftContentBlock,
  nextType: ContentBlockBody['type'],
): DraftContentBlock {
  if (block.type === nextType) return block
  const baseMeta = {
    id: block.id,
    ...(block.hidden ? { hidden: block.hidden } : {}),
    ...(block.hiddenReason ? { hiddenReason: block.hiddenReason } : {}),
    ...(block.src ? { src: block.src } : {}),
  }
  const text = getBlockPreviewText(block).trim()

  switch (nextType) {
    case 'heading':
      return { ...baseMeta, type: 'heading', level: 2, text: text.replace(/\n+/g, ' ') }
    case 'paragraph':
      return { ...baseMeta, type: 'paragraph', text }
    case 'quote':
      return { ...baseMeta, type: 'quote', text }
    case 'list': {
      const items = text
        .split(/\r?\n/)
        .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim())
        .filter(Boolean)
      return {
        ...baseMeta,
        type: 'list',
        ordered: false,
        items: items.length > 0 ? items : [''],
      }
    }
    case 'box': {
      const paras = text
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean)
      return {
        ...baseMeta,
        type: 'box',
        paragraphs: paras.length > 0 ? paras : [''],
      }
    }
    case 'figure':
      return {
        ...baseMeta,
        type: 'figure',
        imageUrl: '',
        width: 800,
        height: 500,
        alt: text || 'Figure diagram',
        ...(text ? { caption: text } : {}),
      }
    case 'visual':
      return {
        ...baseMeta,
        type: 'visual',
        kind: 'svg',
        svg: '',
        title: text ? text.slice(0, 80) : 'Untitled diagram',
        ...(text ? { caption: text } : {}),
      }
    case 'table': {
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
      const rows = lines.map((line) =>
        line.includes('|')
          ? line.split('|').map((c) => c.trim())
          : [line],
      )
      return {
        ...baseMeta,
        type: 'table',
        rows: rows.length > 0 ? rows : [['']],
      }
    }
    case 'divider':
      return { ...baseMeta, type: 'divider' }
  }
}

function splitParagraphAtBestBoundary(text: string): [string, string] | null {
  const clean = text.trim()
  if (clean.length < 4) return null

  // 1. Explicit double-newline split entered by editor
  const explicitIdx = text.search(/\n\s*\n/)
  if (explicitIdx > 0) {
    const first = text.slice(0, explicitIdx).trim()
    const rest = text.slice(explicitIdx).replace(/^\s+/, '').trimEnd()
    if (first && rest) return [first, rest]
  }

  // 2. Single newline split if present
  const singleNlIdx = text.indexOf('\n')
  if (singleNlIdx > 0 && singleNlIdx < text.length - 1) {
    const first = text.slice(0, singleNlIdx).trim()
    const rest = text.slice(singleNlIdx + 1).trim()
    if (first && rest) return [first, rest]
  }

  // 3. Sentence boundary closest to midpoint
  const mid = Math.floor(clean.length / 2)
  const sentMatches = Array.from(clean.matchAll(/[.!?…"”’)]\s+/g))
  let bestSplit = -1
  let bestDist = Number.POSITIVE_INFINITY
  for (const m of sentMatches) {
    if (m.index === undefined) continue
    const endPos = m.index + m[0].length
    const dist = Math.abs(endPos - mid)
    if (dist < bestDist && endPos > 2 && endPos < clean.length - 2) {
      bestDist = dist
      bestSplit = endPos
    }
  }

  if (bestSplit === -1) {
    // 4. Nearest space to midpoint
    const rightSpace = clean.indexOf(' ', mid)
    const leftSpace = clean.lastIndexOf(' ', mid)
    if (rightSpace !== -1 && (leftSpace === -1 || rightSpace - mid <= mid - leftSpace)) {
      bestSplit = rightSpace + 1
    } else if (leftSpace > 0) {
      bestSplit = leftSpace + 1
    }
  }

  if (bestSplit <= 0 || bestSplit >= clean.length) return null
  const left = clean.slice(0, bestSplit).trim()
  const right = clean.slice(bestSplit).trim()
  if (!left || !right) return null
  return [left, right]
}

function HiddenReasonBadge({ reason }: { reason?: HiddenReason }) {
  const map: Record<HiddenReason, string> = {
    'front-matter': 'bg-gold-soft text-gold-ink border-gold/25',
    'back-matter': 'bg-gold-soft text-gold-ink border-gold/25',
    junk: 'bg-terra-soft text-terra border-terra/25',
    footnote: 'bg-surface-2 text-ink-2 border-ink/15',
    'diagram-label': 'bg-brand-50 text-brand border-brand/20',
    manual: 'bg-surface-2 text-ink-3 border-ink/15',
  }
  const r: HiddenReason = reason ?? 'manual'
  return (
    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${map[r]}`}>
      {r}
    </span>
  )
}

type VisualDraftBlock = Extract<DraftContentBlock, { type: 'visual' }>

const VISUAL_PREVIEW_THEMES: Array<{
  mode: ReaderThemeMode
  label: string
  cardClass: string
}> = [
  { mode: 'paper', label: 'Paper', cardClass: 'bg-paper text-ink border-ink/10' },
  {
    mode: 'sepia',
    label: 'Sepia',
    cardClass: 'bg-[#F3E9D2] text-[#3B2F22] border-[#3B2F22]/15',
  },
  {
    mode: 'night',
    label: 'Night',
    cardClass: 'bg-[#141917] text-[#E6ECE8] border-[#E6ECE8]/15',
  },
]

function parseKeyTermsInput(raw: string): string[] | undefined {
  const terms = raw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean)
  return terms.length > 0 ? terms : undefined
}

function VisualBlockEditor({
  block,
  onChange,
}: {
  block: VisualDraftBlock
  onChange: (next: VisualDraftBlock) => void
}) {
  const [keyTermsDraft, setKeyTermsDraft] = useState(
    () => block.keyTerms?.join(', ') ?? '',
  )

  const rawBytes = useMemo(
    () => new TextEncoder().encode(block.svg || '').length,
    [block.svg],
  )
  const sanitized = useMemo(
    () => (block.svg.trim() ? sanitizeVisualSvg(block.svg) : null),
    [block.svg],
  )
  const colorLint = useMemo(
    () => (block.svg.trim() ? lintSvgHardcodedColors(block.svg) : { count: 0, samples: [] }),
    [block.svg],
  )

  const previewBlocks = useMemo<DraftContentBlock[]>(() => {
    if (!sanitized || !sanitized.ok) return []
    return [
      {
        id: `${block.id}_preview`,
        type: 'visual',
        kind: 'svg',
        svg: sanitized.svg,
        title: block.title,
        ...(block.ref?.trim() ? { ref: block.ref.trim() } : {}),
        ...(block.caption?.trim() ? { caption: block.caption.trim() } : {}),
        ...(block.keyTerms && block.keyTerms.length > 0
          ? { keyTerms: block.keyTerms }
          : {}),
        ...(sanitized.aspectRatio ?? block.aspectRatio
          ? { aspectRatio: sanitized.aspectRatio ?? block.aspectRatio }
          : {}),
      },
    ]
  }, [block.id, block.title, block.ref, block.caption, block.keyTerms, block.aspectRatio, sanitized])

  const kbUsed = (rawBytes / 1024).toFixed(1)
  const kbMax = (MAX_SVG_VISUAL_BYTES / 1024).toFixed(0)
  const isOverLimit = rawBytes > MAX_SVG_VISUAL_BYTES

  const handleSvgChange = (nextSvg: string) => {
    const check = nextSvg.trim() ? sanitizeVisualSvg(nextSvg) : null
    onChange({
      ...block,
      svg: nextSvg,
      aspectRatio: check && check.ok ? (check.aspectRatio ?? undefined) : undefined,
    })
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <input
          type="text"
          value={block.title}
          onChange={(e) => onChange({ ...block, title: e.target.value })}
          placeholder="Accessible diagram title *"
          aria-label="Diagram title"
          className="px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper text-xs text-ink focus:outline-none focus:border-brand"
        />
        <input
          type="text"
          value={block.ref ?? ''}
          onChange={(e) =>
            onChange({ ...block, ref: e.target.value || undefined })
          }
          placeholder="Ref label (ঐচ্ছিক, যেমন Figure 2.1)"
          aria-label="Diagram reference"
          className="px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper text-xs text-ink focus:outline-none focus:border-brand"
        />
      </div>

      <input
        type="text"
        value={block.caption ?? ''}
        onChange={(e) =>
          onChange({ ...block, caption: e.target.value || undefined })
        }
        placeholder="Caption (ঐচ্ছিক — খালি রাখলে রিডারে দেখাবে না)"
        aria-label="Diagram caption"
        className="w-full px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper text-xs text-ink focus:outline-none focus:border-brand"
      />

      <input
        type="text"
        value={keyTermsDraft}
        onChange={(e) => {
          const val = e.target.value
          setKeyTermsDraft(val)
          onChange({ ...block, keyTerms: parseKeyTermsInput(val) })
        }}
        placeholder="Key terms comma দিয়ে (ঐচ্ছিক, যেমন rhetoric, logos, ethos)"
        aria-label="Diagram key terms"
        className="w-full px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper text-xs text-ink focus:outline-none focus:border-brand"
      />

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-ink-2">
            <Code2 size={13} className="text-brand" />
            <span>Inline SVG Code (&lt;svg&gt;...&lt;/svg&gt;)</span>
          </span>
          <span
            className={`font-semibold tabular-nums ${
              isOverLimit ? 'text-terra' : 'text-ink-2'
            }`}
          >
            {kbUsed} KB / {kbMax} KB
          </span>
        </div>

        <textarea
          rows={6}
          value={block.svg}
          onChange={(e) => handleSvgChange(e.target.value)}
          placeholder='<svg viewBox="0 0 600 260" xmlns="http://www.w3.org/2000/svg">...</svg>'
          spellCheck={false}
          className="w-full px-2.5 py-2 rounded-lg border border-ink/15 bg-paper font-mono text-xs text-ink leading-relaxed focus:outline-none focus:border-brand"
        />
      </div>

      {sanitized && !sanitized.ok && (
        <div className="p-2.5 rounded-xl bg-terra-soft border border-terra/25 text-xs font-semibold text-terra flex items-center gap-2">
          <AlertCircle size={14} className="shrink-0" />
          <span>{sanitized.error}</span>
        </div>
      )}

      {colorLint.count > 0 && (
        <div className="p-2.5 rounded-xl bg-gold-soft border border-gold/25 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-gold-ink font-medium space-y-0.5 min-w-0">
            <p className="font-semibold flex items-center gap-1.5">
              <AlertTriangle size={13} className="shrink-0" />
              <span>
                {colorLint.count}টি হার্ডকোডেড রঙ পাওয়া গেছে (থিম অটো-অ্যাডাপ্ট হবে না)
              </span>
            </p>
            <p className="font-mono text-xs opacity-80 truncate">
              {colorLint.samples.join(', ')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleSvgChange(autoFixSvgHardcodedColors(block.svg))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-brand text-white text-xs font-semibold shrink-0 press"
          >
            <Wand2 size={12} />
            <span>Auto-Fix Colors</span>
          </button>
        </div>
      )}

      {previewBlocks.length > 0 && (
        <div className="space-y-2 pt-1">
          <p className="text-xs font-semibold text-ink-2">
            ৩-থিম লাইভ প্রিভিউ (Paper · Sepia · Night)
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {VISUAL_PREVIEW_THEMES.map((th) => (
              <div
                key={th.mode}
                className={`rounded-xl border p-2.5 ${th.cardClass}`}
              >
                <p className="text-xs font-semibold opacity-75 mb-1">
                  {th.label}
                </p>
                <BookBlockRenderer
                  blocks={previewBlocks}
                  onWordTap={() => {}}
                  theme={th.mode}
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default function BookChapterReviewEditor({
  book,
  chapter,
  initialBlocks,
  pdfDoc,
  loadingPdf = false,
  publishedChapterCount,
  onBack,
  onChapterUpdated,
  onBookUpdated,
}: BookChapterReviewEditorProps) {
  const [chapterTitle, setChapterTitle] = useState(chapter.title)
  const [blocks, setBlocks] = useState<DraftContentBlock[]>(initialBlocks)
  const [isDirty, setIsDirty] = useState(false)
  const [savedAtLabel, setSavedAtLabel] = useState<string | null>(null)
  const [savingDraft, setSavingDraft] = useState(false)
  const [publishingChapter, setPublishingChapter] = useState(false)

  const [mode, setMode] = useState<'edit' | 'preview'>('edit')
  const [mobilePane, setMobilePane] = useState<'blocks' | 'pdf'>('blocks')
  const [previewTheme, setPreviewTheme] = useState<ReaderThemeMode>('paper')
  const [previewTapWord, setPreviewTapWord] = useState<string | null>(null)

  const [focusedBlockId, setFocusedBlockId] = useState<string | null>(
    () => initialBlocks.find((b) => !b.hidden)?.id ?? null,
  )
  const [activePdfPage, setActivePdfPage] = useState<number>(
    () =>
      initialBlocks.find((b) => !b.hidden && b.src?.page)?.src?.page ??
      chapter.start_page ??
      book.start_page ??
      1,
  )
  const [showQuarantine, setShowQuarantine] = useState(false)

  // Cropping & auto-crop states
  const [cropBusy, setCropBusy] = useState(false)
  const [recropFigureId, setRecropFigureId] = useState<string | null>(null)
  const [drawTriggerNonce, setDrawTriggerNonce] = useState(0)

  // Rights confirmation & feedback
  const [rightsChecked, setRightsChecked] = useState(book.rights_confirmed)
  const [confirmingRights, setConfirmingRights] = useState(false)
  const [updatingVisibility, setUpdatingVisibility] = useState(false)
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null)

  const blockElementRefs = useRef<Map<string, HTMLDivElement>>(new Map())

  const registerBlockRef = useCallback(
    (id: string) => (el: HTMLDivElement | null) => {
      if (el) blockElementRefs.current.set(id, el)
      else blockElementRefs.current.delete(id)
    },
    [],
  )

  const visibleEntries = useMemo(() => {
    const arr: Array<{ block: DraftContentBlock; fullIndex: number }> = []
    blocks.forEach((block, fullIndex) => {
      if (!block.hidden) arr.push({ block, fullIndex })
    })
    return arr
  }, [blocks])

  const hiddenEntries = useMemo(() => {
    const arr: Array<{ block: DraftContentBlock; fullIndex: number }> = []
    blocks.forEach((block, fullIndex) => {
      if (block.hidden) arr.push({ block, fullIndex })
    })
    return arr
  }, [blocks])

  const issues = useMemo<FlaggedIssue[]>(() => {
    const list: FlaggedIssue[] = []
    for (const { block } of visibleEntries) {
      if (block.type === 'figure' && !block.imageUrl) {
        list.push({
          blockId: block.id,
          label: 'Uncropped figure',
          page: block.src?.page,
        })
        continue
      }
      if (block.type === 'visual') {
        const res = sanitizeVisualSvg(block.svg)
        if (!res.ok) {
          list.push({
            blockId: block.id,
            label: 'Invalid or empty SVG visual',
            page: block.src?.page,
          })
          continue
        }
      }
      if (block.type === 'paragraph') {
        const wc = countWordsSimple(block.text)
        if (wc > 250) {
          list.push({
            blockId: block.id,
            label: `Oversized paragraph (${wc}w)`,
            page: block.src?.page,
          })
          continue
        }
        if (wc > 0 && wc < 4) {
          list.push({
            blockId: block.id,
            label: `Tiny fragment (${wc}w)`,
            page: block.src?.page,
          })
          continue
        }
      }
      if (block.src?.confidence !== undefined && block.src.confidence < 0.75) {
        list.push({
          blockId: block.id,
          label: `Low OCR confidence (${Math.round(block.src.confidence * 100)}%)`,
          page: block.src.page,
        })
      }
    }
    return list
  }, [visibleEntries])

  const issueByBlockId = useMemo(() => {
    const map = new Map<string, FlaggedIssue>()
    for (const issue of issues) map.set(issue.blockId, issue)
    return map
  }, [issues])

  const focusedBlock = useMemo(
    () => blocks.find((b) => b.id === focusedBlockId) ?? null,
    [blocks, focusedBlockId],
  )

  const highlightBbox = useMemo(() => {
    if (!focusedBlock?.src) return undefined
    if (focusedBlock.src.page !== activePdfPage) return undefined
    return focusedBlock.src.bbox
  }, [focusedBlock, activePdfPage])

  const compiledPreviewBlocks = useMemo(
    () => compileDraftBlocksForPublish(blocks),
    [blocks],
  )

  const updateBlocks = useCallback(
    (updater: (prev: DraftContentBlock[]) => DraftContentBlock[]) => {
      setBlocks((prev) => updater(prev))
      setIsDirty(true)
    },
    [],
  )

  const focusBlock = (block: DraftContentBlock) => {
    setFocusedBlockId(block.id)
    if (block.src?.page) {
      setActivePdfPage(block.src.page)
    }
  }

  const handleNextIssue = () => {
    if (issues.length === 0) return
    setMode('edit')
    setMobilePane('blocks')

    const visibleIdxMap = new Map<string, number>()
    visibleEntries.forEach(({ block }, idx) => visibleIdxMap.set(block.id, idx))

    const curVisIdx = focusedBlockId ? (visibleIdxMap.get(focusedBlockId) ?? -1) : -1
    const nextIssue =
      issues.find((iss) => (visibleIdxMap.get(iss.blockId) ?? -1) > curVisIdx) ??
      issues[0]

    const targetBlock = blocks.find((b) => b.id === nextIssue.blockId)
    if (!targetBlock) return
    focusBlock(targetBlock)

    requestAnimationFrame(() => {
      blockElementRefs.current
        .get(targetBlock.id)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }

  const handleSaveDraft = async (): Promise<boolean> => {
    setSavingDraft(true)
    setFeedback(null)
    try {
      const nowIso = new Date().toISOString()
      const cleanTitle = chapterTitle.trim() || chapter.title
      const nextWordCount = countWordsInBlocks(blocks)

      const [draftRes, chapRes] = await Promise.all([
        supabase
          .from('book_chapter_drafts')
          .upsert(
            {
              chapter_id: chapter.id,
              blocks,
              updated_at: nowIso,
            },
            { onConflict: 'chapter_id' },
          ),
        supabase
          .from('book_chapters')
          .update({
            title: cleanTitle,
            word_count: nextWordCount,
          })
          .eq('id', chapter.id)
          .select('*')
          .single(),
      ])

      if (draftRes.error) throw draftRes.error
      if (chapRes.error) throw chapRes.error

      setIsDirty(false)
      setSavedAtLabel(
        new Date(nowIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      )
      if (chapRes.data) {
        onChapterUpdated(chapRes.data as BookChapterRecord, blocks)
      }
      setFeedback({ ok: true, msg: 'ড্রাফট সেভ হয়েছে।' })
      return true
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'ড্রাফট সেভ করা যায়নি।',
      })
      return false
    } finally {
      setSavingDraft(false)
    }
  }

  const persistCroppedFigureAndQuarantineLabels = async (
    result: CropCompleteResult,
    targetFigureId: string | null,
  ) => {
    const publicUrl = await uploadAndRecordFigureAsset({
      bookId: book.id,
      chapterId: chapter.id,
      page: result.page,
      blob: result.blob,
      width: result.width,
      height: result.height,
      bbox: result.bbox,
    })

    const outcome = applyCroppedFigureToBlocks({
      blocks,
      targetFigureId,
      insertAfterBlockId: focusedBlockId,
      imageUrl: publicUrl,
      width: result.width,
      height: result.height,
      page: result.page,
      bbox: result.bbox,
    })

    updateBlocks(() => outcome.blocks)
    setFocusedBlockId(outcome.figureId)
    setRecropFigureId(null)
    setFeedback({
      ok: true,
      msg: `Cropped figure & quarantined ${outcome.quarantinedCount} overlapping diagram labels`,
    })
  }

  const handleRightPaneCropComplete = async (result: CropCompleteResult) => {
    setCropBusy(true)
    setFeedback(null)
    try {
      await persistCroppedFigureAndQuarantineLabels(result, recropFigureId)
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Figure upload failed',
      })
    } finally {
      setCropBusy(false)
    }
  }

  const handleAutoCropFigure = async (block: DraftContentBlock) => {
    if (block.type !== 'figure' || !block.src?.bbox || !pdfDoc) return
    setCropBusy(true)
    setFeedback(null)
    try {
      const { blob, width, height } = await cropPdfPageRegion(
        pdfDoc,
        block.src.page,
        block.src.bbox,
        2.5,
      )
      await persistCroppedFigureAndQuarantineLabels(
        {
          blob,
          width,
          height,
          bbox: block.src.bbox,
          page: block.src.page,
        },
        block.id,
      )
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Auto-crop failed',
      })
    } finally {
      setCropBusy(false)
    }
  }

  const handleConfirmRights = async (checked: boolean) => {
    setRightsChecked(checked)
    if (!checked || book.rights_confirmed) return
    setConfirmingRights(true)
    setFeedback(null)
    try {
      const { data, error } = await supabase
        .from('books')
        .update({
          rights_confirmed: true,
          updated_at: new Date().toISOString(),
        })
        .eq('id', book.id)
        .select('*')
        .single()

      if (error) throw error
      if (data) onBookUpdated(data as BookRecord)
    } catch (err) {
      setRightsChecked(false)
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Rights confirmation could not be saved.',
      })
    } finally {
      setConfirmingRights(false)
    }
  }

  const handlePublishChapter = async () => {
    if (!book.rights_confirmed && !rightsChecked) {
      setFeedback({
        ok: false,
        msg: 'প্রকাশ করার আগে নিচের কপিরাইট / ওপেন লাইসেন্স নিশ্চিতকরণ চেকবক্সে টিক দিন।',
      })
      return
    }

    setPublishingChapter(true)
    setFeedback(null)
    try {
      const nowIso = new Date().toISOString()

      if (!book.rights_confirmed && rightsChecked) {
        const { data: rightsBook, error: rightsErr } = await supabase
          .from('books')
          .update({ rights_confirmed: true, updated_at: nowIso })
          .eq('id', book.id)
          .select('*')
          .single()
        if (rightsErr) throw rightsErr
        if (rightsBook) onBookUpdated(rightsBook as BookRecord)
      }

      // 1. Save latest draft blocks
      const { error: draftErr } = await supabase
        .from('book_chapter_drafts')
        .upsert(
          {
            chapter_id: chapter.id,
            blocks,
            updated_at: nowIso,
          },
          { onConflict: 'chapter_id' },
        )
      if (draftErr) throw draftErr

      // 2. Compile reader-safe blocks & compute word count
      const publishedBlocks = compileDraftBlocksForPublish(blocks)
      const wordCount = countWordsInBlocks(publishedBlocks)
      const cleanTitle = chapterTitle.trim() || chapter.title

      // 3. Publish chapter row
      const { data: updatedChap, error: chapErr } = await supabase
        .from('book_chapters')
        .update({
          title: cleanTitle,
          published_blocks: publishedBlocks,
          word_count: wordCount,
          published_at: nowIso,
        })
        .eq('id', chapter.id)
        .select('*')
        .single()

      if (chapErr || !updatedChap) {
        throw chapErr || new Error('Chapter publish failed')
      }

      setIsDirty(false)
      setSavedAtLabel(
        new Date(nowIso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      )
      onChapterUpdated(updatedChap as BookChapterRecord, blocks)
      setFeedback({
        ok: true,
        msg: `অধ্যায় "${cleanTitle}" প্রকাশিত হয়েছে (${wordCount} শব্দ, ${publishedBlocks.length} ব্লক)!`,
      })
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'অধ্যায় পাবলিশ করা যায়নি।',
      })
    } finally {
      setPublishingChapter(false)
    }
  }

  const handleToggleBookVisibility = async () => {
    const nextPublished = book.status !== 'published'
    if (nextPublished) {
      if (!book.rights_confirmed && !rightsChecked) {
        setFeedback({
          ok: false,
          msg: 'বই লাইভ করার আগে কপিরাইট নিশ্চিতকরণ চেকবক্সে টিক দিন।',
        })
        return
      }
      if (publishedChapterCount === 0 && !chapter.published_at) {
        setFeedback({
          ok: false,
          msg: 'বই লাইভ করার আগে কমপক্ষে ১টি অধ্যায় পাবলিশ করুন।',
        })
        return
      }
    }

    setUpdatingVisibility(true)
    setFeedback(null)
    try {
      const nowIso = new Date().toISOString()
      const { data, error } = await supabase
        .from('books')
        .update({
          status: nextPublished ? 'published' : 'review',
          published_at: nextPublished ? book.published_at || nowIso : null,
          updated_at: nowIso,
        })
        .eq('id', book.id)
        .select('*')
        .single()

      if (error) throw error
      if (data) onBookUpdated(data as BookRecord)
      setFeedback({
        ok: true,
        msg: nextPublished
          ? 'বইটি এখন Reading Portal-এ পাঠকদের জন্য লাইভ হয়েছে!'
          : 'বইটি Draft / Review অবস্থায় নামানো হয়েছে।',
      })
    } catch (err) {
      setFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'বইয়ের ভিজিবিলিটি আপডেট করা যায়নি।',
      })
    } finally {
      setUpdatingVisibility(false)
    }
  }

  // Per-block mutators
  const mutateBlockAt = (fullIndex: number, nextBlock: DraftContentBlock) => {
    updateBlocks((prev) => prev.map((b, i) => (i === fullIndex ? nextBlock : b)))
  }

  const moveVisibleBlock = (visiblePos: number, direction: -1 | 1) => {
    const targetVisPos = visiblePos + direction
    if (targetVisPos < 0 || targetVisPos >= visibleEntries.length) return
    const idxA = visibleEntries[visiblePos].fullIndex
    const idxB = visibleEntries[targetVisPos].fullIndex
    updateBlocks((prev) => {
      const copy = [...prev]
      const temp = copy[idxA]
      copy[idxA] = copy[idxB]
      copy[idxB] = temp
      return copy
    })
  }

  const handleMergeUp = (visiblePos: number) => {
    if (visiblePos <= 0) return
    const prevEntry = visibleEntries[visiblePos - 1]
    const curEntry = visibleEntries[visiblePos]
    if (prevEntry.block.type !== 'paragraph' || curEntry.block.type !== 'paragraph') {
      return
    }
    const leftText = prevEntry.block.text.trimEnd()
    const rightText = curEntry.block.text.trimStart()
    const joined = leftText && rightText ? `${leftText} ${rightText}` : leftText || rightText
    const delta = leftText ? leftText.length + 1 : 0
    const leftMarks = prevEntry.block.marks ?? []
    const rightTrimShift = curEntry.block.text.length - rightText.length
    const rightMarks = (curEntry.block.marks ?? [])
      .map((m) => ({
        start: Math.max(0, m.start - rightTrimShift) + delta,
        end: Math.max(0, m.end - rightTrimShift) + delta,
        style: m.style,
      }))
      .filter((m) => m.end > m.start)
    const combinedMarks = [...leftMarks, ...rightMarks]

    updateBlocks((prev) =>
      prev
        .map((b, i) => {
          if (i !== prevEntry.fullIndex || b.type !== 'paragraph') return b
          return {
            ...b,
            text: joined,
            ...(combinedMarks.length > 0 ? { marks: combinedMarks } : { marks: undefined }),
          }
        })
        .filter((_, i) => i !== curEntry.fullIndex),
    )
    setFocusedBlockId(prevEntry.block.id)
  }

  const handleSplitBlock = (fullIndex: number) => {
    const target = blocks[fullIndex]
    if (!target || target.type !== 'paragraph') return
    const split = splitParagraphAtBestBoundary(target.text)
    if (!split) return
    const [partA, partB] = split

    const splitPoint = target.text.indexOf(partB)
    const marksA = target.marks
      ?.filter((m) => m.start < partA.length)
      .map((m) => ({
        start: m.start,
        end: Math.min(m.end, partA.length),
        style: m.style,
      }))
      .filter((m) => m.end > m.start)
    const marksB = target.marks
      ?.filter((m) => splitPoint >= 0 && m.end > splitPoint)
      .map((m) => ({
        start: Math.max(0, m.start - splitPoint),
        end: m.end - splitPoint,
        style: m.style,
      }))
      .filter((m) => m.end > m.start)

    const newId = `${target.id}_s${Date.now().toString(36)}`
    const blockA: DraftContentBlock = {
      ...target,
      text: partA,
      ...(marksA && marksA.length > 0 ? { marks: marksA } : { marks: undefined }),
    }
    const blockB: DraftContentBlock = {
      ...target,
      id: newId,
      text: partB,
      ...(marksB && marksB.length > 0 ? { marks: marksB } : { marks: undefined }),
    }

    updateBlocks((prev) => [
      ...prev.slice(0, fullIndex),
      blockA,
      blockB,
      ...prev.slice(fullIndex + 1),
    ])
    setFocusedBlockId(newId)
  }

  const handleHideBefore = (fullIndex: number) => {
    updateBlocks((prev) =>
      prev.map((b, i) =>
        i < fullIndex && !b.hidden
          ? { ...b, hidden: true, hiddenReason: 'front-matter' }
          : b,
      ),
    )
  }

  const handleHideAfter = (fullIndex: number) => {
    updateBlocks((prev) =>
      prev.map((b, i) =>
        i > fullIndex && !b.hidden
          ? { ...b, hidden: true, hiddenReason: 'back-matter' }
          : b,
      ),
    )
  }

  const handleRestoreBlock = (fullIndex: number) => {
    updateBlocks((prev) =>
      prev.map((b, i) => {
        if (i !== fullIndex) return b
        const copy = { ...b }
        delete copy.hidden
        delete copy.hiddenReason
        return copy
      }),
    )
  }

  const handleInsertSvgVisual = () => {
    const newId = `vis_${Date.now().toString(36)}`
    const newBlock: DraftContentBlock = {
      id: newId,
      type: 'visual',
      kind: 'svg',
      svg: '',
      title: 'Diagram',
    }

    updateBlocks((prev) => {
      const idx = focusedBlockId
        ? prev.findIndex((b) => b.id === focusedBlockId)
        : -1
      if (idx >= 0) {
        return [...prev.slice(0, idx + 1), newBlock, ...prev.slice(idx + 1)]
      }
      return [...prev, newBlock]
    })

    setMode('edit')
    setMobilePane('blocks')
    setFocusedBlockId(newId)
    requestAnimationFrame(() => {
      blockElementRefs.current
        .get(newId)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
  }

  const renderBlockInlineEditor = (block: DraftContentBlock, fullIndex: number): ReactNode => {
    switch (block.type) {
      case 'heading':
        return (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <select
                value={block.level}
                onChange={(e) => {
                  const lv = Number.parseInt(e.target.value, 10)
                  mutateBlockAt(fullIndex, {
                    ...block,
                    level: lv === 3 ? 3 : lv === 4 ? 4 : 2,
                  })
                }}
                className="px-2 py-1 rounded-lg border border-ink/15 bg-paper text-xs font-semibold text-ink"
              >
                <option value={2}>H2</option>
                <option value={3}>H3</option>
                <option value={4}>H4</option>
              </select>
              <input
                type="text"
                value={block.text}
                onChange={(e) =>
                  mutateBlockAt(fullIndex, { ...block, text: e.target.value })
                }
                className="flex-1 px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper font-serif font-semibold text-sm text-ink focus:outline-none focus:border-brand"
              />
            </div>
          </div>
        )

      case 'paragraph': {
        const rows = Math.max(2, Math.min(10, Math.ceil(block.text.length / 72)))
        return (
          <textarea
            rows={rows}
            value={block.text}
            onChange={(e) => {
              const nextText = e.target.value
              const validMarks = block.marks?.filter(
                (m) => m.start >= 0 && m.end <= nextText.length && m.end > m.start,
              )
              mutateBlockAt(fullIndex, {
                ...block,
                text: nextText,
                ...(validMarks && validMarks.length > 0
                  ? { marks: validMarks }
                  : { marks: undefined }),
              })
            }}
            className="w-full px-2.5 py-2 rounded-lg border border-ink/15 bg-paper font-serif text-sm text-ink leading-relaxed focus:outline-none focus:border-brand"
          />
        )
      }

      case 'quote':
        return (
          <div className="space-y-2">
            <textarea
              rows={3}
              value={block.text}
              onChange={(e) =>
                mutateBlockAt(fullIndex, { ...block, text: e.target.value })
              }
              className="w-full px-2.5 py-2 rounded-lg border border-ink/15 bg-paper font-serif italic text-sm text-ink focus:outline-none focus:border-brand"
            />
            <input
              type="text"
              value={block.attribution ?? ''}
              onChange={(e) =>
                mutateBlockAt(fullIndex, {
                  ...block,
                  attribution: e.target.value || undefined,
                })
              }
              placeholder="Attribution (ঐচ্ছিক, যেমন Socrates)"
              className="w-full px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper text-xs text-ink-2 focus:outline-none focus:border-brand"
            />
          </div>
        )

      case 'list':
        return (
          <div className="space-y-2">
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-2">
              <input
                type="checkbox"
                checked={block.ordered}
                onChange={(e) =>
                  mutateBlockAt(fullIndex, { ...block, ordered: e.target.checked })
                }
                className="rounded border-ink/30 text-brand"
              />
              <span>Ordered numbered list (1, 2, 3...)</span>
            </label>
            <textarea
              rows={Math.max(3, block.items.length)}
              value={block.items.join('\n')}
              onChange={(e) =>
                mutateBlockAt(fullIndex, {
                  ...block,
                  items: e.target.value.split(/\r?\n/),
                })
              }
              placeholder="প্রতি লাইনে একটি আইটেম"
              className="w-full px-2.5 py-2 rounded-lg border border-ink/15 bg-paper font-serif text-xs text-ink leading-relaxed focus:outline-none focus:border-brand"
            />
          </div>
        )

      case 'box':
        return (
          <div className="space-y-2">
            <input
              type="text"
              value={block.title ?? ''}
              onChange={(e) =>
                mutateBlockAt(fullIndex, {
                  ...block,
                  title: e.target.value || undefined,
                })
              }
              placeholder="Box title (ঐচ্ছিক)"
              className="w-full px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper text-xs font-semibold text-ink focus:outline-none focus:border-brand"
            />
            <textarea
              rows={Math.max(2, block.paragraphs.length + 1)}
              value={block.paragraphs.join('\n\n')}
              onChange={(e) =>
                mutateBlockAt(fullIndex, {
                  ...block,
                  paragraphs: e.target.value.split(/\n\s*\n/),
                })
              }
              placeholder="প্যারাগ্রাফ আলাদা করতে খালি লাইন দিন"
              className="w-full px-2.5 py-2 rounded-lg border border-ink/15 bg-paper font-serif text-xs text-ink leading-relaxed focus:outline-none focus:border-brand"
            />
          </div>
        )

      case 'figure':
        return (
          <div className="space-y-2.5">
            {block.imageUrl ? (
              <div className="flex flex-wrap items-start gap-3 p-2.5 rounded-xl bg-paper border border-ink/10">
                <img
                  src={block.imageUrl}
                  alt={block.alt}
                  className="w-24 h-24 object-contain rounded-lg border border-ink/10 bg-white shrink-0"
                />
                <div className="space-y-1.5 flex-1 min-w-[160px]">
                  <p className="text-[11px] font-semibold text-brand tabular-nums">
                    Cropped ✓ · {block.width}×{block.height}px
                  </p>
                  <button
                    type="button"
                    disabled={!pdfDoc || cropBusy}
                    onClick={() => {
                      setRecropFigureId(block.id)
                      if (block.src?.page) setActivePdfPage(block.src.page)
                      setDrawTriggerNonce((n) => n + 1)
                      setMobilePane('pdf')
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-surface border border-brand/30 text-xs font-semibold text-brand press disabled:opacity-40"
                  >
                    <Crop size={12} />
                    <span>Re-crop from PDF</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-gold-soft border border-gold/25 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-gold-ink">
                  Uncropped diagram placeholder
                </span>
                <div className="flex items-center gap-1.5">
                  {block.src?.bbox && (
                    <button
                      type="button"
                      disabled={!pdfDoc || cropBusy}
                      onClick={() => handleAutoCropFigure(block)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-brand text-white font-semibold press disabled:opacity-40"
                    >
                      {cropBusy ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <Sparkles size={12} />
                      )}
                      <span>Auto-Crop from PDF</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!pdfDoc || cropBusy}
                    onClick={() => {
                      setRecropFigureId(block.id)
                      if (block.src?.page) setActivePdfPage(block.src.page)
                      setDrawTriggerNonce((n) => n + 1)
                      setMobilePane('pdf')
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-surface border border-ink/15 text-ink font-semibold press disabled:opacity-40"
                  >
                    <Crop size={12} />
                    <span>Draw Crop</span>
                  </button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={block.ref ?? ''}
                onChange={(e) =>
                  mutateBlockAt(fullIndex, {
                    ...block,
                    ref: e.target.value || undefined,
                  })
                }
                placeholder="Ref badge (e.g. Figure 2.1)"
                className="px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper text-xs text-ink focus:outline-none focus:border-brand"
              />
              <input
                type="text"
                value={block.alt}
                onChange={(e) =>
                  mutateBlockAt(fullIndex, { ...block, alt: e.target.value })
                }
                placeholder="Alt text *"
                className="px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper text-xs text-ink focus:outline-none focus:border-brand"
              />
            </div>
            <input
              type="text"
              value={block.caption ?? ''}
              onChange={(e) =>
                mutateBlockAt(fullIndex, {
                  ...block,
                  caption: e.target.value || undefined,
                })
              }
              placeholder="Figure caption (ঐচ্ছিক)"
              className="w-full px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper text-xs text-ink focus:outline-none focus:border-brand"
            />
          </div>
        )

      case 'table':
        return (
          <div className="space-y-2">
            <input
              type="text"
              value={block.header?.join(' | ') ?? ''}
              onChange={(e) => {
                const raw = e.target.value
                mutateBlockAt(fullIndex, {
                  ...block,
                  header: raw.trim()
                    ? raw.split('|').map((c) => c.trim())
                    : undefined,
                })
              }}
              placeholder="Header columns separated by | (ঐচ্ছিক)"
              className="w-full px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper text-xs font-mono text-ink focus:outline-none focus:border-brand"
            />
            <textarea
              rows={Math.max(3, block.rows.length)}
              value={block.rows.map((r) => r.join(' | ')).join('\n')}
              onChange={(e) =>
                mutateBlockAt(fullIndex, {
                  ...block,
                  rows: e.target.value
                    .split(/\r?\n/)
                    .filter((l) => l.trim().length > 0)
                    .map((line) => line.split('|').map((c) => c.trim())),
                })
              }
              placeholder="প্রতি লাইনে সারি, কলাম | দিয়ে আলাদা করুন"
              className="w-full px-2.5 py-2 rounded-lg border border-ink/15 bg-paper text-xs font-mono text-ink focus:outline-none focus:border-brand"
            />
            <input
              type="text"
              value={block.caption ?? ''}
              onChange={(e) =>
                mutateBlockAt(fullIndex, {
                  ...block,
                  caption: e.target.value || undefined,
                })
              }
              placeholder="Table caption (ঐচ্ছিক)"
              className="w-full px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper text-xs text-ink focus:outline-none focus:border-brand"
            />
          </div>
        )

      case 'divider':
        return (
          <div className="py-2">
            <hr className="border-t border-ink/20 w-24 mx-auto" />
          </div>
        )

      case 'visual':
        return (
          <VisualBlockEditor
            key={block.id}
            block={block}
            onChange={(nextVisual) => mutateBlockAt(fullIndex, nextVisual)}
          />
        )
    }
  }

  const previewShellClass =
    previewTheme === 'night'
      ? 'bg-[#141917] text-[#E6ECE8] border-[#E6ECE8]/15'
      : previewTheme === 'sepia'
        ? 'bg-[#F3E9D2] text-[#3B2F22] border-[#3B2F22]/15'
        : 'bg-paper text-ink border-ink/10'

  return (
    <div className="space-y-4 lg:w-[min(94vw,1180px)] lg:relative lg:left-1/2 lg:-translate-x-1/2">
      {/* ── Top Studio Toolbar ────────────────────────────────────────────── */}
      <div className="bg-surface border border-ink/10 rounded-card p-3.5 sm:p-4 space-y-3 shadow-e1 sticky top-2 z-20">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-surface-2 hover:bg-brand-50 border border-ink/10 text-xs font-semibold text-ink shrink-0 press"
            >
              <ArrowLeft size={14} />
              <span>Chapters</span>
            </button>

            <input
              type="text"
              value={chapterTitle}
              onChange={(e) => {
                setChapterTitle(e.target.value)
                setIsDirty(true)
              }}
              className="min-w-0 flex-1 px-2.5 py-1.5 rounded-lg border border-ink/15 bg-paper font-serif font-semibold text-sm text-ink focus:outline-none focus:border-brand"
              aria-label="Chapter Title"
            />

            {(chapter.start_page || chapter.end_page) && (
              <span className="px-2.5 py-1 rounded-full bg-surface-2 border border-ink/10 text-[11px] font-semibold text-ink-2 tabular-nums shrink-0">
                p. {chapter.start_page ?? '?'}–{chapter.end_page ?? '?'}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Issue Queue Pill & Next Issue */}
            <div className="inline-flex items-center gap-1 bg-surface-2/70 border border-ink/10 rounded-full px-2 py-1 text-xs">
              <span
                className={`px-2 py-0.5 rounded-full font-semibold tabular-nums ${
                  issues.length > 0
                    ? 'bg-gold-soft text-gold-ink'
                    : 'bg-leaf-soft text-brand-900'
                }`}
              >
                Issues: {issues.length}
              </span>
              <button
                type="button"
                onClick={handleNextIssue}
                disabled={issues.length === 0}
                className="px-2 py-0.5 rounded-full text-[11px] font-semibold text-brand hover:bg-brand-50 inline-flex items-center gap-1 disabled:opacity-40 press"
              >
                <SkipForward size={12} />
                <span>Next Issue</span>
              </button>
            </div>

            {/* Edit / Live Reader Preview Switch */}
            <div className="inline-flex bg-surface-2/80 p-1 rounded-full border border-ink/10 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setMode('edit')}
                className={`px-3 py-1 rounded-full transition-colors press ${
                  mode === 'edit' ? 'bg-brand text-white shadow-e1' : 'text-ink-2'
                }`}
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => setMode('preview')}
                className={`px-3 py-1 rounded-full transition-colors press ${
                  mode === 'preview' ? 'bg-brand text-white shadow-e1' : 'text-ink-2'
                }`}
              >
                Live Reader Preview
              </button>
            </div>

            {/* Insert Optional SVG Visual */}
            <button
              type="button"
              onClick={handleInsertSvgVisual}
              className="px-3 py-2 rounded-full bg-surface border border-brand/30 hover:bg-brand-50 text-xs font-semibold text-brand inline-flex items-center gap-1.5 press"
            >
              <Plus size={13} />
              <span>SVG ভিজ্যুয়াল</span>
            </button>

            {/* Save Draft */}
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={savingDraft}
              className="px-3.5 py-2 rounded-full bg-surface border border-ink/15 hover:border-brand/40 text-xs font-semibold text-ink inline-flex items-center gap-1.5 press disabled:opacity-50"
            >
              {savingDraft ? (
                <Loader2 size={13} className="animate-spin text-brand" />
              ) : (
                <Save size={13} className="text-brand" />
              )}
              <span>Save Draft</span>
              {isDirty ? (
                <span className="w-2 h-2 rounded-full bg-gold" title="Unsaved changes" />
              ) : savedAtLabel ? (
                <span className="text-[10px] text-ink-3 tabular-nums">
                  Saved {savedAtLabel}
                </span>
              ) : null}
            </button>

            {/* Publish Chapter */}
            <button
              type="button"
              onClick={handlePublishChapter}
              disabled={publishingChapter}
              className="px-4 py-2 rounded-full bg-brand text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-e1 press disabled:opacity-50"
            >
              {publishingChapter ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <CheckCircle2 size={13} />
              )}
              <span>Publish Chapter</span>
            </button>
          </div>
        </div>

        {/* Rights Confirmation Gate + Book Visibility Bar */}
        <div className="pt-2.5 border-t border-ink/10 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          {!book.rights_confirmed ? (
            <label className="inline-flex items-start gap-2 text-ink font-medium cursor-pointer bg-gold-soft/70 border border-gold/30 px-3 py-2 rounded-xl">
              <input
                type="checkbox"
                checked={rightsChecked}
                disabled={confirmingRights}
                onChange={(e) => handleConfirmRights(e.target.checked)}
                className="mt-0.5 rounded border-ink/30 text-brand"
              />
              <span>
                I confirm I have the legal right / open license to publish this book on EngliPro
              </span>
            </label>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-brand font-semibold">
              <ShieldCheck size={14} />
              <span>Rights confirmed · {compiledPreviewBlocks.length} visible blocks ready</span>
            </span>
          )}

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {(chapter.published_at || book.status === 'published') && (
              <Link
                to={`/book/${book.id}?chapter=${chapter.idx}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-leaf-soft text-brand-900 border border-brand/20 font-semibold press"
              >
                <span>Open in Reader →</span>
                <ExternalLink size={12} />
              </Link>
            )}

            <button
              type="button"
              onClick={handleToggleBookVisibility}
              disabled={updatingVisibility}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border font-semibold press disabled:opacity-50 ${
                book.status === 'published'
                  ? 'bg-brand text-white border-brand'
                  : 'bg-surface border-ink/15 text-ink hover:border-brand/40'
              }`}
            >
              {updatingVisibility ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <BookOpen size={12} />
              )}
              <span>
                Book Visibility: {book.status === 'published' ? 'Published' : 'Draft'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`p-3.5 rounded-card border text-xs font-semibold flex flex-wrap items-center justify-between gap-2 ${
            feedback.ok
              ? 'bg-brand-50 border-brand/25 text-brand'
              : 'bg-terra-soft border-terra/25 text-terra'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            {feedback.ok ? (
              <CheckCircle2 size={16} className="shrink-0" />
            ) : (
              <AlertCircle size={16} className="shrink-0" />
            )}
            <span>{feedback.msg}</span>
          </span>
          {feedback.ok && chapter.published_at && (
            <Link
              to={`/book/${book.id}?chapter=${chapter.idx}`}
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-bold inline-flex items-center gap-1"
            >
              Open in Reader →
            </Link>
          )}
        </div>
      )}

      {/* ── LIVE READER PREVIEW MODE ──────────────────────────────────────── */}
      {mode === 'preview' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-surface border border-ink/10 rounded-card px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-ink-2">Preview Theme:</span>
              {(['paper', 'sepia', 'night'] as ReaderThemeMode[]).map((th) => (
                <button
                  key={th}
                  type="button"
                  onClick={() => setPreviewTheme(th)}
                  className={`px-2.5 py-1 rounded-full text-xs font-semibold capitalize border press ${
                    previewTheme === th
                      ? 'bg-brand text-white border-brand'
                      : 'bg-surface-2 text-ink-2 border-ink/10'
                  }`}
                >
                  {th}
                </button>
              ))}
            </div>

            {previewTapWord && (
              <span className="px-3 py-1 rounded-full bg-leaf-soft text-brand-900 border border-brand/20 text-xs font-semibold">
                Tap-to-translate active: {previewTapWord}
              </span>
            )}
          </div>

          <div className={`rounded-card border p-6 sm:p-10 transition-colors ${previewShellClass}`}>
            <div className="max-w-[65ch] mx-auto">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] opacity-70 mb-2">
                {book.title} · Chapter {chapter.idx}
              </p>
              <h1 className="font-serif font-bold text-2xl sm:text-4xl leading-tight mb-6 pb-4 border-b border-current/10">
                {chapterTitle || chapter.title}
              </h1>

              {compiledPreviewBlocks.length === 0 ? (
                <p className="text-sm opacity-70">No visible blocks in this chapter yet.</p>
              ) : (
                <BookBlockRenderer
                  blocks={compiledPreviewBlocks}
                  onWordTap={(word) => setPreviewTapWord(word)}
                  activeWord={previewTapWord}
                  fontSize="md"
                  theme={previewTheme}
                />
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ── EDIT MODE: TWO-PANE SPLIT ────────────────────────────────────── */
        <div className="space-y-3">
          {/* Mobile Pane Switcher */}
          <div className="grid grid-cols-2 gap-1 bg-surface p-1 rounded-card border border-ink/10 lg:hidden text-xs font-semibold">
            <button
              type="button"
              onClick={() => setMobilePane('blocks')}
              className={`py-2 rounded-xl press ${
                mobilePane === 'blocks' ? 'bg-brand text-white' : 'text-ink-2'
              }`}
            >
              Blocks Editor ({visibleEntries.length})
            </button>
            <button
              type="button"
              onClick={() => setMobilePane('pdf')}
              className={`py-2 rounded-xl tabular-nums press ${
                mobilePane === 'pdf' ? 'bg-brand text-white' : 'text-ink-2'
              }`}
            >
              PDF Cropper (p.{activePdfPage})
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-4 items-start">
            {/* LEFT PANE: Block Editor + Quarantine Bucket */}
            <div
              className={`space-y-3 ${
                mobilePane === 'pdf' ? 'hidden lg:block' : 'block'
              }`}
            >
              {visibleEntries.length === 0 ? (
                <div className="p-6 rounded-card bg-surface border border-ink/10 text-center text-xs text-ink-3">
                  সবগুলো ব্লক এখন Quarantined/Hidden অবস্থায় আছে। নিচের ড্রয়ার থেকে Restore করতে পারেন।
                </div>
              ) : (
                visibleEntries.map(({ block, fullIndex }, visiblePos) => {
                  const isFocused = block.id === focusedBlockId
                  const issue = issueByBlockId.get(block.id)
                  const prevIsParagraph =
                    visiblePos > 0 && visibleEntries[visiblePos - 1].block.type === 'paragraph'

                  return (
                    <div
                      key={block.id}
                      ref={registerBlockRef(block.id)}
                      onClick={() => focusBlock(block)}
                      className={`rounded-card p-3.5 border transition-colors space-y-2.5 bg-surface ${
                        isFocused
                          ? 'border-brand bg-brand-50/40 ring-1 ring-brand/25'
                          : 'border-ink/10 hover:border-brand/35'
                      }`}
                    >
                      {/* Block Header Controls */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-semibold text-ink-3 tabular-nums">
                            #{visiblePos + 1}
                          </span>
                          <select
                            value={block.type}
                            onChange={(e) => {
                              const nextT = e.target.value as ContentBlockBody['type']
                              mutateBlockAt(fullIndex, convertBlockType(block, nextT))
                            }}
                            className="px-2 py-1 rounded-lg border border-ink/15 bg-paper text-[11px] font-semibold text-ink"
                          >
                            {BLOCK_TYPE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>

                          {block.src?.page && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                focusBlock(block)
                                setMobilePane('pdf')
                              }}
                              className="px-2 py-0.5 rounded-full bg-surface-2 text-ink-2 text-[11px] font-semibold tabular-nums hover:text-brand"
                            >
                              p.{block.src.page}
                            </button>
                          )}

                          {issue && (
                            <span className="px-2 py-0.5 rounded-full bg-gold-soft text-gold-ink border border-gold/25 text-[10px] font-semibold inline-flex items-center gap-1">
                              <AlertTriangle size={10} />
                              <span>{issue.label}</span>
                            </span>
                          )}
                        </div>

                        {/* Reorder / Merge / Split / Hide / Nuke */}
                        <div className="flex flex-wrap items-center gap-1">
                          {block.type === 'paragraph' && prevIsParagraph && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleMergeUp(visiblePos)
                              }}
                              title="Merge Up with previous paragraph"
                              className="px-2 py-1 rounded-lg border border-ink/15 bg-paper text-[11px] font-semibold text-ink-2 hover:text-brand inline-flex items-center gap-1 press"
                            >
                              <Merge size={11} />
                              <span>Merge Up</span>
                            </button>
                          )}

                          {block.type === 'paragraph' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleSplitBlock(fullIndex)
                              }}
                              title="Split paragraph"
                              className="px-2 py-1 rounded-lg border border-ink/15 bg-paper text-[11px] font-semibold text-ink-2 hover:text-brand inline-flex items-center gap-1 press"
                            >
                              <Scissors size={11} />
                              <span>Split</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={visiblePos === 0}
                            onClick={(e) => {
                              e.stopPropagation()
                              moveVisibleBlock(visiblePos, -1)
                            }}
                            title="Move Up"
                            className="p-1.5 rounded-lg border border-ink/15 bg-paper text-ink-2 hover:text-brand disabled:opacity-35 press"
                          >
                            <ArrowUp size={12} />
                          </button>

                          <button
                            type="button"
                            disabled={visiblePos >= visibleEntries.length - 1}
                            onClick={(e) => {
                              e.stopPropagation()
                              moveVisibleBlock(visiblePos, 1)
                            }}
                            title="Move Down"
                            className="p-1.5 rounded-lg border border-ink/15 bg-paper text-ink-2 hover:text-brand disabled:opacity-35 press"
                          >
                            <ArrowDown size={12} />
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              mutateBlockAt(fullIndex, {
                                ...block,
                                hidden: true,
                                hiddenReason: 'manual',
                              })
                            }}
                            title="Hide block"
                            className="p-1.5 rounded-lg border border-ink/15 bg-paper text-ink-2 hover:text-terra press"
                          >
                            <EyeOff size={12} />
                          </button>
                        </div>
                      </div>

                      {/* Inline Content Editor */}
                      {renderBlockInlineEditor(block, fullIndex)}

                      {/* Bulk Nuke Footer (shown subtly on focused block) */}
                      {isFocused && (
                        <div className="pt-1.5 flex flex-wrap items-center justify-end gap-2 text-[11px] border-t border-ink/10">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleHideBefore(fullIndex)
                            }}
                            className="text-ink-3 hover:text-terra font-semibold"
                          >
                            Hide all before
                          </button>
                          <span className="text-ink/20">·</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              handleHideAfter(fullIndex)
                            }}
                            className="text-ink-3 hover:text-terra font-semibold"
                          >
                            Hide all after
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })
              )}

              {/* Collapsed Quarantine Drawer */}
              {hiddenEntries.length > 0 && (
                <div className="bg-surface border border-ink/10 rounded-card overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowQuarantine((v) => !v)}
                    className="w-full px-4 py-3 flex items-center justify-between text-xs font-semibold text-ink-2 hover:bg-surface-2/60 transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <EyeOff size={14} className="text-gold-ink" />
                      <span>Quarantined / Hidden Blocks ({hiddenEntries.length})</span>
                    </span>
                    {showQuarantine ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>

                  {showQuarantine && (
                    <div className="divide-y divide-ink/10 border-t border-ink/10 max-h-80 overflow-y-auto">
                      {hiddenEntries.map(({ block, fullIndex }) => (
                        <div
                          key={block.id}
                          className="p-3 bg-surface-2/30 flex items-start justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <HiddenReasonBadge reason={block.hiddenReason} />
                              <span className="text-[10px] font-semibold uppercase text-ink-3">
                                {block.type}
                              </span>
                              {block.src?.page && (
                                <span className="text-[10px] text-ink-3 tabular-nums">
                                  p.{block.src.page}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-ink-2 line-clamp-2 font-serif">
                              {getBlockPreviewText(block) || `[${block.type}]`}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleRestoreBlock(fullIndex)}
                            className="px-2.5 py-1 rounded-full bg-surface border border-brand/30 text-brand text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 press"
                          >
                            <RotateCcw size={11} />
                            <span>Restore</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* RIGHT PANE: Source Page Canvas & 2.5x Diagram Cropper */}
            <div
              className={`lg:sticky lg:top-28 ${
                mobilePane === 'blocks' ? 'hidden lg:block' : 'block'
              }`}
            >
              <PdfPageCanvasCropper
                pdfDoc={pdfDoc}
                pageNumber={activePdfPage}
                totalPages={book.page_count ?? 1}
                onPageChange={setActivePdfPage}
                highlightBbox={highlightBbox}
                onCropComplete={handleRightPaneCropComplete}
                isCropping={cropBusy}
                loadingPdf={loadingPdf}
                drawTriggerNonce={drawTriggerNonce}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
