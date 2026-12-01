import * as pdfjsLib from 'pdfjs-dist'
import { compressImageToWebP } from './bookImageHelper'

export interface InlineChapterImage {
  id: string
  blob: Blob
  previewUrl: string
  width: number
  height: number
  caption: string
  label: string | null
  afterParagraph: number
  keep: boolean
  placedBy: 'reference' | 'position' | 'fallback' | 'manual'
  autoRemovedReason?: string
  debugInfo?: {
    page: number
    y: number
    imgTop: number
    nearestLineText: string
    paragraphIndex: number
    method: 'reference' | 'position' | 'fallback'
  }
}

export interface PdfImportReport {
  imagesFound: number
  autoPlacedByReference: number
  autoPlacedByPosition: number
  autoRemoved: number
  flaggedForReview: number
}

export interface PdfChapterOutput {
  index: number
  title: string
  body: string
  wordCount: number
  firstLines: string[]
  lastLines: string[]
  flags: string[]
  inlineImages?: InlineChapterImage[]
  chapterReport?: {
    placedByReferencePages: number[]
    placedByPositionPages: number[]
    removedPages: number[]
  }
}

export interface PdfExtractSummary {
  isScanned: boolean
  totalPages: number
  usedBookmarks: boolean
  bodyFontSize: number
  frontMatterPages: string | null
  backMatterPages: string | null
  removedHeaderFooterCount: number
  removedWatermarkCount: number
  detectedHeadings: string[]
  chapters: PdfChapterOutput[]
  frontMatterText: string
  backMatterText: string
  importReport: PdfImportReport
  coverBlob?: Blob | null
  coverPreviewUrl?: string | null
}

interface RawSpan {
  str: string
  x: number
  y: number
  width: number
  fontSize: number
  isBold: boolean
  isItalic: boolean
}

interface PdfLine {
  pageNum: number
  pageHeight: number
  y: number
  x: number
  fontSize: number
  isBold: boolean
  text: string
}

interface TocEntry {
  title: string
  pageNum: number
}

const FRONT_MATTER_TITLE_RE =
  /^(?:cover|title\s*page|copyright|dedication|epigraph|praise|endorsements?|contents|table\s+of\s+contents|front\s*matter|halftitle|half\s*title)$/i
const BACK_MATTER_TITLE_RE =
  /^(?:notes|endnotes|references|bibliography|index|acknowledgments|acknowledgements|about\s+the\s+author|appendix|glossary)$/i
const WATERMARK_RE = /(?:digibook\s*bd|oceanofpdf|pdfdrive|z-?lib\.?org)/i

function countWords(text: string): number {
  return (text.trim().match(/\S+/g) || []).length
}

function getChapterFlags(body: string, wordCount: number): string[] {
  const flags: string[] = []
  if (wordCount < 300) {
    flags.push(`অধ্যায়টি খুব ছোট (${wordCount} শব্দ < 300)`)
  }
  const paras = body.split(/\n\s*\n/).filter(Boolean)
  if (paras.some(p => countWords(p) > 400)) {
    flags.push('৪০০+ শব্দের বড় প্যারাগ্রাফ আছে')
  }
  if (paras.some(p => /^[A-Za-z]$/.test(p.trim()))) {
    flags.push('এক অক্ষরের আলাদা লাইন পাওয়া গেছে')
  }
  return flags
}

function getPreviewLines(body: string): { firstLines: string[]; lastLines: string[] } {
  const lines = body
    .split(/\n+/)
    .map(l => l.replace(/^##\s+/, '').trim())
    .filter(Boolean)
  const firstLines = lines.slice(0, 3)
  const lastLines = lines.length > 3 ? lines.slice(-3) : []
  return { firstLines, lastLines }
}

async function resolveOutlineEntries(pdf: pdfjsLib.PDFDocumentProxy): Promise<TocEntry[]> {
  try {
    const outline = await pdf.getOutline()
    if (!outline || outline.length === 0) return []

    const entries: TocEntry[] = []
    const walk = async (items: any[]) => {
      for (const item of items) {
        let pageNum: number | null = null
        try {
          let dest = item.dest
          if (typeof dest === 'string') {
            dest = await pdf.getDestination(dest)
          }
          if (Array.isArray(dest) && dest[0]) {
            const idx = await pdf.getPageIndex(dest[0])
            pageNum = idx + 1
          }
        } catch {
          // ignore unresolvable dest
        }
        if (pageNum !== null && item.title) {
          entries.push({ title: String(item.title).trim(), pageNum })
        }
        if (Array.isArray(item.items) && item.items.length > 0 && entries.length < 60) {
          await walk(item.items)
        }
      }
    }
    await walk(outline)

    // Deduplicate and sort by pageNum
    const seen = new Set<string>()
    return entries
      .filter(e => {
        const key = `${e.pageNum}:${e.title.toLowerCase()}`
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .sort((a, b) => a.pageNum - b.pageNum)
  } catch {
    return []
  }
}

function normalizeHeaderKey(text: string): string {
  return text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase()
}

interface ParaSourceLine {
  pageNum: number
  y: number
  text: string
}

function joinLinesToParagraphs(
  lines: PdfLine[],
  bodyFontSize: number,
  detectedHeadings: string[]
): { body: string; paraSources: ParaSourceLine[][] } {
  if (lines.length === 0) return { body: '', paraSources: [] }

  // Estimate normal line gap and left margin
  const gaps: number[] = []
  const leftXs: number[] = []
  for (let i = 0; i < lines.length; i++) {
    leftXs.push(Math.round(lines[i].x))
    if (i > 0 && lines[i].pageNum === lines[i - 1].pageNum) {
      const g = lines[i - 1].y - lines[i].y
      if (g > 2 && g < bodyFontSize * 3) gaps.push(g)
    }
  }
  gaps.sort((a, b) => a - b)
  const medianGap = gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : bodyFontSize * 1.35

  const xFreq = new Map<number, number>()
  leftXs.forEach(x => xFreq.set(Math.round(x / 4) * 4, (xFreq.get(Math.round(x / 4) * 4) || 0) + 1))
  let medianLeftX = leftXs[0] || 0
  let bestCount = -1
  xFreq.forEach((cnt, xVal) => {
    if (cnt > bestCount) {
      bestCount = cnt
      medianLeftX = xVal
    }
  })

  const blocks: { text: string; sources: ParaSourceLine[] }[] = []
  let curPara = ''
  let curSources: ParaSourceLine[] = []

  const flushPara = () => {
    const cleaned = curPara
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/\s+([,.;:!?])/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim()
    if (cleaned) blocks.push({ text: cleaned, sources: curSources })
    curPara = ''
    curSources = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    let t = line.text.trim()
    if (!t) continue

    // Merge split drop-cap: single uppercase letter at start of block or much larger font
    if (
      /^[A-Z]$/.test(t) &&
      line.fontSize >= bodyFontSize * 1.6 &&
      i + 1 < lines.length
    ) {
      lines[i + 1] = {
        ...lines[i + 1],
        text: `${t}${lines[i + 1].text.trimStart()}`,
      }
      continue
    }

    // Preserve bullet and numbered list items as distinct paragraphs
    const isListLine =
      line.fontSize < bodyFontSize * 1.18 &&
      /^(?:[•●▪■◦–—-]\s+|\d{1,2}[.)]\s+)/.test(t)
    if (isListLine) {
      flushPara()
      t = t.replace(/^[•●▪■◦–—]\s+/, '- ')
      curPara = t
      curSources.push({ pageNum: line.pageNum, y: line.y, text: t })
      continue
    }

    // Detect large-font or bold blocks: merge consecutive lines of the same size BEFORE deciding if heading
    const isLargeOrCapsOrBold =
      line.fontSize >= bodyFontSize * 1.22 ||
      (/^[A-Z][A-Z0-9\s'’\-:]{3,60}$/.test(t) && countWords(t) >= 2 && countWords(t) <= 10 && !/^(?:CHAPTER|PART)\b/i.test(t)) ||
      (line.isBold && countWords(t) <= 9 && !/[.,;!?]$/.test(t) && t.length <= 70)

    if (isLargeOrCapsOrBold) {
      let mergedText = t
      const mergedSources: ParaSourceLine[] = [{ pageNum: line.pageNum, y: line.y, text: t }]
      let j = i + 1
      while (j < lines.length) {
        const nextL = lines[j]
        const samePageNext = nextL.pageNum === line.pageNum
        const gapNext = samePageNext ? lines[j - 1].y - nextL.y : 0
        const sameSize = Math.abs(nextL.fontSize - line.fontSize) <= 0.8
        const nextTrim = nextL.text.trim()
        if (samePageNext && sameSize && gapNext <= medianGap * 1.8 && nextTrim) {
          mergedText += ' ' + nextTrim
          mergedSources.push({ pageNum: nextL.pageNum, y: nextL.y, text: nextTrim })
          j++
        } else {
          break
        }
      }
      i = j - 1
      mergedText = mergedText.replace(/\s{2,}/g, ' ').trim()
      const mWords = countWords(mergedText)
      const looksLikeQuote =
        /^[“"']/.test(mergedText) ||
        /[”"']$/.test(mergedText) ||
        /[.,;]$/.test(mergedText)

      if (mWords <= 12 && !looksLikeQuote) {
        flushPara()
        if (!detectedHeadings.includes(mergedText)) detectedHeadings.push(mergedText)
        blocks.push({ text: `## ${mergedText}`, sources: mergedSources })
        continue
      } else {
        flushPara()
        blocks.push({ text: mergedText, sources: mergedSources })
        continue
      }
    }

    const prev = i > 0 ? lines[i - 1] : null
    const samePage = prev && prev.pageNum === line.pageNum
    const vGap = samePage && prev ? prev.y - line.y : 0
    const isIndent = line.x > medianLeftX + bodyFontSize * 0.9
    const prevEndedSentence = /[.!?]["”’']?$/.test(curPara.trim())
    const startsLower = /^[*=]*[a-z]/.test(t)

    if (curPara) {
      if (!samePage) {
        if (prevEndedSentence && !startsLower && isIndent) {
          flushPara()
        }
      } else if (vGap > medianGap * 1.45 || (isIndent && prevEndedSentence)) {
        flushPara()
      }
    }

    if (!curPara) {
      curPara = t
    } else if (/[a-zA-Z]-$/.test(curPara) && /^[a-z]/.test(t)) {
      curPara = curPara.slice(0, -1) + t
    } else {
      curPara += ' ' + t
    }
    curSources.push({ pageNum: line.pageNum, y: line.y, text: t })
  }
  flushPara()

  // Rebuild very long paragraphs (> 120 words) + dialogue breaks while preserving source mapping
  const finalParas: string[] = []
  const paraSources: ParaSourceLine[][] = []
  for (const b of blocks) {
    if (b.text.startsWith('## ')) {
      finalParas.push(b.text)
      paraSources.push(b.sources)
      continue
    }
    const withDialogue = b.text.replace(/([.!?]["”’']?)\s+(?=[“"'][A-Z])/g, '$1\n\n')
    for (const sp of withDialogue.split(/\n\s*\n/)) {
      const sTrim = sp.trim()
      if (!sTrim) continue
      if (countWords(sTrim) <= 120) {
        finalParas.push(sTrim)
        paraSources.push(b.sources)
        continue
      }
      const sentences = sTrim.split(/(?<=[.!?]["”’']?)\s+/)
      let chunk = ''
      let chunkWc = 0
      for (const s of sentences) {
        const sw = countWords(s)
        if (chunkWc >= 60 && chunkWc + sw > 120) {
          finalParas.push(chunk.trim())
          paraSources.push(b.sources)
          chunk = s
          chunkWc = sw
        } else {
          chunk += (chunk ? ' ' : '') + s
          chunkWc += sw
        }
      }
      if (chunk.trim()) {
        finalParas.push(chunk.trim())
        paraSources.push(b.sources)
      }
    }
  }

  return { body: finalParas.join('\n\n'), paraSources }
}

const CAPTION_LINE_RE = /^(?:figure|fig\.?|table|chart|exhibit|diagram)\s*[\d.:a-zA-Z-]*/i

function mulTransform(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]
}

interface RawExtractedPageImage {
  pageNum: number
  y: number
  imgBottom: number
  imgTop: number
  pdfWidth: number
  pdfHeight: number
  pageWidth: number
  pageHeight: number
  blob: Blob
  imageHash: string
  width: number
  height: number
  previewUrl: string
  caption: string
  label: string | null
  keep: boolean
  autoRemovedReason?: string
}

async function computeBlobHash(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer())
  let h = 2166136261
  const step = Math.max(1, Math.floor(buf.length / 256))
  for (let i = 0; i < buf.length; i += step) {
    h ^= buf[i]
    h = Math.imul(h, 16777619)
  }
  return `${buf.length}:${h >>> 0}`
}

function trimCanvasWhitespace(source: HTMLCanvasElement, padding = 10): HTMLCanvasElement {
  const w = source.width
  const h = source.height
  const ctx = source.getContext('2d')
  if (!ctx) return source
  const { data } = ctx.getImageData(0, 0, w, h)
  let top = h, bottom = 0, left = w, right = 0
  let found = false

  for (let y = 0; y < h; y += 2) {
    for (let x = 0; x < w; x += 2) {
      const idx = (y * w + x) * 4
      const r = data[idx], g = data[idx + 1], b = data[idx + 2], a = data[idx + 3]
      if (a > 20 && (r < 245 || g < 245 || b < 245)) {
        if (y < top) top = y
        if (y > bottom) bottom = y
        if (x < left) left = x
        if (x > right) right = x
        found = true
      }
    }
  }
  if (!found) return source
  const tx = Math.max(0, left - padding)
  const ty = Math.max(0, top - padding)
  const tw = Math.min(w - tx, right - left + padding * 2)
  const th = Math.min(h - ty, bottom - top + padding * 2)
  if (tw < 40 || th < 40) return source

  const out = document.createElement('canvas')
  out.width = tw
  out.height = th
  const oCtx = out.getContext('2d')
  if (!oCtx) return source
  oCtx.drawImage(source, tx, ty, tw, th, 0, 0, tw, th)
  return out
}

async function extractImagesFromPage(
  page: pdfjsLib.PDFPageProxy,
  pageNum: number,
  pageWidth: number,
  pageHeight: number,
  pageLines: PdfLine[],
  fullScan: boolean
): Promise<RawExtractedPageImage[]> {
  const results: RawExtractedPageImage[] = []
  try {
    interface BboxCandidate {
      left: number
      bottom: number
      right: number
      top: number
      caption: string
      label: string | null
      keep: boolean
      autoRemovedReason?: string
    }
    const candidates: BboxCandidate[] = []

    if (fullScan) {
      const opList = await Promise.race([
        page.getOperatorList(),
        new Promise<null>(resolve => setTimeout(() => resolve(null), 1500)),
      ])
      if (opList) {
        const OPS = pdfjsLib.OPS
        let ctm = [1, 0, 0, 1, 0, 0]
        const stack: number[][] = []
        const seenBoxes = new Set<string>()

        for (let i = 0; i < opList.fnArray.length; i++) {
          const fn = opList.fnArray[i]
          const args = opList.argsArray[i]
          if (fn === OPS.save) {
            stack.push([...ctm])
          } else if (fn === OPS.restore) {
            ctm = stack.pop() || [1, 0, 0, 1, 0, 0]
          } else if (fn === OPS.transform && Array.isArray(args)) {
            ctm = mulTransform(ctm, args)
          } else if (fn === OPS.paintImageXObject && args?.[0]) {
            const pdfW = Math.abs(ctm[0]) || Math.hypot(ctm[0], ctm[1])
            const pdfH = Math.abs(ctm[3]) || Math.hypot(ctm[2], ctm[3])
            if (pdfW < 70 || pdfH < 70) continue

            const left = Math.max(0, Math.min(ctm[4], ctm[4] + ctm[0]))
            const bottom = Math.max(0, Math.min(ctm[5], ctm[5] + ctm[3]))
            const right = Math.min(pageWidth, left + pdfW)
            const top = Math.min(pageHeight, bottom + pdfH)
            const imgY = (bottom + top) / 2

            // Skip full-page background scans or tiny edge logos
            if (pdfW > pageWidth * 0.96 && pdfH > pageHeight * 0.92) continue
            const boxKey = `${Math.round(left / 10)}:${Math.round(bottom / 10)}:${Math.round(pdfW / 10)}`
            if (seenBoxes.has(boxKey)) continue
            seenBoxes.add(boxKey)

            let caption = ''
            let label: string | null = null
            let bestDist = Infinity
            for (const ln of pageLines) {
              if (CAPTION_LINE_RE.test(ln.text.trim())) {
                const dist = Math.abs(ln.y - imgY)
                if (dist < pdfH + 90 && dist < bestDist) {
                  bestDist = dist
                  caption = ln.text.trim()
                  const lblMatch = caption.match(/^(?:figure|fig\.?|table|chart|exhibit|diagram)\s*[\d.]+/i)
                  label = lblMatch ? lblMatch[0] : null
                }
              }
            }

            const inEdge = imgY > pageHeight * 0.92 || imgY < pageHeight * 0.08
            const tooSmall = pdfW < 100 || pdfH < 100
            const narrowNoCaption = !caption && pdfW < pageWidth * 0.2

            let keep = true
            let autoRemovedReason: string | undefined
            if (tooSmall) {
              keep = false
              autoRemovedReason = 'ছোট আইকন (<100pt)'
            } else if (inEdge) {
              keep = false
              autoRemovedReason = 'পেজের উপরের/নিচের ৮% মার্জিনে'
            } else if (narrowNoCaption) {
              keep = false
              autoRemovedReason = 'ক্যাপশনহীন ও সরু ছবি'
            }

            candidates.push({ left, bottom, right, top, caption, label, keep, autoRemovedReason })
          }
        }
      }
    }

    // Also add vector-diagram candidates above any "FIGURE 1:" / "TABLE" / "CHART" caption
    const captionLines = pageLines.filter(ln => CAPTION_LINE_RE.test(ln.text.trim()))
    for (const capLn of captionLines) {
      const hasNearby = candidates.some(c => Math.abs((c.bottom + c.top) / 2 - capLn.y) < 160)
      if (hasNearby) continue

      const upperLines = pageLines.filter(
        ln => ln.y > capLn.y + 90 && ln.y < pageHeight * 0.92 && countWords(ln.text) >= 5
      )
      const topPdfY = upperLines.length > 0 ? Math.min(...upperLines.map(u => u.y)) - 12 : pageHeight * 0.92
      const bottomPdfY = capLn.y + 14
      if (topPdfY - bottomPdfY < 70) continue

      const lblMatch = capLn.text.trim().match(/^(?:figure|fig\.?|table|chart|exhibit|diagram)\s*[\d.]+/i)
      candidates.push({
        left: 0,
        bottom: bottomPdfY,
        right: pageWidth,
        top: topPdfY,
        caption: capLn.text.trim(),
        label: lblMatch ? lblMatch[0] : null,
        keep: true,
      })
    }

    if (candidates.length === 0) return results

    // Render page ONCE via safe page.render (never hangs on page.objs.get!) and crop each candidate bbox
    const scale = 2.0
    const renderVp = page.getViewport({ scale })
    const fullCanvas = document.createElement('canvas')
    fullCanvas.width = Math.round(renderVp.width)
    fullCanvas.height = Math.round(renderVp.height)
    const fCtx = fullCanvas.getContext('2d')
    if (!fCtx) return results

    await Promise.race([
      page.render({ canvasContext: fCtx, viewport: renderVp, canvas: fullCanvas } as any).promise,
      new Promise<void>(resolve => setTimeout(resolve, 3500)),
    ])

    for (const cand of candidates) {
      const cropLeftPx = Math.max(0, Math.round(cand.left * scale))
      const cropRightPx = Math.min(fullCanvas.width, Math.round(cand.right * scale))
      const cropTopPx = Math.max(0, Math.round((pageHeight - cand.top) * scale))
      const cropBottomPx = Math.min(fullCanvas.height, Math.round((pageHeight - cand.bottom) * scale))
      const cropW = cropRightPx - cropLeftPx
      const cropH = cropBottomPx - cropTopPx
      if (cropW < 60 || cropH < 60) continue

      const cropCanvas = document.createElement('canvas')
      cropCanvas.width = cropW
      cropCanvas.height = cropH
      const cCtx = cropCanvas.getContext('2d')
      if (!cCtx) continue
      cCtx.drawImage(fullCanvas, cropLeftPx, cropTopPx, cropW, cropH, 0, 0, cropW, cropH)

      const trimmedCanvas = trimCanvasWhitespace(cropCanvas)
      const rawCrop = await new Promise<Blob | null>(res => trimmedCanvas.toBlob(b => res(b), 'image/png'))
      if (!rawCrop) continue
      const compressed = await compressImageToWebP(rawCrop, 1000, 200 * 1024)
      const imageHash = await computeBlobHash(compressed.blob)

      results.push({
        pageNum,
        y: (cand.bottom + cand.top) / 2,
        imgBottom: cand.bottom,
        imgTop: cand.top,
        pdfWidth: cand.right - cand.left,
        pdfHeight: cand.top - cand.bottom,
        pageWidth,
        pageHeight,
        blob: compressed.blob,
        imageHash,
        width: compressed.width,
        height: compressed.height,
        previewUrl: compressed.previewUrl,
        caption: cand.caption,
        label: cand.label,
        keep: cand.keep,
        autoRemovedReason: cand.autoRemovedReason,
      })
    }
  } catch {
    // Non-fatal image extraction error on page
  }
  return results
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Places extracted images inline inside a chapter's paragraph list.
 * Coordinate system: pdf.js y=0 is at the BOTTOM of the page, y=pageHeight is at the TOP.
 * Each RawExtractedPageImage stores img.y (vertical center), imgBottom = cand.bottom, imgTop = cand.top.
 * - Rule 1 (Reference override): exact whole-label match (e.g. "Figure 2.1" does not match "Figure 2.10").
 * - Rule 2 (Position-based): find body lines on the same page with y >= imgTop - 4, take the lowest
 *   (nearest above) and insert after its paragraph. If none, insert before the first paragraph that
 *   STARTS on that page. If that page has no body text, insert after the last paragraph of the nearest
 *   earlier page with text. Never fall back to the middle; if nothing matches, append at end as fallback.
 */
function attachImagesToChapter(
  body: string,
  paraSources: ParaSourceLine[][],
  pageImages: RawExtractedPageImage[],
  report: PdfImportReport
): {
  inlineImages: InlineChapterImage[]
  chapterReport: {
    placedByReferencePages: number[]
    placedByPositionPages: number[]
    removedPages: number[]
  }
  fallbackCount: number
} {
  const chapterReport = {
    placedByReferencePages: [] as number[],
    placedByPositionPages: [] as number[],
    removedPages: [] as number[],
  }
  if (pageImages.length === 0) return { inlineImages: [], chapterReport, fallbackCount: 0 }
  const paras = body.split(/\n\s*\n/).filter(Boolean)
  if (paras.length === 0) return { inlineImages: [], chapterReport, fallbackCount: 0 }

  let fallbackCount = 0
  const tempItems: { item: InlineChapterImage; imgTop: number; pageNum: number }[] = []

  for (let i = 0; i < pageImages.length; i++) {
    const img = pageImages[i]
    let afterParagraph = -1
    let method: 'reference' | 'position' | 'fallback' = 'position'
    let nearestLineText = ''

    // 1. Exact whole-label reference override (no generic "see the diagram" regex)
    if (img.label) {
      const labelRe = new RegExp(`\\b${escapeRegExp(img.label)}(?!\\d|\\.)`, 'i')
      const refIdx = paras.findIndex(p => labelRe.test(p))
      if (refIdx !== -1) {
        afterParagraph = refIdx + 1
        method = 'reference'
        nearestLineText = paras[refIdx].slice(0, 60)
      }
    }

    // 2. Position-based placement using paraSources (no text search)
    if (afterParagraph === -1) {
      let bestAboveY = Infinity
      let bestAboveParaIdx = -1
      let bestAboveText = ''

      for (let pIdx = 0; pIdx < paraSources.length; pIdx++) {
        for (const src of paraSources[pIdx]) {
          if (src.pageNum === img.pageNum && src.y >= img.imgTop - 4) {
            if (src.y < bestAboveY) {
              bestAboveY = src.y
              bestAboveParaIdx = pIdx
              bestAboveText = src.text
            }
          }
        }
      }

      if (bestAboveParaIdx !== -1) {
        afterParagraph = bestAboveParaIdx + 1
        nearestLineText = bestAboveText.slice(0, 60)
        method = 'position'
      } else {
        // Image is above all body text on page P -> insert before the first paragraph that STARTS on page P
        const firstParaStartingOnPage = paraSources.findIndex(
          srcs => srcs.length > 0 && srcs[0].pageNum === img.pageNum
        )
        if (firstParaStartingOnPage !== -1) {
          afterParagraph = firstParaStartingOnPage
          nearestLineText = paraSources[firstParaStartingOnPage][0]?.text.slice(0, 60) || ''
          method = 'position'
        } else {
          // Page has no body text -> find last paragraph of nearest earlier page with text
          let bestEarlierPage = -1
          let bestEarlierParaIdx = -1
          for (let pIdx = 0; pIdx < paraSources.length; pIdx++) {
            for (const src of paraSources[pIdx]) {
              if (src.pageNum < img.pageNum && src.pageNum >= bestEarlierPage) {
                bestEarlierPage = src.pageNum
                bestEarlierParaIdx = pIdx
                nearestLineText = src.text.slice(0, 60)
              }
            }
          }
          if (bestEarlierParaIdx !== -1) {
            afterParagraph = bestEarlierParaIdx + 1
            method = 'position'
          }
        }
      }
    }

    // 3. Last-resort fallback: end of chapter, flagged in red
    if (afterParagraph === -1) {
      afterParagraph = paras.length
      method = 'fallback'
      fallbackCount++
    }

    const clampedAfter = Math.max(0, Math.min(afterParagraph, paras.length))

    if (img.keep) {
      if (method === 'reference') {
        report.autoPlacedByReference++
        chapterReport.placedByReferencePages.push(img.pageNum)
      } else {
        report.autoPlacedByPosition++
        chapterReport.placedByPositionPages.push(img.pageNum)
      }
    } else {
      report.autoRemoved++
      chapterReport.removedPages.push(img.pageNum)
    }

    const debugInfo = {
      page: img.pageNum,
      y: Math.round(img.y),
      imgTop: Math.round(img.imgTop),
      nearestLineText,
      paragraphIndex: clampedAfter,
      method,
    }
    console.debug('[PDF Image Place]', debugInfo)

    tempItems.push({
      pageNum: img.pageNum,
      imgTop: img.imgTop,
      item: {
        id: `pdf-img-${img.pageNum}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        blob: img.blob,
        previewUrl: img.previewUrl,
        width: img.width,
        height: img.height,
        caption: img.caption || '',
        label: img.label,
        afterParagraph: clampedAfter,
        keep: img.keep,
        placedBy: method,
        autoRemovedReason: img.autoRemovedReason,
        debugInfo,
      },
    })
  }

  // Stable order: afterParagraph ASC, then pageNum ASC, then imgTop DESC (top-to-bottom on page)
  tempItems.sort(
    (a, b) =>
      a.item.afterParagraph - b.item.afterParagraph ||
      a.pageNum - b.pageNum ||
      b.imgTop - a.imgTop
  )

  return {
    inlineImages: tempItems.map(t => t.item),
    chapterReport,
    fallbackCount,
  }
}

async function extractPdfFirstPageCover(
  pdf: pdfjsLib.PDFDocumentProxy
): Promise<{ blob: Blob; previewUrl: string } | null> {
  try {
    if (pdf.numPages < 1) return null
    const page = await pdf.getPage(1)
    const viewport = page.getViewport({ scale: 1.2 })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) return null

    await Promise.race([
      page.render({ canvasContext: ctx, viewport, canvas } as any).promise,
      new Promise<void>(resolve => setTimeout(resolve, 3500)),
    ])

    const rawBlob = await new Promise<Blob | null>(res => canvas.toBlob(b => res(b), 'image/png'))
    if (!rawBlob) return null
    const compressed = await compressImageToWebP(rawBlob, 600, 120 * 1024)
    return { blob: compressed.blob, previewUrl: compressed.previewUrl }
  } catch {
    return null
  }
}

export async function extractPdfBookWithGeometry(
  arrayBuffer: ArrayBuffer,
  options: {
    stripFront: boolean
    stripBack: boolean
    extractImages?: boolean
    onProgress?: (msg: string) => void
  }
): Promise<PdfExtractSummary> {
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise
  const totalPages = pdf.numPages
  const outlineEntries = await resolveOutlineEntries(pdf)
  const autoCover = await extractPdfFirstPageCover(pdf)

  const allLines: PdfLine[] = []
  const rawImagesByPage = new Map<number, RawExtractedPageImage[]>()
  const sizeCounts = new Map<number, number>()
  let totalSelectableChars = 0
  const report: PdfImportReport = {
    imagesFound: 0,
    autoPlacedByReference: 0,
    autoPlacedByPosition: 0,
    autoRemoved: 0,
    flaggedForReview: 0,
  }

  for (let p = 1; p <= totalPages; p++) {
    options.onProgress?.(`PDF বিশ্লেষণ চলছে... (${p} / ${totalPages} পৃষ্ঠা)`)
    const page = await pdf.getPage(p)
    const viewport = page.getViewport({ scale: 1 })
    const pageWidth = viewport.width
    const pageHeight = viewport.height
    const content = await page.getTextContent()
    const styles = (content as any).styles || {}

    const spans: RawSpan[] = []
    for (const item of content.items as any[]) {
      if (!('str' in item)) continue
      const str = String(item.str || '')
      if (!str.trim()) continue
      totalSelectableChars += str.trim().length

      const t = Array.isArray(item.transform) ? item.transform : [1, 0, 0, 1, 0, 0]
      const x = Number(t[4] || 0)
      const y = Number(t[5] || 0)
      const fontSize = Math.round((Number(item.height) || Math.hypot(t[0], t[1]) || 12) * 10) / 10
      const width = Number(item.width) || str.length * (fontSize * 0.48)
      const fontMeta = styles[item.fontName]?.fontFamily || item.fontName || ''
      const isBold = /bold|black|heavy|semibold/i.test(String(fontMeta))
      const isItalic = /italic|oblique/i.test(String(fontMeta))

      // Deduplicate overprinted/shadow duplicate spans at the same bbox with the same text
      const trimStr = str.trim()
      const isDuplicate = spans.some(
        prev =>
          prev.str.trim() === trimStr &&
          Math.abs(prev.x - x) < 12 &&
          Math.abs(prev.y - y) < 5
      )
      if (isDuplicate) continue

      spans.push({ str, x, y, width, fontSize, isBold, isItalic })
      const roundedSize = Math.round(fontSize)
      sizeCounts.set(roundedSize, (sizeCounts.get(roundedSize) || 0) + trimStr.length)
    }

    // Separate large single-letter drop-cap spans (whose baseline sits 1-2 lines below the top line in PDF coords)
    const dropCaps: RawSpan[] = []
    const normalSpans: RawSpan[] = []
    for (const sp of spans) {
      if (/^[A-Z]$/.test(sp.str.trim()) && sp.fontSize >= 20) {
        dropCaps.push(sp)
      } else {
        normalSpans.push(sp)
      }
    }

    // Group normal spans into lines by y proximity
    normalSpans.sort((a, b) => b.y - a.y || a.x - b.x)
    const pageGroups: RawSpan[][] = []
    for (const sp of normalSpans) {
      const lastGroup = pageGroups[pageGroups.length - 1]
      if (lastGroup && Math.abs(lastGroup[0].y - sp.y) <= 3.5) {
        lastGroup.push(sp)
      } else {
        pageGroups.push([sp])
      }
    }

    // Attach each drop-cap to the topmost line just to its right (whose y is between dc.y - 2 and dc.y + dc.fontSize * 1.15)
    for (const dc of dropCaps) {
      const targetGroup = pageGroups.find(grp => {
        const lineY = grp[0].y
        const minX = Math.min(...grp.map(g => g.x))
        return lineY >= dc.y - 2 && lineY <= dc.y + dc.fontSize * 1.15 && minX >= dc.x - 4
      })
      if (targetGroup) {
        targetGroup.unshift({ ...dc, str: dc.str.trim(), x: dc.x - 1000 })
      } else {
        pageGroups.push([dc])
      }
    }
    pageGroups.sort((a, b) => b[0].y - a[0].y)

    const pageLines: PdfLine[] = []
    for (const grp of pageGroups) {
      grp.sort((a, b) => a.x - b.x)
      // Drop tiny raised footnote markers
      const maxGrpSize = Math.max(...grp.map(g => g.fontSize))
      const baseY = grp[0].y
      const filtered = grp.filter(g => {
        const isTinyRaised =
          g.fontSize < maxGrpSize * 0.72 &&
          g.y > baseY + 1.5 &&
          /^(?:\d{1,3}|[*†‡])$/.test(g.str.trim())
        return !isTinyRaised
      })
      if (filtered.length === 0) continue

      const totalChars = filtered.reduce((acc, g) => acc + g.str.trim().length, 0) || 1
      const boldChars = filtered.reduce((acc, g) => acc + (g.isBold ? g.str.trim().length : 0), 0)
      const lineIsBold = boldChars / totalChars >= 0.75

      let lineText = ''
      let rawTextTrack = ''
      let prevEnd = -1
      for (let idxG = 0; idxG < filtered.length; idxG++) {
        const g = filtered[idxG]
        const clean = g.str
        const isDropCapSpan = g.x < -500
        const needsSpace =
          prevEnd !== -1 &&
          !rawTextTrack.endsWith(' ') &&
          (g.x - prevEnd > g.fontSize * 0.22 ||
            (/[A-Z]{2,}$/.test(rawTextTrack) && /^[a-z]/.test(clean) && g.x - prevEnd > g.fontSize * 0.1))

        let spanOut = clean
        const trimmedSpan = clean.trim()
        if (!lineIsBold && !isDropCapSpan && trimmedSpan.length >= 2 && /[a-zA-Z0-9]/.test(trimmedSpan)) {
          const leadWs = clean.match(/^\s*/)?.[0] || ''
          const trailWs = clean.match(/\s*$/)?.[0] || ''
          const bulletLead = trimmedSpan.match(/^([•●▪■◦–—]\s+)([\s\S]+)$/)
          if (bulletLead) {
            const [, bMark, restText] = bulletLead
            if (g.isBold) {
              spanOut = `${leadWs}${bMark}**${restText}**${trailWs}`
            } else if (g.isItalic) {
              spanOut = `${leadWs}${bMark}*${restText}*${trailWs}`
            }
          } else if (g.isBold) {
            spanOut = `${leadWs}**${trimmedSpan}**${trailWs}`
          } else if (g.isItalic) {
            spanOut = `${leadWs}*${trimmedSpan}*${trailWs}`
          }
        }

        if (!lineText) {
          lineText = spanOut
          rawTextTrack = clean
        } else if (needsSpace) {
          lineText += ' ' + spanOut
          rawTextTrack += ' ' + clean
        } else {
          if (lineText.endsWith('**') && spanOut.startsWith('**')) {
            lineText = lineText.slice(0, -2) + spanOut.slice(2)
          } else if (
            lineText.endsWith('*') &&
            !lineText.endsWith('**') &&
            spanOut.startsWith('*') &&
            !spanOut.startsWith('**')
          ) {
            lineText = lineText.slice(0, -1) + spanOut.slice(1)
          } else {
            lineText += spanOut
          }
          rawTextTrack += clean
        }
        // Only merge drop-cap without a space if the next span starts with UPPERCASE (e.g. "O" + "N THE FINAL").
        // If drop-cap is "A" or "I" followed by lowercase (e.g. "A" + "psychologist"), keep a space!
        if (isDropCapSpan) {
          const nextSpan = filtered[idxG + 1]
          const nextStartsLower = nextSpan && /^[a-z]/.test(nextSpan.str.trim())
          if ((clean.trim() === 'A' || clean.trim() === 'I') && nextStartsLower) {
            prevEnd = g.x
          } else {
            prevEnd = -1
          }
        } else {
          prevEnd = g.x + g.width
        }
      }

      lineText = lineText.replace(/\*\*\s+\*\*/g, ' ').replace(/\*\s+\*/g, ' ')

      const avgSize =
        filtered.reduce((acc, g) => acc + g.fontSize * g.str.length, 0) /
        Math.max(1, filtered.reduce((acc, g) => acc + g.str.length, 0))

      const lineObj: PdfLine = {
        pageNum: p,
        pageHeight,
        y: baseY,
        x: filtered[0].x,
        fontSize: Math.round(avgSize * 10) / 10,
        isBold: lineIsBold,
        text: lineText.replace(/\s{2,}/g, ' ').trim(),
      }
      pageLines.push(lineObj)
      allLines.push(lineObj)
    }

    const hasCaptionOnPage = pageLines.some(ln => CAPTION_LINE_RE.test(ln.text.trim()))
    if (options.extractImages || hasCaptionOnPage) {
      const imgs = await extractImagesFromPage(
        page,
        p,
        pageWidth,
        pageHeight,
        pageLines,
        Boolean(options.extractImages)
      )
      if (imgs.length > 0) {
        report.imagesFound += imgs.length
        rawImagesByPage.set(p, imgs)
      }
    }
  }

  if (totalSelectableChars < 80) {
    return {
      isScanned: true,
      totalPages,
      usedBookmarks: false,
      bodyFontSize: 12,
      frontMatterPages: null,
      backMatterPages: null,
      removedHeaderFooterCount: 0,
      removedWatermarkCount: 0,
      detectedHeadings: [],
      chapters: [],
      frontMatterText: '',
      backMatterText: '',
      importReport: report,
      coverBlob: autoCover?.blob ?? null,
      coverPreviewUrl: autoCover?.previewUrl ?? null,
    }
  }

  // Body font size = mode
  let bodyFontSize = 12
  let maxChars = -1
  sizeCounts.forEach((chars, sz) => {
    if (chars > maxChars) {
      maxChars = chars
      bodyFontSize = sz
    }
  })

  // Count repeating top/bottom 8% header/footer lines
  const edgeLineFreq = new Map<string, Set<number>>()
  for (const l of allLines) {
    const inEdge = l.y > l.pageHeight * 0.92 || l.y < l.pageHeight * 0.08
    if (!inEdge) continue
    const key = normalizeHeaderKey(l.text)
    if (!key) continue
    if (!edgeLineFreq.has(key)) edgeLineFreq.set(key, new Set())
    edgeLineFreq.get(key)!.add(l.pageNum)
  }

  const repeatThreshold = Math.max(3, Math.floor(totalPages * 0.3))
  let removedHeaderFooterCount = 0
  let removedWatermarkCount = 0

  const cleanLines = allLines.filter(l => {
    if (WATERMARK_RE.test(l.text)) {
      removedWatermarkCount++
      return false
    }
    const inEdge = l.y > l.pageHeight * 0.92 || l.y < l.pageHeight * 0.08
    const inLooseEdge = l.y > l.pageHeight * 0.9 || l.y < l.pageHeight * 0.1
    if (inLooseEdge && /^(?:page\s*)?\d{1,4}$/i.test(l.text.trim())) {
      removedHeaderFooterCount++
      return false
    }
    if (inEdge) {
      const key = normalizeHeaderKey(l.text)
      const pages = edgeLineFreq.get(key)
      if (pages && pages.size >= repeatThreshold) {
        removedHeaderFooterCount++
        return false
      }
    }
    return true
  })

  // Auto-remove repeated decorative images ONLY when the SAME image hash appears on 3+ different pages
  const hashPages = new Map<string, Set<number>>()
  rawImagesByPage.forEach((imgs, pg) => {
    for (const im of imgs) {
      if (im.caption) continue
      if (!hashPages.has(im.imageHash)) hashPages.set(im.imageHash, new Set())
      hashPages.get(im.imageHash)!.add(pg)
    }
  })
  rawImagesByPage.forEach(imgs => {
    for (const im of imgs) {
      if (!im.caption) {
        const pages = hashPages.get(im.imageHash)
        if (pages && pages.size >= 3) {
          im.keep = false
          im.autoRemovedReason = `একই ছবি ${pages.size}টি পৃষ্ঠায় পুনরাবৃত্তি`
        }
      }
    }
  })

  const filterLinesOutsideImages = (lines: PdfLine[], imgs: RawExtractedPageImage[]): PdfLine[] => {
    if (imgs.length === 0) return lines
    return lines.filter(ln => {
      for (const im of imgs) {
        if (im.pageNum !== ln.pageNum || !im.keep) continue
        if (ln.y >= im.imgBottom - 4 && ln.y <= im.imgTop + 4) return false
        if (im.caption && ln.text.trim() === im.caption.trim()) return false
      }
      return true
    })
  }

  // Determine front/back matter page boundaries from bookmarks if available
  const detectedHeadings: string[] = []
  let frontEndPage = 0
  let backStartPage = totalPages + 1
  let frontMatterText = ''
  let backMatterText = ''

  if (outlineEntries.length >= 2) {
    const firstBodyIdx = outlineEntries.findIndex(
      e => !FRONT_MATTER_TITLE_RE.test(e.title) && !BACK_MATTER_TITLE_RE.test(e.title)
    )
    if (firstBodyIdx > 0) {
      frontEndPage = outlineEntries[firstBodyIdx].pageNum - 1
    }
    const firstBackIdx = outlineEntries.findIndex(
      (e, idx) => idx > Math.max(0, firstBodyIdx) && BACK_MATTER_TITLE_RE.test(e.title)
    )
    if (firstBackIdx !== -1) {
      backStartPage = outlineEntries[firstBackIdx].pageNum
    }

    if (frontEndPage >= 1) {
      frontMatterText = cleanLines
        .filter(l => l.pageNum <= frontEndPage)
        .map(l => l.text)
        .join('\n')
    }
    if (backStartPage <= totalPages) {
      backMatterText = cleanLines
        .filter(l => l.pageNum >= backStartPage)
        .map(l => l.text)
        .join('\n')
    }

    const bodyOutline = outlineEntries.filter(e => {
      if (options.stripFront && e.pageNum <= frontEndPage) return false
      if (options.stripBack && e.pageNum >= backStartPage) return false
      return true
    })

    if (bodyOutline.length >= 1) {
      const chapters: PdfChapterOutput[] = []
      const assignedImagePages = new Set<number>()

      for (let i = 0; i < bodyOutline.length; i++) {
        const startPage = bodyOutline[i].pageNum
        const endPage =
          i + 1 < bodyOutline.length
            ? bodyOutline[i + 1].pageNum - 1
            : options.stripBack
              ? backStartPage - 1
              : totalPages
        const effectiveEnd = Math.max(startPage, endPage)

        const chPageImgs: RawExtractedPageImage[] = []
        for (let pg = startPage; pg <= effectiveEnd; pg++) {
          if (assignedImagePages.has(pg)) continue
          assignedImagePages.add(pg)
          const imgs = rawImagesByPage.get(pg)
          if (imgs) {
            for (const im of imgs) {
              // pdf.js y=0 is bottom, y=pageHeight is top -> y > 0.55*pageHeight is top 45%
              if (pg === startPage && !im.caption && im.y > im.pageHeight * 0.55) {
                im.keep = false
                im.autoRemovedReason = 'অধ্যায়ের শুরুর অলংকরণ'
              }
              chPageImgs.push(im)
            }
          }
        }

        const rawChLines = cleanLines.filter(l => l.pageNum >= startPage && l.pageNum <= effectiveEnd)
        const chLines = filterLinesOutsideImages(rawChLines, chPageImgs)
        const { body: rawBody, paraSources: rawSources } = joinLinesToParagraphs(
          chLines,
          bodyFontSize,
          detectedHeadings
        )

        // Strip leading chapter-number line and duplicate chapter-title heading, and normalize ALL-CAPS lead-in
        const chTitleNorm = bodyOutline[i].title.replace(/^\d+[:.\s-]*/, '').trim().toLowerCase()
        const bodyParas = rawBody.split(/\n\s*\n/).filter(Boolean)
        const alignedSources = [...rawSources]
        while (bodyParas.length > 0) {
          const headClean = bodyParas[0].replace(/^##\s+/, '').trim()
          const isOnlyNum = /^(?:chapter\s+)?\d{1,3}$/i.test(headClean)
          const isDupTitle =
            chTitleNorm.length > 3 &&
            (headClean.toLowerCase() === chTitleNorm ||
              bodyOutline[i].title.toLowerCase().includes(headClean.toLowerCase()))
          if (isOnlyNum || isDupTitle) {
            bodyParas.shift()
            alignedSources.shift()
          } else {
            break
          }
        }
        // Normalize ALL-CAPS first-line lead-in (e.g. "IN 1898, A psychologist..." -> "In 1898, a psychologist...")
        const firstBodyIdx = bodyParas.findIndex(p => !p.startsWith('## '))
        if (firstBodyIdx !== -1) {
          bodyParas[firstBodyIdx] = bodyParas[firstBodyIdx].replace(
            /^([A-Z0-9][A-Z0-9,\s'’"-]{3,}?)(?=\s+[a-z])/,
            (_m, lead: string) => {
              const lower = lead.toLowerCase().replace(/\bi\b/g, 'I')
              return lower.charAt(0).toUpperCase() + lower.slice(1)
            }
          )
        }
        const body = bodyParas.join('\n\n')
        const paraSources = alignedSources
        const wc = countWords(body)

        // Skip tiny Part-divider stub pages (e.g. "THE 1ST LAW" with < 120 words)
        if (wc >= 120) {
          const { firstLines, lastLines } = getPreviewLines(body)
          const { inlineImages, chapterReport, fallbackCount } = attachImagesToChapter(
            body,
            paraSources,
            chPageImgs,
            report
          )
          const flags = getChapterFlags(body, wc)
          if (fallbackCount > 0) {
            flags.push(`${fallbackCount}টি ছবি Fallback পজিশনে শেষে বসানো হয়েছে — যাচাই করুন`)
          }
          if (flags.length > 0) report.flaggedForReview++

          chapters.push({
            index: chapters.length + 1,
            title: bodyOutline[i].title,
            body,
            wordCount: wc,
            firstLines,
            lastLines,
            flags,
            inlineImages,
            chapterReport,
          })
        }
      }

      if (chapters.length > 0) {
        return {
          isScanned: false,
          totalPages,
          usedBookmarks: true,
          bodyFontSize,
          frontMatterPages: frontEndPage >= 1 ? `1-${frontEndPage}` : null,
          backMatterPages: backStartPage <= totalPages ? `${backStartPage}-${totalPages}` : null,
          removedHeaderFooterCount,
          removedWatermarkCount,
          detectedHeadings,
          chapters,
          frontMatterText,
          backMatterText,
          importReport: report,
          coverBlob: autoCover?.blob ?? null,
          coverPreviewUrl: autoCover?.previewUrl ?? null,
        }
      }
    }
  }

  // No usable bookmarks -> return structured text joined cleanly by geometry for AdminBookTab's fallback splitter
  const allImgs: RawExtractedPageImage[] = []
  rawImagesByPage.forEach(arr => allImgs.push(...arr))
  const filteredFallbackLines = filterLinesOutsideImages(cleanLines, allImgs)
  const { body: bodyText, paraSources: fallbackSources } = joinLinesToParagraphs(
    filteredFallbackLines,
    bodyFontSize,
    detectedHeadings
  )
  const { inlineImages: fallbackInline, chapterReport: fallbackReport, fallbackCount: fbCount } =
    attachImagesToChapter(bodyText, fallbackSources, allImgs, report)
  const fallbackFlags = fbCount > 0 ? [`${fbCount}টি ছবি Fallback পজিশনে শেষে বসানো হয়েছে — যাচাই করুন`] : []
  return {
    isScanned: false,
    totalPages,
    usedBookmarks: false,
    bodyFontSize,
    frontMatterPages: null,
    backMatterPages: null,
    removedHeaderFooterCount,
    removedWatermarkCount,
    detectedHeadings,
    chapters: [
      {
        index: 1,
        title: 'Chapter 1',
        body: bodyText,
        wordCount: countWords(bodyText),
        ...getPreviewLines(bodyText),
        flags: fallbackFlags,
        inlineImages: fallbackInline,
        chapterReport: fallbackReport,
      },
    ],
    frontMatterText: '',
    backMatterText: '',
    importReport: report,
    coverBlob: autoCover?.blob ?? null,
    coverPreviewUrl: autoCover?.previewUrl ?? null,
  }
}
