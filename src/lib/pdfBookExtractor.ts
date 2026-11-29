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
  placedBy: 'reference' | 'position' | 'manual'
  autoRemovedReason?: string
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
}

interface RawSpan {
  str: string
  x: number
  y: number
  width: number
  fontSize: number
  isBold: boolean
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

function joinLinesToParagraphs(
  lines: PdfLine[],
  bodyFontSize: number,
  detectedHeadings: string[]
): string {
  if (lines.length === 0) return ''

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

  const blocks: string[] = []
  let curPara = ''

  const flushPara = () => {
    const cleaned = curPara
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/\s+([,.;:!?])/g, '$1')
      .replace(/\s{2,}/g, ' ')
      .trim()
    if (cleaned) blocks.push(cleaned)
    curPara = ''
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

    // Detect large-font or bold blocks: merge consecutive lines of the same size BEFORE deciding if heading
    const isLargeOrCapsOrBold =
      line.fontSize >= bodyFontSize * 1.22 ||
      (/^[A-Z][A-Z0-9\s'’\-:]{3,60}$/.test(t) && countWords(t) >= 2 && countWords(t) <= 10 && !/^(?:CHAPTER|PART)\b/i.test(t)) ||
      (line.isBold && countWords(t) <= 9 && !/[.,;!?]$/.test(t) && t.length <= 70)

    if (isLargeOrCapsOrBold) {
      let mergedText = t
      let j = i + 1
      while (j < lines.length) {
        const nextL = lines[j]
        const samePageNext = nextL.pageNum === line.pageNum
        const gapNext = samePageNext ? lines[j - 1].y - nextL.y : 0
        const sameSize = Math.abs(nextL.fontSize - line.fontSize) <= 0.8
        const nextTrim = nextL.text.trim()
        if (samePageNext && sameSize && gapNext <= medianGap * 1.8 && nextTrim) {
          mergedText += ' ' + nextTrim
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
        blocks.push(`## ${mergedText}`)
        continue
      } else {
        // Multi-line pull quote / epigraph -> keep as a single normal paragraph, NOT separate headings
        flushPara()
        blocks.push(mergedText)
        continue
      }
    }

    const prev = i > 0 ? lines[i - 1] : null
    const samePage = prev && prev.pageNum === line.pageNum
    const vGap = samePage && prev ? prev.y - line.y : 0
    const isIndent = line.x > medianLeftX + bodyFontSize * 0.9
    const prevEndedSentence = /[.!?]["”’']?$/.test(curPara.trim())
    const startsLower = /^[a-z]/.test(t)

    // Decide whether to start a new paragraph
    if (curPara) {
      if (!samePage) {
        // Across page boundaries: only break if previous ended a sentence AND next doesn't start lowercase
        if (prevEndedSentence && !startsLower && isIndent) {
          flushPara()
        }
      } else if (vGap > medianGap * 1.45 || (isIndent && prevEndedSentence)) {
        flushPara()
      }
    }

    // Join hyphenated line-endings or normal spaces
    if (!curPara) {
      curPara = t
    } else if (/[a-zA-Z]-$/.test(curPara) && /^[a-z]/.test(t)) {
      curPara = curPara.slice(0, -1) + t
    } else {
      curPara += ' ' + t
    }
  }
  flushPara()

  // Rebuild very long paragraphs (> 120 words) + dialogue breaks
  const finalParas: string[] = []
  for (const b of blocks) {
    if (b.startsWith('## ')) {
      finalParas.push(b)
      continue
    }
    const withDialogue = b.replace(/([.!?]["”’']?)\s+(?=[“"'][A-Z])/g, '$1\n\n')
    for (const sp of withDialogue.split(/\n\s*\n/)) {
      const sTrim = sp.trim()
      if (!sTrim) continue
      if (countWords(sTrim) <= 120) {
        finalParas.push(sTrim)
        continue
      }
      const sentences = sTrim.split(/(?<=[.!?]["”’']?)\s+/)
      let chunk = ''
      let chunkWc = 0
      for (const s of sentences) {
        const sw = countWords(s)
        if (chunkWc >= 60 && chunkWc + sw > 120) {
          finalParas.push(chunk.trim())
          chunk = s
          chunkWc = sw
        } else {
          chunk += (chunk ? ' ' : '') + s
          chunkWc += sw
        }
      }
      if (chunk.trim()) finalParas.push(chunk.trim())
    }
  }

  return finalParas.join('\n\n')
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

async function rawPdfImgToWebP(imgData: any): Promise<{ blob: Blob; width: number; height: number; previewUrl: string } | null> {
  if (!imgData || !imgData.width || !imgData.height) return null
  const canvas = document.createElement('canvas')
  canvas.width = imgData.width
  canvas.height = imgData.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  if (imgData.bitmap) {
    ctx.drawImage(imgData.bitmap, 0, 0)
  } else if (imgData.data) {
    const { width: w, height: h, data, kind } = imgData
    const rgba = new Uint8ClampedArray(w * h * 4)
    if (kind === 1 || data.length === w * h) {
      // Grayscale
      for (let i = 0; i < w * h; i++) {
        const v = data[i]
        rgba[i * 4] = v
        rgba[i * 4 + 1] = v
        rgba[i * 4 + 2] = v
        rgba[i * 4 + 3] = 255
      }
    } else if (kind === 2 || data.length === w * h * 3) {
      // RGB
      for (let i = 0; i < w * h; i++) {
        rgba[i * 4] = data[i * 3]
        rgba[i * 4 + 1] = data[i * 3 + 1]
        rgba[i * 4 + 2] = data[i * 3 + 2]
        rgba[i * 4 + 3] = 255
      }
    } else if (data.length === w * h * 4) {
      rgba.set(data)
    } else {
      return null
    }
    ctx.putImageData(new ImageData(rgba, w, h), 0, 0)
  } else {
    return null
  }

  const rawBlob = await new Promise<Blob | null>(res => canvas.toBlob(b => res(b), 'image/png'))
  if (!rawBlob) return null
  return compressImageToWebP(rawBlob, 800, 100 * 1024)
}

interface RawExtractedPageImage {
  pageNum: number
  y: number
  pdfWidth: number
  pdfHeight: number
  pageWidth: number
  pageHeight: number
  blob: Blob
  width: number
  height: number
  previewUrl: string
  caption: string
  label: string | null
  keep: boolean
  autoRemovedReason?: string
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
    if (fullScan) {
      const opList = await page.getOperatorList()
      const OPS = pdfjsLib.OPS
      let ctm = [1, 0, 0, 1, 0, 0]
      const stack: number[][] = []
      const seenNames = new Set<string>()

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
          const imgName = String(args[0])
          if (seenNames.has(imgName)) continue
          seenNames.add(imgName)

          const pdfW = Math.hypot(ctm[0], ctm[1])
          const pdfH = Math.hypot(ctm[2], ctm[3])
          if (pdfW < 40 || pdfH < 40) continue
          const imgY = ctm[5] + pdfH / 2

          const imgObj: any = await new Promise(resolve => {
            const timer = setTimeout(() => resolve(null), 400)
            try {
              if (page.objs.has(imgName)) {
                clearTimeout(timer)
                resolve(page.objs.get(imgName))
              } else {
                page.objs.get(imgName, (obj: any) => {
                  clearTimeout(timer)
                  resolve(obj)
                })
              }
            } catch {
              clearTimeout(timer)
              resolve(null)
            }
          })
          if (!imgObj || !imgObj.width || !imgObj.height) continue

          const compressed = await rawPdfImgToWebP(imgObj)
          if (!compressed) continue

          let caption = ''
          let label: string | null = null
          let bestDist = Infinity
          for (const ln of pageLines) {
            if (CAPTION_LINE_RE.test(ln.text.trim())) {
              const dist = Math.abs(ln.y - imgY)
              if (dist < pdfH + 80 && dist < bestDist) {
                bestDist = dist
                caption = ln.text.trim()
                const lblMatch = caption.match(/^(?:figure|fig\.?|table|chart|exhibit|diagram)\s*[\d.]+/i)
                label = lblMatch ? lblMatch[0] : null
              }
            }
          }

          const inEdge = imgY > pageHeight * 0.92 || imgY < pageHeight * 0.08
          const tooSmall = imgObj.width < 120 || imgObj.height < 120
          const narrowNoCaption = !caption && pdfW < pageWidth * 0.2

          let keep = true
          let autoRemovedReason: string | undefined
          if (tooSmall) {
            keep = false
            autoRemovedReason = 'ছোট আইকন (<120px)'
          } else if (inEdge) {
            keep = false
            autoRemovedReason = 'পেজের উপরের/নিচের ৮% মার্জিনে'
          } else if (narrowNoCaption) {
            keep = false
            autoRemovedReason = 'ক্যাপশনহীন ও সরু ছবি'
          }

          results.push({
            pageNum,
            y: imgY,
            pdfWidth: pdfW,
            pdfHeight: pdfH,
            pageWidth,
            pageHeight,
            blob: compressed.blob,
            width: compressed.width,
            height: compressed.height,
            previewUrl: compressed.previewUrl,
            caption,
            label,
            keep,
            autoRemovedReason,
          })
        }
      }
    }

    // Fast diagram/plot capture: whenever a page has a "FIGURE 1:" / "TABLE" / "CHART" caption,
    // render & crop the diagram region above it (captures both vector plots and bitmap figures)
    const captionLines = pageLines.filter(ln => CAPTION_LINE_RE.test(ln.text.trim()))
    for (const capLn of captionLines) {
      const hasBitmapNearby = results.some(r => Math.abs(r.y - capLn.y) < 160)
      if (hasBitmapNearby) continue

      const upperLines = pageLines.filter(
        ln => ln.y > capLn.y + 90 && ln.y < pageHeight * 0.92 && countWords(ln.text) >= 5
      )
      const topPdfY = upperLines.length > 0 ? Math.min(...upperLines.map(u => u.y)) - 12 : pageHeight * 0.92
      const bottomPdfY = capLn.y + 14
      const regionHeightPt = topPdfY - bottomPdfY
      if (regionHeightPt < 70) continue

      const scale = 1.5
      const renderVp = page.getViewport({ scale })
      const fullCanvas = document.createElement('canvas')
      fullCanvas.width = Math.round(renderVp.width)
      fullCanvas.height = Math.round(renderVp.height)
      const fCtx = fullCanvas.getContext('2d')
      if (!fCtx) continue

      await Promise.race([
        page.render({ canvasContext: fCtx, viewport: renderVp, canvas: fullCanvas } as any).promise,
        new Promise<void>(resolve => setTimeout(resolve, 3000)),
      ])

      const cropTopPx = Math.max(0, Math.round((pageHeight - topPdfY) * scale))
      const cropBottomPx = Math.min(fullCanvas.height, Math.round((pageHeight - bottomPdfY) * scale))
      const cropH = cropBottomPx - cropTopPx
      if (cropH < 70) continue

      const cropCanvas = document.createElement('canvas')
      cropCanvas.width = fullCanvas.width
      cropCanvas.height = cropH
      const cCtx = cropCanvas.getContext('2d')
      if (!cCtx) continue
      cCtx.drawImage(fullCanvas, 0, cropTopPx, fullCanvas.width, cropH, 0, 0, fullCanvas.width, cropH)

      const rawCrop = await new Promise<Blob | null>(res => cropCanvas.toBlob(b => res(b), 'image/png'))
      if (!rawCrop) continue
      const compressed = await compressImageToWebP(rawCrop, 800, 100 * 1024)
      const lblMatch = capLn.text.trim().match(/^(?:figure|fig\.?|table|chart|exhibit|diagram)\s*[\d.]+/i)

      results.push({
        pageNum,
        y: (topPdfY + bottomPdfY) / 2,
        pdfWidth: pageWidth,
        pdfHeight: regionHeightPt,
        pageWidth,
        pageHeight,
        blob: compressed.blob,
        width: compressed.width,
        height: compressed.height,
        previewUrl: compressed.previewUrl,
        caption: capLn.text.trim(),
        label: lblMatch ? lblMatch[0] : null,
        keep: true,
      })
    }
  } catch {
    // Non-fatal image extraction error on page
  }
  return results
}

function attachImagesToChapter(
  body: string,
  chLines: PdfLine[],
  pageImages: RawExtractedPageImage[],
  report: PdfImportReport
): InlineChapterImage[] {
  if (pageImages.length === 0) return []
  const paras = body.split(/\n\s*\n/).filter(Boolean)
  if (paras.length === 0) return []

  const inline: InlineChapterImage[] = []
  for (let i = 0; i < pageImages.length; i++) {
    const img = pageImages[i]
    let afterParagraph = -1
    let placedBy: 'reference' | 'position' = 'position'

    // 1. Anchor by explicit label reference (e.g. "Figure 2.1") or diagram phrase
    if (img.label) {
      const refIdx = paras.findIndex(p => p.toLowerCase().includes(img.label!.toLowerCase()))
      if (refIdx !== -1) {
        afterParagraph = refIdx + 1
        placedBy = 'reference'
      }
    }
    if (afterParagraph === -1) {
      const diagIdx = paras.findIndex(p =>
        /\b(?:see\s+(?:the\s+)?(?:diagram|figure|chart|table)|shown\s+(?:below|above)|following\s+(?:diagram|figure|chart))\b/i.test(
          p
        )
      )
      if (diagIdx !== -1) {
        afterParagraph = diagIdx + 1
        placedBy = 'reference'
      }
    }

    // 2. Otherwise anchor by nearest paragraph on the same page (never default to top of chapter)
    if (afterParagraph === -1) {
      const samePageLines = chLines.filter(l => l.pageNum === img.pageNum)
      let nearestLine = samePageLines[0]
      let minDist = Infinity
      for (const ln of samePageLines) {
        const d = Math.abs(ln.y - img.y)
        if (d < minDist) {
          minDist = d
          nearestLine = ln
        }
      }
      if (nearestLine) {
        const snippet = nearestLine.text.slice(0, 28).toLowerCase()
        const matchPara = paras.findIndex(p => p.toLowerCase().includes(snippet))
        afterParagraph = matchPara !== -1 ? matchPara + 1 : Math.max(1, Math.floor(paras.length / 2))
      } else {
        afterParagraph = Math.max(1, Math.floor(paras.length / 2))
      }
      placedBy = 'position'
    }

    if (img.keep) {
      if (placedBy === 'reference') report.autoPlacedByReference++
      else report.autoPlacedByPosition++
    } else {
      report.autoRemoved++
    }

    inline.push({
      id: `pdf-img-${img.pageNum}-${i}-${Math.random().toString(36).slice(2, 6)}`,
      blob: img.blob,
      previewUrl: img.previewUrl,
      width: img.width,
      height: img.height,
      caption: img.caption || `Figure (p.${img.pageNum})`,
      label: img.label,
      afterParagraph: Math.max(1, Math.min(afterParagraph, paras.length)),
      keep: img.keep,
      placedBy,
      autoRemovedReason: img.autoRemovedReason,
    })
  }
  return inline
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

      // Deduplicate overprinted/shadow duplicate spans at the same bbox with the same text
      const trimStr = str.trim()
      const isDuplicate = spans.some(
        prev =>
          prev.str.trim() === trimStr &&
          Math.abs(prev.x - x) < 12 &&
          Math.abs(prev.y - y) < 5
      )
      if (isDuplicate) continue

      spans.push({ str, x, y, width, fontSize, isBold })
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

      let lineText = ''
      let prevEnd = -1
      for (const g of filtered) {
        const clean = g.str
        if (!lineText) {
          lineText = clean
        } else if (prevEnd !== -1 && g.x - prevEnd > g.fontSize * 0.22 && !lineText.endsWith(' ')) {
          lineText += ' ' + clean
        } else {
          lineText += clean
        }
        prevEnd = g.x < -500 ? -1 : g.x + g.width
      }

      const avgSize =
        filtered.reduce((acc, g) => acc + g.fontSize * g.str.length, 0) /
        Math.max(1, filtered.reduce((acc, g) => acc + g.str.length, 0))

      const lineObj: PdfLine = {
        pageNum: p,
        pageHeight,
        y: baseY,
        x: filtered[0].x,
        fontSize: Math.round(avgSize * 10) / 10,
        isBold: filtered.every(g => g.isBold),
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
      for (let i = 0; i < bodyOutline.length; i++) {
        const startPage = bodyOutline[i].pageNum
        const endPage =
          i + 1 < bodyOutline.length
            ? bodyOutline[i + 1].pageNum - 1
            : options.stripBack
              ? backStartPage - 1
              : totalPages
        const chLines = cleanLines.filter(l => l.pageNum >= startPage && l.pageNum <= Math.max(startPage, endPage))
        const body = joinLinesToParagraphs(chLines, bodyFontSize, detectedHeadings)
        const wc = countWords(body)
        if (wc > 0) {
          const { firstLines, lastLines } = getPreviewLines(body)
          const chPageImgs: RawExtractedPageImage[] = []
          for (let pg = startPage; pg <= Math.max(startPage, endPage); pg++) {
            const imgs = rawImagesByPage.get(pg)
            if (imgs) chPageImgs.push(...imgs)
          }
          const inlineImages = attachImagesToChapter(body, chLines, chPageImgs, report)
          const flags = getChapterFlags(body, wc)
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
        }
      }
    }
  }

  // No usable bookmarks -> return structured text joined cleanly by geometry for AdminBookTab's fallback splitter
  const bodyText = joinLinesToParagraphs(cleanLines, bodyFontSize, detectedHeadings)
  const allImgs: RawExtractedPageImage[] = []
  rawImagesByPage.forEach(arr => allImgs.push(...arr))
  const fallbackInline = attachImagesToChapter(bodyText, cleanLines, allImgs, report)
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
        flags: [],
        inlineImages: fallbackInline,
      },
    ],
    frontMatterText: '',
    backMatterText: '',
    importReport: report,
  }
}
