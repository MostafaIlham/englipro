import { useState, useMemo, useEffect, useCallback, type ChangeEvent } from 'react'
import {
  BookOpen,
  Upload,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Layers,
  Trash2,
  Eye,
  EyeOff,
  ImagePlus,
  ArrowUp,
  ArrowDown,
  Pencil,
  RefreshCw,
  Image as ImageIcon,
} from 'lucide-react'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { extractPdfBookWithGeometry, type PdfExtractSummary } from '../../lib/pdfBookExtractor'
import {
  compressImageToWebP,
  uploadBookImageToStorage,
  uploadBookCoverToStorage,
} from '../../lib/bookImageHelper'
import { serializeBoxBlock } from '../../lib/bookCallouts'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl

interface ParsedChapter {
  index: number
  title: string
  body: string
  wordCount: number
  firstLines?: string[]
  lastLines?: string[]
  flags?: string[]
}

interface CleanImportResult {
  frontMatterRemoved: string
  backMatterRemoved: string
  contentsTitles: string[]
  chapters: ParsedChapter[]
  suspiciousCapsCount: number
  detectedHeadings: string[]
}

const CHAPTER_HEADING_RE = /^(?:chapter|part|act|section)\s+(?:[0-9ivxlc]+|[a-z]+)(?:[:.\s-]+.*)?$/i
const BACK_MATTER_RE = /\n\s*(?:notes|endnotes|references|bibliography|index|acknowledgments|acknowledgements|about\s+the\s+author)\s*\n/i

function countWords(text: string): number {
  return (text.trim().match(/\S+/g) || []).length
}

function cleanBookTitle(raw: string): string {
  return raw
    .replace(/^\s*\d+\.\s*/, '')
    .replace(/\s*\(\d+\)\s*$/g, '')
    .replace(/\s*(digibook\s*bd|pdfdrive|oceanofpdf|z-lib)\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function htmlToStructuredText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script, style, nav').forEach(el => el.remove())
  const blocks = doc.body.querySelectorAll('h1, h2, h3, h4, p, div, li, blockquote')
  if (blocks.length > 0) {
    const out: string[] = []
    blocks.forEach(el => {
      if (el.querySelector('p, h1, h2, h3, h4')) return
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim()
      if (t) out.push(t)
    })
    if (out.length > 0) return out.join('\n\n')
  }
  return (doc.body.textContent || '').replace(/\r\n/g, '\n')
}

function repairSplitDropCapsAndSmallCaps(text: string): { text: string; suspiciousCount: number } {
  // Repair small-caps splits like "P ENGUIN R ANDOM H OUSE" -> "PENGUIN RANDOM HOUSE"
  let fixed = text.replace(/\b([A-Z])\s+([A-Z]{2,})\b/g, '$1$2')
  // Repair single-letter + lowercase split drop caps like "t here" or "O Introduction ... N THE"
  fixed = fixed.replace(/(^|\n)([A-Z])\s+([a-z]{2,})\b/g, '$1$2$3')
  // Count any remaining suspicious "X YYY" patterns at line starts
  const matches = fixed.match(/(?:^|\n)[A-Z]\s+[A-Z]{2,}/g)
  return { text: fixed, suspiciousCount: matches ? matches.length : 0 }
}

/**
 * A. Page-break healing: joins PDF chunks split mid-sentence by blank lines.
 * If chunk A doesn't end with sentence-ending punctuation (. ! ? or closing quote after one),
 * OR chunk B starts with a lowercase letter, join with a single space.
 */
function healPdfPageBreaks(text: string): string {
  const chunks = text.split(/\n\s*\n/).map(c => c.replace(/\n+/g, ' ').replace(/\s{2,}/g, ' ').trim()).filter(Boolean)
  if (chunks.length <= 1) return chunks.join('')

  const healed: string[] = [chunks[0]]
  for (let i = 1; i < chunks.length; i++) {
    const prev = healed[healed.length - 1]
    const next = chunks[i]
    const endsSentence = /[.!?]["”’']?$/.test(prev)
    const startsLower = /^[a-z]/.test(next)
    if (!endsSentence || startsLower) {
      healed[healed.length - 1] = `${prev} ${next}`
    } else {
      healed.push(next)
    }
  }
  return healed.join('\n\n')
}

/**
 * C. Promote runs of 2+ ALL-CAPS words (e.g. "MY RECOVERY", "HOW I LEARNED ABOUT HABITS")
 * sitting between sentences or on their own line into `## SUBHEADING` lines.
 */
function extractAllCapsSubheadings(text: string): { text: string; headings: string[] } {
  const headings: string[] = []
  // Match 2 to 8 ALL-CAPS words (each >= 2 chars, or single I/A) bounded by sentence boundary / newline
  const re = /(?:^|\n|(?<=[.!?]["”’']?\s+))([A-Z]{2,}(?:\s+(?:[A-Z]{2,}|A|I)){1,7})(?=\s+[A-Z][a-z]|\n|$)/g
  const out = text.replace(re, (_full, capRun: string) => {
    const clean = capRun.trim()
    if (/^(?:CHAPTER|PART|ACT|SECTION)\b/.test(clean)) return clean
    if (!headings.includes(clean)) headings.push(clean)
    return `\n\n## ${clean}\n\n`
  })
  return { text: out.replace(/\n{3,}/g, '\n\n').trim(), headings }
}

/**
 * B. Paragraph rebuild: heal page breaks, extract ALL-CAPS subheadings,
 * split dialogue, and split very long blocks (> 120 words) into 60-120 word paragraphs at sentence boundaries.
 */
function recoverParagraphsAndDialogue(text: string): { text: string; headings: string[] } {
  const healed = healPdfPageBreaks(text)
  const { text: withHeadings, headings } = extractAllCapsSubheadings(healed)
  const rawParas = withHeadings.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean)
  const out: string[] = []

  for (const para of rawParas) {
    if (para.startsWith('## ')) {
      out.push(para)
      continue
    }
    // Start a new paragraph before dialogue (opening quote after sentence-ending punctuation)
    const withDialogueBreaks = para.replace(/([.!?]["”’']?)\s+(?=[“"'][A-Z])/g, '$1\n\n')
    const subParas = withDialogueBreaks.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean)

    for (const sp of subParas) {
      const wc = countWords(sp)
      if (wc <= 120) {
        out.push(sp)
        continue
      }
      const sentences = sp.split(/(?<=[.!?]["”’']?)\s+/)
      let chunk = ''
      let chunkWords = 0
      for (const s of sentences) {
        const sw = countWords(s)
        if (chunkWords >= 60 && chunkWords + sw > 120) {
          out.push(chunk.trim())
          chunk = s
          chunkWords = sw
        } else {
          chunk += (chunk ? ' ' : '') + s
          chunkWords += sw
        }
      }
      if (chunk.trim()) out.push(chunk.trim())
    }
  }

  return { text: out.join('\n\n'), headings }
}

function parseContentsTitles(frontText: string): string[] {
  const lines = frontText.split('\n').map(l => l.trim()).filter(Boolean)
  const titles: string[] = []
  for (const line of lines) {
    // Matches "1 The Surprising Power of Atomic Habits" or "Chapter 1: ..."
    const m = line.match(/^(?:chapter\s+)?(\d{1,2})[.:]?\s+([A-Z][^\n]{4,80})$/)
    if (m && !/\b(copyright|penguin|isbn|edition)\b/i.test(m[2])) {
      titles.push(m[2].replace(/\s+\d{1,3}$/, '').trim())
    }
  }
  return titles.length >= 3 ? titles : []
}

function processBookInput(
  rawInput: string,
  options: { stripFront: boolean; stripBack: boolean }
): CleanImportResult {
  let text = rawInput.replace(/\r\n/g, '\n')
  // Strip URLs and standalone page numbers
  text = text.replace(/https?:\/\/\S+/gi, '')
  text = text.replace(/^\s*(?:page\s*)?\d{1,4}\s*$/gim, '')
  text = text.replace(/\s+([,.;:!?])/g, '$1')
  text = text.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim()

  const { text: repaired, suspiciousCount } = repairSplitDropCapsAndSmallCaps(text)
  text = repaired

  // 1. Back matter removal (BEFORE chapter splitting so Notes never create fake chapters)
  let backMatterRemoved = ''
  if (options.stripBack) {
    const bmIdx = text.search(BACK_MATTER_RE)
    if (bmIdx > text.length * 0.55) {
      backMatterRemoved = text.slice(bmIdx).trim()
      text = text.slice(0, bmIdx).trim()
    }
  }

  // 2. Front matter detection (imprint, copyright, Contents)
  let frontMatterRemoved = ''
  let contentsTitles: string[] = []
  const lines = text.split('\n')

  // Look for explicit "Contents" block (either standalone line or inline PDF line like "Contents Title Page ...")
  const contentsIdx = lines.findIndex(l => /^contents(?:\s|$)/i.test(l.trim()))
  if (contentsIdx !== -1 && contentsIdx < 250) {
    const rawSlice = lines.slice(contentsIdx, Math.min(lines.length, contentsIdx + 120)).join('\n')
    // Split inline PDF Contents like "1 The Surprising Power ... 2 How Your Habits ..."
    const expandedSlice = rawSlice.replace(/\s+(?=\d{1,2}\s+[A-Z])/g, '\n')
    contentsTitles = parseContentsTitles(expandedSlice)
  }

  // Find first real chapter heading in body (skipping the Contents section)
  let firstChapterLine = -1
  const searchStart = contentsIdx !== -1 ? contentsIdx + 1 : 0
  for (let i = searchStart; i < lines.length; i++) {
    const t = lines[i].trim()
    if (
      (t.length > 0 && t.length <= 90 && CHAPTER_HEADING_RE.test(t)) ||
      (contentsTitles.length > 0 &&
        contentsTitles[0] &&
        t.toLowerCase().includes(contentsTitles[0].toLowerCase()) &&
        i > contentsIdx)
    ) {
      firstChapterLine = i
      break
    }
  }

  if (options.stripFront && firstChapterLine > 0 && firstChapterLine < lines.length * 0.6) {
    frontMatterRemoved = lines.slice(0, firstChapterLine).join('\n').trim()
    text = lines.slice(firstChapterLine).join('\n').trim()
  }

  // 3. Chapter splitting
  const bodyLines = text.split('\n')
  const headingIndices: number[] = []
  bodyLines.forEach((line, idx) => {
    const t = line.trim()
    if (t.length > 0 && t.length <= 90 && CHAPTER_HEADING_RE.test(t)) {
      headingIndices.push(idx)
    }
  })

  let chapters: ParsedChapter[] = []
  const allHeadings: string[] = []

  if (headingIndices.length >= 1) {
    for (let i = 0; i < headingIndices.length; i++) {
      const start = headingIndices[i]
      const end = i + 1 < headingIndices.length ? headingIndices[i + 1] : bodyLines.length
      let title = bodyLines[start].trim()
      // Attach matched Contents title if heading is just "CHAPTER 1"
      if (/^chapter\s+\d+$/i.test(title) && contentsTitles[i]) {
        title = `${title}: ${contentsTitles[i]}`
      }
      const rawBody = bodyLines.slice(start + 1, end).join('\n').trim()
      const { text: cleanBody, headings } = recoverParagraphsAndDialogue(rawBody)
      headings.forEach(h => {
        if (!allHeadings.includes(h)) allHeadings.push(h)
      })
      if (cleanBody.length > 0) {
        chapters.push({
          index: chapters.length + 1,
          title,
          body: cleanBody,
          wordCount: countWords(cleanBody),
        })
      }
    }
  } else {
    // Fallback: ~3,000 word chunks at paragraph boundaries
    const { text: cleanBody, headings } = recoverParagraphsAndDialogue(text)
    headings.forEach(h => {
      if (!allHeadings.includes(h)) allHeadings.push(h)
    })
    const paras = cleanBody.split(/\n\s*\n/).filter(Boolean)
    let buf: string[] = []
    let wc = 0
    for (const p of paras) {
      const pwc = countWords(p)
      if (buf.length > 0 && wc + pwc > 3000) {
        const joined = buf.join('\n\n')
        chapters.push({
          index: chapters.length + 1,
          title: contentsTitles[chapters.length] || `Chapter ${chapters.length + 1}`,
          body: joined,
          wordCount: wc,
        })
        buf = [p]
        wc = pwc
      } else {
        buf.push(p)
        wc += pwc
      }
    }
    if (buf.length > 0) {
      const joined = buf.join('\n\n')
      chapters.push({
        index: chapters.length + 1,
        title: contentsTitles[chapters.length] || `Chapter ${chapters.length + 1}`,
        body: joined,
        wordCount: wc,
      })
    }
  }

  return {
    frontMatterRemoved,
    backMatterRemoved,
    contentsTitles,
    chapters,
    suspiciousCapsCount: suspiciousCount,
    detectedHeadings: allHeadings,
  }
}

interface AdminBookTabProps {
  onPublished?: () => void
}

export default function AdminBookTab({ onPublished }: AdminBookTabProps = {}) {
  const { user } = useAuth()

  const [bookTitle, setBookTitle] = useState('')
  const [author, setAuthor] = useState('')
  const [section, setSection] = useState<'story' | 'journal' | 'passage'>('story')
  const [level, setLevel] = useState<'easy' | 'bcs' | 'advanced'>('easy')
  const [coverImage, setCoverImage] = useState('')
  const [rawText, setRawText] = useState('')
  const [stripFront, setStripFront] = useState(true)
  const [stripBack, setStripBack] = useState(true)
  const [includeImages, setIncludeImages] = useState(false)
  const [chapterImages, setChapterImages] = useState<
    Record<
      number,
      {
        id: string
        blob: Blob
        previewUrl: string
        width: number
        height: number
        caption: string
        afterParagraph: number
        keep: boolean
        placedBy?: 'reference' | 'position' | 'fallback' | 'manual'
        autoRemovedReason?: string
      }[]
    >
  >({})
  const [showRemoved, setShowRemoved] = useState(false)
  const [excludedIndices, setExcludedIndices] = useState<Set<number>>(new Set())

  const [extractingPdf, setExtractingPdf] = useState(false)
  const [pdfProgress, setPdfProgress] = useState('')
  const [pdfSummary, setPdfSummary] = useState<PdfExtractSummary | null>(null)
  const [expandedPreviewIdx, setExpandedPreviewIdx] = useState<number | null>(null)
  const [placingImage, setPlacingImage] = useState<{ chapterIndex: number; imageId: string } | null>(null)
  const [boxParagraphs, setBoxParagraphs] = useState<Record<string, { enabled: boolean; title: string }>>({})
  const [coverBlob, setCoverBlob] = useState<Blob | null>(null)
  const [coverPreview, setCoverPreview] = useState('')
  const [chapterTitleOverrides, setChapterTitleOverrides] = useState<Record<number, string>>({})
  const [chapterBodyOverrides, setChapterBodyOverrides] = useState<Record<number, string>>({})
  const [editingChapterIdx, setEditingChapterIdx] = useState<number | null>(null)
  const [publishProgress, setPublishProgress] = useState('')

  interface PublishedBookGroup {
    source: string
    section: string
    author: string
    cover_image: string | null
    chapterCount: number
    latestAt: string
  }
  const [publishedBooks, setPublishedBooks] = useState<PublishedBookGroup[]>([])
  const [loadingBooks, setLoadingBooks] = useState(true)
  const [updatingBookKey, setUpdatingBookKey] = useState<string | null>(null)

  const [publishing, setPublishing] = useState(false)
  const [resultMsg, setResultMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  const fetchPublishedBooks = useCallback(async () => {
    setLoadingBooks(true)
    try {
      const { data } = await supabase
        .from('articles')
        .select('id, title, source, author, cover_image, section, published_at')
        .not('source', 'is', null)
        .order('published_at', { ascending: false })
        .limit(500)

      if (!data) return
      const groups = new Map<string, PublishedBookGroup>()
      const rawCounts = new Map<string, number>()

      for (const row of data as any[]) {
        const src = String(row.source || '').trim()
        if (!src) continue
        const sec = String(row.section || 'story').toLowerCase()
        const key = `${sec}::${src}`
        rawCounts.set(key, (rawCounts.get(key) || 0) + 1)
        const existing = groups.get(key)
        if (!existing) {
          groups.set(key, {
            source: src,
            section: sec,
            author: row.author || 'EngliPro Library',
            cover_image: row.cover_image || null,
            chapterCount: 1,
            latestAt: row.published_at,
          })
        } else {
          existing.chapterCount += 1
          if (!existing.cover_image && row.cover_image) existing.cover_image = row.cover_image
        }
      }

      const list = Array.from(groups.values()).filter(
        g => g.section === 'story' || g.chapterCount > 1
      )
      setPublishedBooks(list)
    } finally {
      setLoadingBooks(false)
    }
  }, [])

  useEffect(() => {
    fetchPublishedBooks()
  }, [fetchPublishedBooks])

  const parsed = useMemo(() => {
    if (pdfSummary && pdfSummary.usedBookmarks) {
      return {
        frontMatterRemoved: stripFront ? pdfSummary.frontMatterText : '',
        backMatterRemoved: stripBack ? pdfSummary.backMatterText : '',
        contentsTitles: pdfSummary.chapters.map(c => c.title),
        chapters: pdfSummary.chapters,
        suspiciousCapsCount: 0,
        detectedHeadings: pdfSummary.detectedHeadings,
      }
    }
    const base = processBookInput(rawText, { stripFront, stripBack })
    return {
      ...base,
      chapters: base.chapters.map(ch => {
        const lines = ch.body.split(/\n+/).map(l => l.replace(/^##\s+/, '').trim()).filter(Boolean)
        const paras = ch.body.split(/\n\s*\n/).filter(Boolean)
        const flags: string[] = []
        if (ch.wordCount < 300) flags.push(`অধ্যায়টি খুব ছোট (${ch.wordCount} শব্দ < 300)`)
        if (paras.some(p => countWords(p) > 400)) flags.push('৪০০+ শব্দের বড় প্যারাগ্রাফ আছে')
        if (paras.some(p => /^[A-Za-z]$/.test(p.trim()))) flags.push('এক অক্ষরের আলাদা লাইন পাওয়া গেছে')
        return {
          ...ch,
          firstLines: lines.slice(0, 3),
          lastLines: lines.length > 3 ? lines.slice(-3) : [],
          flags,
        }
      }),
    }
  }, [rawText, stripFront, stripBack, pdfSummary])

  const activeChapters = useMemo(
    () => parsed.chapters.filter(c => !excludedIndices.has(c.index)),
    [parsed.chapters, excludedIndices]
  )

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setResultMsg(null)
    setExcludedIndices(new Set())
    setPdfSummary(null)
    setExpandedPreviewIdx(null)
    setChapterTitleOverrides({})
    setChapterBodyOverrides({})
    setEditingChapterIdx(null)
    setCoverBlob(null)
    setCoverPreview('')

    if (!bookTitle.trim()) {
      setBookTitle(cleanBookTitle(file.name.replace(/\.(pdf|txt|md|html|htm)$/i, '').replace(/[_-]+/g, ' ')))
    }

    const lowerName = file.name.toLowerCase()
    if (lowerName.endsWith('.html') || lowerName.endsWith('.htm')) {
      const html = await file.text()
      setRawText(htmlToStructuredText(html))
      return
    }

    const isPdf = file.type === 'application/pdf' || lowerName.endsWith('.pdf')
    if (!isPdf) {
      const text = await file.text()
      setRawText(text)
      return
    }

    setExtractingPdf(true)
    setPdfProgress('PDF খোলা হচ্ছে...')
    try {
      const arrayBuf = await file.arrayBuffer()
      const summary = await extractPdfBookWithGeometry(arrayBuf, {
        stripFront,
        stripBack,
        extractImages: true,
        onProgress: setPdfProgress,
      })

      if (summary.isScanned) {
        setRawText('')
        setResultMsg({
          type: 'err',
          text: 'এটি স্ক্যান করা ছবির PDF (কোনো সিলেক্টযোগ্য টেক্সট নেই)। OCR ছাড়া পরিষ্কার টেক্সট তোলা সম্ভব নয়।',
        })
      } else {
        setPdfSummary(summary)
        if (summary.coverBlob && summary.coverPreviewUrl && !coverImage.trim()) {
          setCoverBlob(summary.coverBlob)
          setCoverPreview(summary.coverPreviewUrl)
        }
        const seededImages: typeof chapterImages = {}
        let hasKeptImages = false
        for (const ch of summary.chapters) {
          if (ch.inlineImages && ch.inlineImages.length > 0) {
            seededImages[ch.index] = ch.inlineImages.map(im => {
              if (im.keep) hasKeptImages = true
              return {
                id: im.id,
                blob: im.blob,
                previewUrl: im.previewUrl,
                width: im.width,
                height: im.height,
                caption: im.caption,
                afterParagraph: im.afterParagraph,
                keep: im.keep,
                placedBy: im.placedBy,
                autoRemovedReason: im.autoRemovedReason,
              }
            })
          }
        }
        setChapterImages(seededImages)
        if (hasKeptImages) setIncludeImages(true)

        if (!summary.usedBookmarks && summary.chapters[0]) {
          setRawText(summary.chapters[0].body)
        } else {
          setRawText(summary.chapters.map(c => `${c.title}\n\n${c.body}`).join('\n\n'))
        }
        setResultMsg({
          type: 'ok',
          text: summary.usedBookmarks
            ? `PDF Bookmarks থেকে ${summary.chapters.length}টি অধ্যায় (${summary.totalPages} পৃষ্ঠা) স্বয়ংক্রিয়ভাবে আলাদা হয়েছে!`
            : `PDF থেকে ${summary.totalPages} পৃষ্ঠা (Body ${summary.bodyFontSize}pt, ${summary.removedHeaderFooterCount}টি হেডার/ফুটার বাদ) ক্লিন হয়েছে!`,
        })
      }
    } catch (err: any) {
      console.error('PDF extract error:', err)
      setResultMsg({
        type: 'err',
        text: err?.message || 'PDF ফাইলটি পড়া যায়নি।',
      })
    } finally {
      setExtractingPdf(false)
      setPdfProgress('')
      e.target.value = ''
    }
  }

  const handlePublishBook = async () => {
    if (!user || !bookTitle.trim() || activeChapters.length === 0) return
    setPublishing(true)
    setResultMsg(null)

    try {
      const baseTime = Date.now()
      const cleanTitle = cleanBookTitle(bookTitle.trim())

      let finalCoverUrl: string | null = coverImage.trim() || null
      if (coverBlob) {
        setPublishProgress('বইয়ের কভার আপলোড হচ্ছে...')
        finalCoverUrl = await uploadBookCoverToStorage(coverBlob, cleanTitle)
      }

      const rows = []
      for (let idx = 0; idx < activeChapters.length; idx++) {
        const ch = activeChapters[idx]
        const chTitle = (chapterTitleOverrides[ch.index] ?? ch.title).trim() || ch.title
        const chBody = chapterBodyOverrides[ch.index] ?? ch.body
        const chWords = countWords(chBody)
        const readMins = Math.max(1, Math.round(chWords / 180))
        setPublishProgress(`অধ্যায় ${idx + 1}/${activeChapters.length} প্রস্তুত হচ্ছে...`)

        const baseParas = chBody.split(/\n\s*\n/).map((p, pIdx) => {
          const boxCfg = boxParagraphs[`${ch.index}:${pIdx}`]
          return boxCfg?.enabled ? serializeBoxBlock(p, boxCfg.title) : p
        })
        let finalBody = baseParas.join('\n\n')

        if (includeImages) {
          const imgs = (chapterImages[ch.index] || []).filter(im => im.keep)
          if (imgs.length > 0) {
            const insertions = new Map<number, string[]>()

            for (let j = 0; j < imgs.length; j++) {
              const im = imgs[j]
              setPublishProgress(
                `অধ্যায় ${idx + 1}/${activeChapters.length} · ছবি ${j + 1}/${imgs.length} আপলোড হচ্ছে...`
              )
              const url = await uploadBookImageToStorage(im.blob, cleanTitle, ch.index, j + 1)
              const safeCap = im.caption.replace(/[\[\]]/g, '').trim()
              const mdImg = `![${safeCap}](${url})`
              const pos = Math.max(0, Math.min(im.afterParagraph, baseParas.length))
              const arr = insertions.get(pos) || []
              arr.push(mdImg)
              insertions.set(pos, arr)
            }

            const rebuilt: string[] = []
            if (insertions.has(0)) rebuilt.push(...insertions.get(0)!)
            baseParas.forEach((p, pIdx) => {
              rebuilt.push(p)
              if (insertions.has(pIdx + 1)) rebuilt.push(...insertions.get(pIdx + 1)!)
            })
            finalBody = rebuilt.join('\n\n')
          }
        }

        rows.push({
          title: `${cleanTitle} — ${chTitle}`,
          subtitle: chTitle,
          source: cleanTitle,
          author: author.trim() || 'EngliPro Library',
          section,
          level,
          read_minutes: readMins,
          cover_image: finalCoverUrl,
          body_md: finalBody,
          bangla_body: null,
          is_published: true,
          published_at: new Date(baseTime + idx * 1000).toISOString(),
          created_by: user.id,
        })
      }

      setPublishProgress('ডাটাবেজে সেভ হচ্ছে...')
      const { error } = await supabase.from('articles').insert(rows)
      if (error) throw error

      setResultMsg({
        type: 'ok',
        text: `"${cleanTitle}" বইয়ের ${activeChapters.length}টি অধ্যায় সফলভাবে প্রকাশিত হয়েছে!`,
      })
      setBookTitle('')
      setAuthor('')
      setCoverImage('')
      setCoverBlob(null)
      setCoverPreview('')
      setRawText('')
      setChapterImages({})
      setBoxParagraphs({})
      setExcludedIndices(new Set())
      setChapterTitleOverrides({})
      setChapterBodyOverrides({})
      setEditingChapterIdx(null)
      setPublishProgress('')
      fetchPublishedBooks()
      onPublished?.()
    } catch (err: any) {
      setResultMsg({
        type: 'err',
        text: err?.message || 'বই পাবলিশ করতে সমস্যা হয়েছে।',
      })
    } finally {
      setPublishing(false)
      setPublishProgress('')
    }
  }

  return (
    <div className="space-y-5">
      <div className="card-plain space-y-4">
        <div>
          <h2 className="font-display text-lg font-extrabold text-[#11231D] flex items-center gap-2">
            <BookOpen size={18} className="text-[#08543F]" />
            <span>বই আপলোড ও স্মার্ট ক্লিনার</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            `.pdf`, `.txt`, `.html` (EPUB থেকে কনভার্টেড) ফাইল দিন — Copyright/Notes অংশ অটো বাদ দিয়ে অধ্যায়ে ভাগ করবে।
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">বইয়ের নাম (Book Title) *</label>
            <input
              type="text"
              value={bookTitle}
              onChange={e => setBookTitle(e.target.value)}
              placeholder="e.g., The Great Gatsby"
              className="w-full p-2.5 rounded-xl border border-[#EAE6DC] text-sm focus:outline-none focus:border-[#08543F]"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">লেখক (Author)</label>
            <input
              type="text"
              value={author}
              onChange={e => setAuthor(e.target.value)}
              placeholder="e.g., F. Scott Fitzgerald"
              className="w-full p-2.5 rounded-xl border border-[#EAE6DC] text-sm focus:outline-none focus:border-[#08543F]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">ক্যাটাগরি (Category)</label>
            <select
              value={section}
              onChange={e => setSection(e.target.value as 'story' | 'journal' | 'passage')}
              className="w-full p-2.5 rounded-xl border border-[#EAE6DC] bg-white text-sm font-semibold focus:outline-none focus:border-[#08543F]"
            >
              <option value="story">গল্পের বই (Storybook)</option>
              <option value="journal">জার্নাল (Journal)</option>
              <option value="passage">BCS প্যাসেজ (Passage)</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">লেভেল (Difficulty)</label>
            <select
              value={level}
              onChange={e => setLevel(e.target.value as 'easy' | 'bcs' | 'advanced')}
              className="w-full p-2.5 rounded-xl border border-[#EAE6DC] bg-white text-sm font-semibold focus:outline-none focus:border-[#08543F]"
            >
              <option value="easy">Easy · সহজ</option>
              <option value="bcs">BCS · মধ্যম</option>
              <option value="advanced">Advanced · উচ্চতর</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-600 block mb-1">কভার ইমেজ URL (ঐচ্ছিক)</label>
            <div className="flex items-center gap-1.5">
              <input
                type="url"
                value={coverImage}
                onChange={e => {
                  const val = e.target.value
                  setCoverImage(val)
                  if (val.trim()) {
                    setCoverBlob(null)
                    setCoverPreview('')
                  }
                }}
                placeholder="https://..."
                className="w-full p-2.5 rounded-xl border border-[#EAE6DC] text-sm focus:outline-none focus:border-[#08543F]"
              />
              <label className="shrink-0 px-3 py-2.5 rounded-xl bg-[#EEF8D6] hover:bg-[#DCF69A] border border-[#C6F36B] text-[#11231D] text-xs font-extrabold cursor-pointer inline-flex items-center gap-1">
                <ImageIcon size={13} />
                <span>ফাইল আপলোড</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async ev => {
                    const f = ev.target.files?.[0]
                    if (!f) return
                    const comp = await compressImageToWebP(f, 600, 120 * 1024)
                    setCoverBlob(comp.blob)
                    setCoverPreview(comp.previewUrl)
                    setCoverImage('')
                    ev.target.value = ''
                  }}
                />
              </label>
            </div>
            {(coverPreview || coverImage.trim()) && (
              <div className="mt-2 flex items-center gap-2.5">
                <img
                  src={coverPreview || coverImage.trim()}
                  alt="Cover preview"
                  className="w-16 h-24 rounded-xl object-cover border border-[#EAE6DC] bg-slate-100 shrink-0"
                />
                <button
                  type="button"
                  onClick={() => {
                    setCoverBlob(null)
                    setCoverPreview('')
                    setCoverImage('')
                  }}
                  className="px-2.5 py-1 rounded-full bg-red-50 border border-red-200 text-red-700 text-[11px] font-bold hover:bg-red-100"
                >
                  বাদ দিন
                </button>
              </div>
            )}
          </div>
        </div>

        {/* File Upload + Paste Area */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <label className="text-xs font-bold text-slate-600">বইয়ের ফাইল (.pdf / .txt / .html)</label>
            <label className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#DCF69A] text-[#11231D] text-xs font-extrabold cursor-pointer hover:bg-[#C6F36B] transition-colors">
              {extractingPdf ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
              <span>{extractingPdf ? pdfProgress || 'লোড হচ্ছে...' : '.pdf / .txt / .html আপলোড'}</span>
              <input
                type="file"
                accept=".pdf,.txt,.md,.html,.htm,application/pdf,text/plain,text/html"
                onChange={handleFileUpload}
                disabled={extractingPdf}
                className="hidden"
              />
            </label>
          </div>

          <textarea
            value={rawText}
            onChange={e => {
              setRawText(e.target.value)
              setExcludedIndices(new Set())
            }}
            rows={7}
            placeholder={'Chapter 1: A New Beginning\nIt was a bright cold day...'}
            className="w-full p-3 rounded-2xl border border-[#EAE6DC] text-xs font-mono text-slate-800 focus:outline-none focus:border-[#08543F] bg-[#FAF9F5]"
          />
        </div>

        {/* Cleaner Toggles */}
        {rawText.trim().length > 0 && (
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <button
              type="button"
              onClick={() => setStripFront(v => !v)}
              className={`px-3 py-1.5 rounded-full font-bold border ${
                stripFront ? 'bg-[#08543F] text-white border-[#08543F]' : 'bg-white text-slate-600 border-[#EAE6DC]'
              }`}
            >
              {stripFront ? '✓ শুরুর Copyright/Contents বাদ' : 'শুরুর অংশ রাখুন'}
            </button>
            <button
              type="button"
              onClick={() => setStripBack(v => !v)}
              className={`px-3 py-1.5 rounded-full font-bold border ${
                stripBack ? 'bg-[#08543F] text-white border-[#08543F]' : 'bg-white text-slate-600 border-[#EAE6DC]'
              }`}
            >
              {stripBack ? '✓ শেষের Notes/Index বাদ' : 'শেষের অংশ রাখুন'}
            </button>
            <button
              type="button"
              onClick={() => setIncludeImages(v => !v)}
              className={`px-3 py-1.5 rounded-full font-bold border inline-flex items-center gap-1 ${
                includeImages
                  ? 'bg-[#DCF69A] text-[#11231D] border-[#C6F36B]'
                  : 'bg-white text-slate-600 border-[#EAE6DC]'
              }`}
            >
              <ImagePlus size={13} />
              <span>{includeImages ? '✓ বই + ছবি/ডায়াগ্রাম মোড চালু' : 'ছবি/ডায়াগ্রাম যোগ করুন (ঐচ্ছিক)'}</span>
            </button>
            {(parsed.frontMatterRemoved || parsed.backMatterRemoved) && (
              <button
                type="button"
                onClick={() => setShowRemoved(v => !v)}
                className="px-3 py-1.5 rounded-full font-bold bg-[#FFF5D6] text-[#92580A] inline-flex items-center gap-1"
              >
                {showRemoved ? <EyeOff size={13} /> : <Eye size={13} />}
                <span>{showRemoved ? 'বাদ দেওয়া অংশ লুকান' : 'বাদ দেওয়া অংশ দেখুন'}</span>
              </button>
            )}
          </div>
        )}

        {showRemoved && (parsed.frontMatterRemoved || parsed.backMatterRemoved) && (
          <div className="p-3 rounded-2xl bg-[#FFF5D6]/60 border border-amber-200 text-[11px] text-slate-700 space-y-2 max-h-40 overflow-y-auto">
            {parsed.frontMatterRemoved && (
              <div>
                <p className="font-extrabold text-[#92580A]">বাদ দেওয়া শুরুর অংশ (Front Matter):</p>
                <p className="line-clamp-3">{parsed.frontMatterRemoved}</p>
              </div>
            )}
            {parsed.backMatterRemoved && (
              <div>
                <p className="font-extrabold text-[#92580A]">বাদ দেওয়া শেষের অংশ (Notes/Index):</p>
                <p className="line-clamp-3">{parsed.backMatterRemoved}</p>
              </div>
            )}
          </div>
        )}

        {parsed.suspiciousCapsCount > 0 && (
          <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-800 font-semibold">
            {parsed.suspiciousCapsCount}টি জায়গায় ছোট/ভাঙা Drop Cap থাকতে পারে — পাবলিশের আগে প্রিভিউ দেখে নিন।
          </div>
        )}

        {parsed.detectedHeadings.length > 0 && (
          <div className="p-3 rounded-2xl bg-[#E8F5EE]/70 border border-[#BEE3CE] space-y-1.5">
            <p className="text-[11px] font-extrabold text-[#08543F]">
              শনাক্ত করা Subheading ({parsed.detectedHeadings.length}টি — আলাদা হেডিং হিসেবে দেখানো হবে):
            </p>
            <div className="flex flex-wrap gap-1.5">
              {parsed.detectedHeadings.slice(0, 12).map(h => (
                <span
                  key={h}
                  className="text-[11px] px-2.5 py-0.5 rounded-full bg-white border border-[#BEE3CE] text-[#11231D] font-bold"
                >
                  {h}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Live Chapter Preview with Import Report & Inline Paragraph + Image Flow */}
        {parsed.chapters.length > 0 && (
          <div className="p-4 rounded-2xl bg-[#FAF9F5] border border-[#EAE6DC] space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-extrabold text-[#08543F] flex items-center gap-1.5">
                <Layers size={14} />
                <span>অধ্যায় প্রিভিউ ({activeChapters.length} / {parsed.chapters.length}টি পাবলিশ হবে)</span>
              </span>
              {pdfSummary && (
                <span className="text-[11px] font-semibold text-slate-600">
                  {pdfSummary.frontMatterPages ? `Front: p.${pdfSummary.frontMatterPages} · ` : ''}
                  {pdfSummary.backMatterPages ? `Notes/Index: p.${pdfSummary.backMatterPages} · ` : ''}
                  {pdfSummary.removedHeaderFooterCount > 0 ? `Headers/footers: ${pdfSummary.removedHeaderFooterCount} lines` : ''}
                </span>
              )}
            </div>

            {pdfSummary && (pdfSummary.importReport.imagesFound > 0 || pdfSummary.importReport.flaggedForReview > 0) && (
              <div className="p-2.5 rounded-xl bg-white border border-[#EAE6DC] text-[11px] text-slate-700 flex flex-wrap gap-x-3 gap-y-1">
                <span className="font-extrabold text-[#08543F]">ইমপোর্ট রিপোর্ট:</span>
                <span>মোট ছবি: <strong>{pdfSummary.importReport.imagesFound}</strong></span>
                <span>রেফারেন্সে বসানো: <strong>{pdfSummary.importReport.autoPlacedByReference}</strong></span>
                <span>অবস্থানে বসানো: <strong>{pdfSummary.importReport.autoPlacedByPosition}</strong></span>
                <span>অটো-বাদ: <strong>{pdfSummary.importReport.autoRemoved}</strong></span>
                {pdfSummary.importReport.flaggedForReview > 0 && (
                  <span className="text-red-700 font-bold">
                    রিভিউ সতর্কতা: {pdfSummary.importReport.flaggedForReview}
                  </span>
                )}
              </div>
            )}

            <div className="max-h-[420px] overflow-y-auto divide-y divide-[#EAE6DC]">
              {parsed.chapters.map(ch => {
                const isExcluded = excludedIndices.has(ch.index)
                const isExpanded = expandedPreviewIdx === ch.index
                const hasFlags = (ch.flags?.length || 0) > 0
                const chImgs = chapterImages[ch.index] || []
                const keptCount = chImgs.filter(im => im.keep).length
                const effectiveBody = chapterBodyOverrides[ch.index] ?? ch.body
                const paras = effectiveBody.split(/\n\s*\n/).filter(Boolean)
                const effectiveTitle = chapterTitleOverrides[ch.index] ?? ch.title
                const isEditingBody = editingChapterIdx === ch.index

                const renderInlineImgCard = (im: (typeof chImgs)[number]) => (
                  <div
                    key={im.id}
                    className={`flex items-start gap-2.5 p-2 rounded-lg border text-[11px] my-1.5 ${
                      im.placedBy === 'fallback'
                        ? 'bg-red-50 border-red-300'
                        : im.keep
                          ? 'bg-[#E8F5EE]/50 border-[#BEE3CE]'
                          : 'bg-slate-50 border-slate-200 opacity-55'
                    }`}
                  >
                    <img
                      src={im.previewUrl}
                      alt={im.caption}
                      className="w-12 h-12 object-cover rounded-lg border border-[#EAE6DC] shrink-0"
                    />
                    <div className="flex-1 space-y-1 min-w-0">
                      <input
                        type="text"
                        value={im.caption}
                        onChange={ev => {
                          const val = ev.target.value
                          setChapterImages(prev => ({
                            ...prev,
                            [ch.index]: (prev[ch.index] || []).map(x =>
                              x.id === im.id ? { ...x, caption: val } : x
                            ),
                          }))
                        }}
                        placeholder="Caption (e.g. Figure 3.1: Habit Loop)"
                        className="w-full px-2 py-1 rounded border border-[#EAE6DC] bg-white text-[11px]"
                      />
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() =>
                            setChapterImages(prev => ({
                              ...prev,
                              [ch.index]: (prev[ch.index] || []).map(x =>
                                x.id === im.id
                                  ? { ...x, afterParagraph: Math.max(0, x.afterParagraph - 1) }
                                  : x
                              ),
                            }))
                          }
                          title="উপরে নিন"
                          className="p-1 rounded bg-white border border-[#EAE6DC] hover:border-[#08543F]"
                        >
                          <ArrowUp size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setChapterImages(prev => ({
                              ...prev,
                              [ch.index]: (prev[ch.index] || []).map(x =>
                                x.id === im.id
                                  ? { ...x, afterParagraph: Math.min(paras.length, x.afterParagraph + 1) }
                                  : x
                              ),
                            }))
                          }
                          title="নিচে নিন"
                          className="p-1 rounded bg-white border border-[#EAE6DC] hover:border-[#08543F]"
                        >
                          <ArrowDown size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPlacingImage(
                              placingImage?.imageId === im.id ? null : { chapterIndex: ch.index, imageId: im.id }
                            )
                          }
                          className={`px-2 py-0.5 rounded font-bold border ${
                            placingImage?.imageId === im.id
                              ? 'bg-[#08543F] text-white border-[#08543F]'
                              : 'bg-white text-slate-700 border-[#EAE6DC]'
                          }`}
                        >
                          {placingImage?.imageId === im.id ? 'প্যারাগ্রাফে ট্যাপ করুন…' : 'জায়গা বদল'}
                        </button>
                        <span className="text-slate-500">
                          {im.width}×{im.height} · {Math.round(im.blob.size / 1024)}KB
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setChapterImages(prev => ({
                              ...prev,
                              [ch.index]: (prev[ch.index] || []).map(x =>
                                x.id === im.id ? { ...x, keep: !x.keep } : x
                              ),
                            }))
                          }
                          className={`px-2 py-0.5 rounded font-bold ${
                            im.keep ? 'bg-red-50 text-red-700' : 'bg-[#E8F5EE] text-[#08543F]'
                          }`}
                        >
                          {im.keep ? 'বাদ দিন' : 'রাখুন'}
                        </button>
                      </div>
                    </div>
                  </div>
                )

                return (
                  <div key={ch.index} className="py-2 space-y-1.5">
                    <div
                      className={`flex items-center justify-between gap-2 text-xs ${
                        isExcluded ? 'opacity-40 line-through' : ''
                      }`}
                    >
                      <div className="flex items-center gap-1.5 flex-1 min-w-0">
                        <span className="font-bold text-slate-400 shrink-0">{ch.index}.</span>
                        <input
                          type="text"
                          value={effectiveTitle}
                          onChange={ev =>
                            setChapterTitleOverrides(prev => ({
                              ...prev,
                              [ch.index]: ev.target.value,
                            }))
                          }
                          className="font-bold text-[#11231D] bg-transparent border border-transparent hover:border-[#EAE6DC] focus:border-[#08543F] focus:bg-white rounded-md px-1.5 py-0.5 text-xs w-full min-w-0 focus:outline-none"
                        />
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {hasFlags && (
                          <span className="px-2 py-0.5 rounded-full bg-red-50 border border-red-200 text-red-700 text-[10px] font-bold">
                            {ch.flags![0]}
                          </span>
                        )}
                        {chImgs.length > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-[#E8F5EE] text-[#08543F] text-[10px] font-bold">
                            {keptCount}/{chImgs.length} ছবি
                          </span>
                        )}
                        <span className="px-2.5 py-0.5 rounded-full bg-white border border-[#EAE6DC] text-slate-600 font-semibold">
                          {ch.wordCount.toLocaleString()} words
                        </span>
                        <button
                          type="button"
                          onClick={() => setExpandedPreviewIdx(isExpanded ? null : ch.index)}
                          className="p-1 rounded-lg hover:bg-white text-slate-500"
                          title="প্যারাগ্রাফ ও ছবি দেখুন"
                        >
                          {isExpanded ? <EyeOff size={13} /> : <Eye size={13} />}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setExcludedIndices(prev => {
                              const next = new Set(prev)
                              if (next.has(ch.index)) next.delete(ch.index)
                              else next.add(ch.index)
                              return next
                            })
                          }
                          title={isExcluded ? 'আবার যুক্ত করুন' : 'বাদ দিন'}
                          className="p-1 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="p-2.5 rounded-xl bg-white border border-[#EAE6DC] text-[11px] text-slate-700 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold text-slate-500">
                            শব্দ সংখ্যা: {countWords(effectiveBody).toLocaleString()} words
                          </span>
                          <button
                            type="button"
                            onClick={() => setEditingChapterIdx(isEditingBody ? null : ch.index)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border transition-colors ${
                              isEditingBody
                                ? 'bg-[#08543F] text-white border-[#08543F]'
                                : 'bg-[#FAF9F5] text-[#11231D] border-[#EAE6DC] hover:border-[#08543F]'
                            }`}
                          >
                            <Pencil size={11} />
                            <span>{isEditingBody ? 'এডিট শেষ' : 'টেক্সট এডিট'}</span>
                          </button>
                        </div>

                        {isEditingBody && (
                          <textarea
                            rows={6}
                            value={effectiveBody}
                            onChange={ev =>
                              setChapterBodyOverrides(prev => ({
                                ...prev,
                                [ch.index]: ev.target.value,
                              }))
                            }
                            className="w-full p-2.5 rounded-xl border border-[#08543F]/40 bg-[#FAF9F5] text-xs font-mono text-[#11231D] focus:outline-none focus:border-[#08543F]"
                          />
                        )}

                        {hasFlags && (
                          <div className="text-red-700 font-bold">
                            সতর্কতা: {ch.flags!.join(' · ')}
                          </div>
                        )}

                        {chImgs.filter(im => im.afterParagraph === 0).map(renderInlineImgCard)}

                        <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
                          {paras.map((p, pIdx) => {
                            const paraNum = pIdx + 1
                            const attachedHere = chImgs.filter(im => im.afterParagraph === paraNum)
                            const isPlacingHere = placingImage?.chapterIndex === ch.index
                            const boxKey = `${ch.index}:${pIdx}`
                            const boxCfg = boxParagraphs[boxKey]
                            const isBoxed = Boolean(boxCfg?.enabled)
                            const toggleBox = () =>
                              setBoxParagraphs(prev => ({
                                ...prev,
                                [boxKey]: {
                                  enabled: !prev[boxKey]?.enabled,
                                  title: prev[boxKey]?.title || '',
                                },
                              }))
                            return (
                              <div key={pIdx} className="space-y-1">
                                <div
                                  onClick={() => {
                                    if (isPlacingHere && placingImage) {
                                      setChapterImages(prev => ({
                                        ...prev,
                                        [ch.index]: (prev[ch.index] || []).map(x =>
                                          x.id === placingImage.imageId
                                            ? { ...x, afterParagraph: paraNum }
                                            : x
                                        ),
                                      }))
                                      setPlacingImage(null)
                                      return
                                    }
                                    if (!p.startsWith('## ')) toggleBox()
                                  }}
                                  className={`flex items-center justify-between gap-2 px-2 py-1 rounded-lg border cursor-pointer ${
                                    isPlacingHere
                                      ? 'border-[#08543F] bg-[#E8F5EE]/40 hover:bg-[#DCF69A]/50'
                                      : isBoxed
                                        ? 'border-[#0A5C46] bg-[#EEF8D3]'
                                        : 'border-transparent hover:bg-[#FAF9F5]'
                                  }`}
                                >
                                  <p className="truncate text-slate-700 flex-1">
                                    <span className="font-bold text-slate-400 mr-1.5">P{paraNum}.</span>
                                    {p.replace(/^##\s+/, '📌 ')}
                                  </p>
                                  {!p.startsWith('## ') && (
                                    <button
                                      type="button"
                                      onClick={ev => {
                                        ev.stopPropagation()
                                        toggleBox()
                                      }}
                                      className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold border transition-colors ${
                                        isBoxed
                                          ? 'bg-[#0A5C46] text-white border-[#0A5C46]'
                                          : 'bg-white text-[#0A5C46] border-[#0A5C46]/40 hover:bg-[#EEF8D3]'
                                      }`}
                                      title="বক্স হিসেবে মার্ক করুন"
                                    >
                                      {isBoxed ? '✓ Box' : 'Box'}
                                    </button>
                                  )}
                                  {includeImages && (
                                    <label
                                      onClick={ev => ev.stopPropagation()}
                                      className="shrink-0 px-2 py-0.5 rounded-full bg-[#F5F4EE] hover:bg-[#DCF69A] text-[#08543F] text-[10px] font-bold cursor-pointer"
                                      title="এই প্যারাগ্রাফের পর ছবি যোগ করুন"
                                    >
                                      + ছবি
                                      <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={async ev => {
                                          const files = Array.from(ev.target.files || [])
                                          if (files.length === 0) return
                                          const added: typeof chImgs = []
                                          for (const f of files) {
                                            const comp = await compressImageToWebP(f)
                                            added.push({
                                              id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                                              blob: comp.blob,
                                              previewUrl: comp.previewUrl,
                                              width: comp.width,
                                              height: comp.height,
                                              caption: f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '),
                                              afterParagraph: paraNum,
                                              keep: true,
                                            })
                                          }
                                          setChapterImages(prev => ({
                                            ...prev,
                                            [ch.index]: [...(prev[ch.index] || []), ...added],
                                          }))
                                          ev.target.value = ''
                                        }}
                                      />
                                    </label>
                                  )}
                                </div>
                                {isBoxed && (
                                  <div className="pl-5 pr-2 pb-1">
                                    <input
                                      type="text"
                                      value={boxCfg?.title || ''}
                                      onChange={ev =>
                                        setBoxParagraphs(prev => ({
                                          ...prev,
                                          [boxKey]: {
                                            enabled: true,
                                            title: ev.target.value,
                                          },
                                        }))
                                      }
                                      placeholder="Optional box title..."
                                      className="w-full px-2.5 py-1 rounded-lg border border-[#0A5C46]/40 bg-[#FAF9F5] text-[11px] text-[#11231D] focus:outline-none focus:border-[#0A5C46]"
                                    />
                                  </div>
                                )}
                                {attachedHere.map(renderInlineImgCard)}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {resultMsg && (
          <div
            className={`p-3 rounded-xl text-xs font-semibold flex items-center gap-2 ${
              resultMsg.type === 'ok'
                ? 'bg-[#E8F5EE] text-[#08543F] border border-[#BEE3CE]'
                : 'bg-red-50 text-red-700 border border-red-200'
            }`}
          >
            {resultMsg.type === 'ok' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{resultMsg.text}</span>
          </div>
        )}

        <button
          type="button"
          onClick={handlePublishBook}
          disabled={publishing || !bookTitle.trim() || activeChapters.length === 0}
          className="btn-primary w-full rounded-full py-3 text-sm disabled:opacity-50"
        >
          {publishing ? <Loader2 size={16} className="animate-spin" /> : <BookOpen size={16} />}
          <span>
            {publishing
              ? publishProgress || 'পাবলিশ হচ্ছে...'
              : `নির্বাচিত অধ্যায় পাবলিশ করুন (${activeChapters.length}টি)`}
          </span>
        </button>
      </div>

      {/* ── Published Books Management Card ───────────────────────────── */}
      <div className="card-plain space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-extrabold text-[#11231D]">
              প্রকাশিত বইসমূহ (Manage Books)
            </h3>
            <p className="text-[11px] text-slate-500">
              সব বইয়ের কভার পরিবর্তন বা পুরো বই ডিলিট করুন।
            </p>
          </div>
          <button
            type="button"
            onClick={fetchPublishedBooks}
            disabled={loadingBooks}
            className="p-2 rounded-full border border-[#EAE6DC] bg-white hover:border-[#08543F] text-slate-600"
            title="রিফ্রেশ করুন"
          >
            <RefreshCw size={13} className={loadingBooks ? 'animate-spin' : ''} />
          </button>
        </div>

        {loadingBooks ? (
          <div className="py-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
            <Loader2 size={15} className="animate-spin text-[#08543F]" />
            <span>বইয়ের তালিকা লোড হচ্ছে...</span>
          </div>
        ) : publishedBooks.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            এখনো কোনো বই প্রকাশিত হয়নি।
          </p>
        ) : (
          <div className="divide-y divide-[#EAE6DC]">
            {publishedBooks.map(book => {
              const bKey = `${book.section}::${book.source}`
              const isBusy = updatingBookKey === bKey
              return (
                <div key={bKey} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {book.cover_image ? (
                      <img
                        src={book.cover_image}
                        alt={book.source}
                        className="w-10 h-14 rounded-lg object-cover border border-[#EAE6DC] shrink-0 bg-slate-100"
                      />
                    ) : (
                      <div className="w-10 h-14 rounded-lg bg-[#08543F] text-[#C6F36B] font-display font-extrabold text-sm flex items-center justify-center shrink-0">
                        {book.source.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#11231D] truncate">
                        {book.source}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {book.author} · {book.section} · {book.chapterCount}টি অধ্যায়
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <label
                      className={`px-2.5 py-1.5 rounded-full bg-[#EEF8D6] hover:bg-[#DCF69A] border border-[#C6F36B] text-[#11231D] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 ${
                        isBusy ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      {isBusy ? <Loader2 size={11} className="animate-spin" /> : <ImageIcon size={11} />}
                      <span>কভার বদলান</span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={isBusy}
                        className="hidden"
                        onChange={async ev => {
                          const f = ev.target.files?.[0]
                          if (!f) return
                          setUpdatingBookKey(bKey)
                          try {
                            const comp = await compressImageToWebP(f, 600, 120 * 1024)
                            const url = await uploadBookCoverToStorage(comp.blob, book.source)
                            const { error } = await supabase
                              .from('articles')
                              .update({ cover_image: url })
                              .eq('source', book.source)
                              .eq('section', book.section)
                            if (error) throw error
                            await fetchPublishedBooks()
                            onPublished?.()
                          } catch (err: any) {
                            setResultMsg({
                              type: 'err',
                              text: err?.message || 'কভার আপডেট করা যায়নি।',
                            })
                          } finally {
                            setUpdatingBookKey(null)
                            ev.target.value = ''
                          }
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={async () => {
                        if (
                          !window.confirm(
                            `"${book.source}" বইয়ের সব ${book.chapterCount}টি অধ্যায় স্থায়ীভাবে মুছে ফেলতে চান?`
                          )
                        ) {
                          return
                        }
                        setUpdatingBookKey(bKey)
                        try {
                          const { error } = await supabase
                            .from('articles')
                            .delete()
                            .eq('source', book.source)
                            .eq('section', book.section)
                          if (error) throw error
                          await fetchPublishedBooks()
                          onPublished?.()
                        } catch (err: any) {
                          setResultMsg({
                            type: 'err',
                            text: err?.message || 'বইটি ডিলিট করা যায়নি।',
                          })
                        } finally {
                          setUpdatingBookKey(null)
                        }
                      }}
                      title="পুরো বই মুছে ফেলুন"
                      className="p-1.5 rounded-lg border border-slate-200 text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 disabled:opacity-50"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
