import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'

export interface DetectedPdfImage {
  bbox: [number, number, number, number]
  width: number
  height: number
}

export interface LocalParsedTextBlock {
  type: 'heading' | 'paragraph'
  label: 'heading' | 'paragraph'
  level?: 2 | 3 | 4
  text: string
  bbox: [number, number, number, number]
  confidence: number
}

export interface LocalParsedFigureBlock {
  type: 'figure'
  label: 'figure'
  imageUrl: string
  width: number
  height: number
  alt: string
  bbox: [number, number, number, number]
  confidence: number
}

export type LocalParsedBlock = LocalParsedTextBlock | LocalParsedFigureBlock

export interface LocalParsedPageResult {
  ocr: Record<string, unknown>
  detectedImages: DetectedPdfImage[]
  charCount: number
}

interface PositionedTextSpan {
  str: string
  fontName: string
  x1: number
  y1: number
  x2: number
  y2: number
  width: number
  baseline: number
  fontSize: number
}

interface GroupedLine {
  x1: number
  y1: number
  x2: number
  y2: number
  baseline: number
  fontSize: number
  text: string
}

type LineRole = 'heading' | 'body' | 'footnote'
type Matrix2D = [number, number, number, number, number, number]

function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min
  return Math.max(min, Math.min(max, val))
}

function round01(val: number): number {
  return Math.round(clamp(val, 0, 1) * 10000) / 10000
}

function multiplyMatrix(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]
}

function applyMatrix(m: Matrix2D, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}

function joinLineSpansWithSmartSpacing(spans: PositionedTextSpan[]): string {
  if (spans.length === 0) return ''
  let out = spans[0].str

  for (let i = 1; i < spans.length; i++) {
    const prev = spans[i - 1]
    const next = spans[i]
    const gap = next.x1 - prev.x2
    const avgCharW =
      prev.width > 0
        ? prev.width / Math.max(prev.str.length, 1)
        : prev.fontSize * 0.45

    const alreadyHasSpace = /\s$/.test(out) || /^\s/.test(next.str)
    const needsSpaceByGap = gap > Math.max(prev.fontSize * 0.11, avgCharW * 0.22)
    const needsSpaceByFontSwitch =
      prev.fontName !== next.fontName &&
      gap > prev.fontSize * 0.04 &&
      /[a-zA-Z0-9]$/.test(prev.str) &&
      /^[a-zA-Z0-9]/.test(next.str)
    const needsSpaceAfterPunct =
      /[,.;:!?]$/.test(prev.str) && /^[a-zA-Z0-9]/.test(next.str)

    if (
      !alreadyHasSpace &&
      (needsSpaceByGap || needsSpaceByFontSwitch || needsSpaceAfterPunct)
    ) {
      out += ' '
    }
    out += next.str
  }

  return out.replace(/\s+/g, ' ').trim()
}

function extractWeightedMedianFontSize(lines: GroupedLine[]): number {
  if (lines.length === 0) return 12
  const counts = new Map<number, number>()
  for (const line of lines) {
    const bucket = Math.round(line.fontSize * 2) / 2
    const weight = Math.max(1, line.text.length)
    counts.set(bucket, (counts.get(bucket) ?? 0) + weight)
  }

  let bestSize = 12
  let bestWeight = -1
  for (const [size, weight] of counts.entries()) {
    if (weight > bestWeight) {
      bestWeight = weight
      bestSize = size
    }
  }
  return bestSize
}

async function extractGroupedLinesFromPage(
  page: PDFPageProxy,
): Promise<{ lines: GroupedLine[]; width: number; height: number }> {
  const viewport = page.getViewport({ scale: 1 })
  const pageW = Math.max(1, viewport.width)
  const pageH = Math.max(1, viewport.height)

  const textContent = await page.getTextContent()
  const spans: PositionedTextSpan[] = []

  for (const rawItem of textContent.items) {
    if (!('str' in rawItem) || typeof rawItem.str !== 'string') continue
    if (rawItem.str.trim().length === 0) continue

    const rawTx = Array.isArray(rawItem.transform)
      ? rawItem.transform.map((n) => Number(n) || 0)
      : [1, 0, 0, 1, 0, 0]

    const tx = pdfjsLib.Util.transform(viewport.transform, rawTx)
    const fontSize =
      Math.hypot(rawTx[0] ?? 0, rawTx[1] ?? 0) ||
      Math.abs(rawTx[3] ?? 0) ||
      Math.hypot(tx[0] ?? 0, tx[1] ?? 0) ||
      12

    const itemWidth = Math.max(0, Math.abs((rawItem.width || 0) * viewport.scale))
    const itemHeight = Math.max(
      fontSize,
      Math.abs((rawItem.height || 0) * viewport.scale) || fontSize,
    )

    const baseline = clamp(tx[5] ?? 0, 0, pageH)
    const x1 = clamp(tx[4] ?? 0, 0, pageW)
    const x2 = clamp(x1 + itemWidth, x1, pageW)
    const y1 = clamp(baseline - itemHeight * 0.85, 0, pageH)
    const y2 = clamp(baseline + itemHeight * 0.2, y1, pageH)

    spans.push({
      str: rawItem.str,
      fontName: typeof rawItem.fontName === 'string' ? rawItem.fontName : '',
      x1,
      y1,
      x2,
      y2,
      width: itemWidth,
      baseline,
      fontSize,
    })
  }

  if (spans.length === 0) {
    return { lines: [], width: pageW, height: pageH }
  }

  spans.sort((a, b) => a.baseline - b.baseline || a.x1 - b.x1)

  const lineClusters: PositionedTextSpan[][] = []
  let currentCluster: PositionedTextSpan[] = [spans[0]]
  let clusterBaselineSum = spans[0].baseline
  let clusterMaxFont = spans[0].fontSize

  for (let i = 1; i < spans.length; i++) {
    const item = spans[i]
    const anchorBaseline = clusterBaselineSum / currentCluster.length
    const tolerance = 0.45 * Math.max(item.fontSize, clusterMaxFont)

    if (Math.abs(item.baseline - anchorBaseline) <= tolerance) {
      currentCluster.push(item)
      clusterBaselineSum += item.baseline
      if (item.fontSize > clusterMaxFont) clusterMaxFont = item.fontSize
    } else {
      lineClusters.push(currentCluster)
      currentCluster = [item]
      clusterBaselineSum = item.baseline
      clusterMaxFont = item.fontSize
    }
  }
  lineClusters.push(currentCluster)

  const lines: GroupedLine[] = []
  for (const cluster of lineClusters) {
    cluster.sort((a, b) => a.x1 - b.x1)
    const text = joinLineSpansWithSmartSpacing(cluster)
    if (!text) continue

    let minX1 = Number.POSITIVE_INFINITY
    let minY1 = Number.POSITIVE_INFINITY
    let maxX2 = 0
    let maxY2 = 0
    let weightedFontSum = 0
    let weightTotal = 0
    let baselineSum = 0

    for (const s of cluster) {
      if (s.x1 < minX1) minX1 = s.x1
      if (s.y1 < minY1) minY1 = s.y1
      if (s.x2 > maxX2) maxX2 = s.x2
      if (s.y2 > maxY2) maxY2 = s.y2
      const w = Math.max(1, s.str.trim().length)
      weightedFontSum += s.fontSize * w
      weightTotal += w
      baselineSum += s.baseline
    }

    lines.push({
      x1: minX1,
      y1: minY1,
      x2: maxX2,
      y2: maxY2,
      baseline: baselineSum / cluster.length,
      fontSize: weightTotal > 0 ? weightedFontSum / weightTotal : 12,
      text,
    })
  }

  return { lines, width: pageW, height: pageH }
}

function mergeNearbyImageBoxes(
  boxes: DetectedPdfImage[],
  pageW: number,
  pageH: number,
): DetectedPdfImage[] {
  if (boxes.length <= 1) return boxes
  const margin = 0.02
  const current = boxes.map((b) => ({ ...b, bbox: [...b.bbox] as [number, number, number, number] }))

  let changed = true
  while (changed) {
    changed = false
    for (let i = 0; i < current.length; i++) {
      for (let j = i + 1; j < current.length; j++) {
        const a = current[i].bbox
        const b = current[j].bbox
        const overlapsOrTouches =
          a[0] - margin <= b[2] &&
          a[2] + margin >= b[0] &&
          a[1] - margin <= b[3] &&
          a[3] + margin >= b[1]

        if (overlapsOrTouches) {
          const mergedBbox: [number, number, number, number] = [
            round01(Math.min(a[0], b[0])),
            round01(Math.min(a[1], b[1])),
            round01(Math.max(a[2], b[2])),
            round01(Math.max(a[3], b[3])),
          ]
          current[i] = {
            bbox: mergedBbox,
            width: Math.round((mergedBbox[2] - mergedBbox[0]) * pageW),
            height: Math.round((mergedBbox[3] - mergedBbox[1]) * pageH),
          }
          current.splice(j, 1)
          changed = true
          break
        }
      }
      if (changed) break
    }
  }

  return current.sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0])
}

async function detectPageImages(
  page: PDFPageProxy,
): Promise<DetectedPdfImage[]> {
  const viewport = page.getViewport({ scale: 1 })
  const pageW = Math.max(1, viewport.width)
  const pageH = Math.max(1, viewport.height)
  const pageArea = pageW * pageH

  const opList = await page.getOperatorList()
  const OPS = pdfjsLib.OPS
  const opsRecord = OPS as Record<string, number>
  const paintJpegOp = opsRecord.paintJpegXObject
  const stack: Matrix2D[] = []
  let ctm: Matrix2D = [1, 0, 0, 1, 0, 0]
  const rawBoxes: DetectedPdfImage[] = []

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i]
    const args = opList.argsArray[i]

    if (fn === OPS.save) {
      stack.push([...ctm])
    } else if (fn === OPS.restore) {
      ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0]
    } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
      const m: Matrix2D = [
        Number(args[0]) || 0,
        Number(args[1]) || 0,
        Number(args[2]) || 0,
        Number(args[3]) || 0,
        Number(args[4]) || 0,
        Number(args[5]) || 0,
      ]
      ctm = multiplyMatrix(ctm, m)
    } else if (
      fn === OPS.paintImageXObject ||
      fn === OPS.paintInlineImageXObject ||
      (paintJpegOp !== undefined && fn === paintJpegOp)
    ) {
      const corners: Array<[number, number]> = [
        applyMatrix(ctm, 0, 0),
        applyMatrix(ctm, 1, 0),
        applyMatrix(ctm, 0, 1),
        applyMatrix(ctm, 1, 1),
      ]
      const vxList: number[] = []
      const vyList: number[] = []
      for (const [px, py] of corners) {
        const [vx, vy] = viewport.convertToViewportPoint(px, py)
        vxList.push(vx)
        vyList.push(vy)
      }

      const x1 = clamp(Math.min(...vxList), 0, pageW)
      const y1 = clamp(Math.min(...vyList), 0, pageH)
      const x2 = clamp(Math.max(...vxList), 0, pageW)
      const y2 = clamp(Math.max(...vyList), 0, pageH)
      const w = x2 - x1
      const h = y2 - y1

      if (w < 80 || h < 80) continue
      if (w / h > 10 || h / w > 10) continue
      if ((w * h) / pageArea > 0.9) continue

      rawBoxes.push({
        bbox: [
          round01(x1 / pageW),
          round01(y1 / pageH),
          round01(x2 / pageW),
          round01(y2 / pageH),
        ],
        width: Math.round(w),
        height: Math.round(h),
      })
    }
  }

  return mergeNearbyImageBoxes(rawBoxes, pageW, pageH)
}

/**
 * Samples up to 5 evenly spaced pages in `startPage..endPage` to estimate
 * the dominant body font size for accurate heading & footnote classification.
 */
export async function estimateBodyFontSize(
  pdfDoc: PDFDocumentProxy,
  startPage: number,
  endPage: number,
): Promise<number> {
  const from = Math.max(1, Math.min(Math.trunc(startPage), pdfDoc.numPages))
  const to = Math.max(from, Math.min(Math.trunc(endPage), pdfDoc.numPages))
  const total = to - from + 1
  const sampleCount = Math.min(5, total)

  const samplePages: number[] = []
  for (let i = 0; i < sampleCount; i++) {
    const p =
      sampleCount === 1
        ? from
        : Math.round(from + (i * (to - from)) / (sampleCount - 1))
    if (!samplePages.includes(p)) samplePages.push(p)
  }

  const histogram = new Map<number, number>()
  for (const pNum of samplePages) {
    try {
      const page = await pdfDoc.getPage(pNum)
      const { lines } = await extractGroupedLinesFromPage(page)
      for (const line of lines) {
        const bucket = Math.round(line.fontSize * 2) / 2
        const weight = Math.max(1, line.text.length)
        histogram.set(bucket, (histogram.get(bucket) ?? 0) + weight)
      }
    } catch {
      // Ignore transient sample read error
    }
  }

  let bestSize = 12
  let bestWeight = -1
  for (const [size, weight] of histogram.entries()) {
    if (weight > bestWeight) {
      bestWeight = weight
      bestSize = size
    }
  }
  return bestSize
}

function classifyLineRole(
  line: GroupedLine,
  bodyFontSize: number,
  pageHeight: number,
): LineRole {
  if (line.fontSize >= bodyFontSize * 1.18) {
    return 'heading'
  }
  if (line.fontSize <= bodyFontSize * 0.88 && line.y1 >= pageHeight * 0.8) {
    return 'footnote'
  }
  return 'body'
}

/**
 * Geometry-aware local `pdf.js` page extractor that extracts accurately spaced
 * text blocks AND embedded picture/diagram bounding boxes in exact vertical
 * reading order, emitting the `ocr` schema consumed by `bookPostProcessor.ts`.
 */
export async function parsePdfPageLocally(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  bodyFontSizeHint?: number,
): Promise<LocalParsedPageResult> {
  const safePage = Math.max(1, Math.min(Math.trunc(pageNumber), pdfDoc.numPages))
  const page = await pdfDoc.getPage(safePage)
  const [{ lines, width, height }, detectedImages] = await Promise.all([
    extractGroupedLinesFromPage(page),
    detectPageImages(page).catch(() => [] as DetectedPdfImage[]),
  ])

  const textBlocks: LocalParsedTextBlock[] = []

  if (lines.length > 0) {
    const medianFontSize = extractWeightedMedianFontSize(lines)
    const bodyFontSize = bodyFontSizeHint ?? medianFontSize

    const bodyLines = lines.filter(
      (l) => Math.abs(l.fontSize - bodyFontSize) <= bodyFontSize * 0.18,
    )
    const marginSourceLines = bodyLines.length > 0 ? bodyLines : lines
    const leftMargin = Math.min(...marginSourceLines.map((l) => l.x1))
    const rightEdge = Math.max(...marginSourceLines.map((l) => l.x2))
    const bodyWidth = Math.max(100, rightEdge - leftMargin)

    let activeGroup: GroupedLine[] = [lines[0]]
    let activeRole: LineRole = classifyLineRole(lines[0], bodyFontSize, height)

    const flushGroup = (group: GroupedLine[], role: LineRole) => {
      if (group.length === 0) return
      const text = group.map((l) => l.text).join(' ').replace(/\s+/g, ' ').trim()
      if (!text) return

      let x1 = Number.POSITIVE_INFINITY
      let y1 = Number.POSITIVE_INFINITY
      let x2 = 0
      let y2 = 0
      let weightedFontSum = 0
      let weightTotal = 0

      for (const l of group) {
        if (l.x1 < x1) x1 = l.x1
        if (l.y1 < y1) y1 = l.y1
        if (l.x2 > x2) x2 = l.x2
        if (l.y2 > y2) y2 = l.y2
        const w = Math.max(1, l.text.length)
        weightedFontSum += l.fontSize * w
        weightTotal += w
      }

      const avgFont = weightTotal > 0 ? weightedFontSum / weightTotal : bodyFontSize
      const bbox: [number, number, number, number] = [
        round01(x1 / width),
        round01(y1 / height),
        round01(x2 / width),
        round01(y2 / height),
      ]

      if (role === 'heading') {
        const level: 2 | 3 =
          avgFont >= bodyFontSize * 1.35 ||
          /^(?:chapter|part|unit|section)\s+[\divxlc]+\b/i.test(text)
            ? 2
            : 3
        textBlocks.push({
          type: 'heading',
          label: 'heading',
          level,
          text,
          bbox,
          confidence: 0.95,
        })
        return
      }

      textBlocks.push({
        type: 'paragraph',
        label: 'paragraph',
        text,
        bbox,
        confidence: 0.95,
      })
    }

    for (let i = 1; i < lines.length; i++) {
      const prev = lines[i - 1]
      const curr = lines[i]
      const currRole = classifyLineRole(curr, bodyFontSize, height)

      const fontChangedSignificantly =
        currRole !== activeRole ||
        Math.abs(curr.fontSize - prev.fontSize) >= bodyFontSize * 0.18

      const prevLineHeight = Math.max(prev.fontSize, prev.y2 - prev.y1)
      const verticalGap = Math.max(0, curr.y1 - prev.y2)
      const largeVerticalGap = verticalGap > prevLineHeight * 1.42

      const currIndent = curr.x1 - leftMargin
      const prevIndent = prev.x1 - leftMargin
      const hasFirstLineIndent =
        currIndent > bodyFontSize * 0.85 &&
        Math.abs(curr.x1 - prev.x1) > bodyFontSize * 0.3 &&
        prevIndent <= bodyFontSize * 0.85

      const prevLineSpanWidth = prev.x2 - leftMargin
      const prevEndedShortWithTerminal =
        prevLineSpanWidth < bodyWidth * 0.78 &&
        /[.!?…"”'’)]$/.test(prev.text.trim())

      if (
        fontChangedSignificantly ||
        largeVerticalGap ||
        hasFirstLineIndent ||
        prevEndedShortWithTerminal
      ) {
        flushGroup(activeGroup, activeRole)
        activeGroup = [curr]
        activeRole = currRole
      } else {
        activeGroup.push(curr)
      }
    }
    flushGroup(activeGroup, activeRole)
  }

  const figureBlocks: LocalParsedFigureBlock[] = detectedImages.map((img, idx) => ({
    type: 'figure',
    label: 'figure',
    imageUrl: '',
    width: Math.max(1, img.width),
    height: Math.max(1, img.height),
    alt: `Figure ${idx + 1} on page ${safePage}`,
    bbox: img.bbox,
    confidence: 0.95,
  }))

  const blocks: LocalParsedBlock[] = [...textBlocks, ...figureBlocks].sort(
    (a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0],
  )

  const markdown = blocks
    .map((b) => {
      if (b.type === 'figure') return `![${b.alt}](figure-${safePage})`
      return b.type === 'heading'
        ? `${b.level === 3 ? '###' : '##'} ${b.text}`
        : b.text
    })
    .join('\n\n')

  const charCount = textBlocks.reduce((sum, b) => sum + b.text.length, 0)

  return {
    ocr: {
      index: safePage - 1,
      source: 'local-pdfjs',
      dimensions: { width, height },
      blocks,
      images: detectedImages.map((img, idx) => ({
        id: `fig-p${safePage}-${idx + 1}`,
        top_left_x: Math.round(img.bbox[0] * width),
        top_left_y: Math.round(img.bbox[1] * height),
        bottom_right_x: Math.round(img.bbox[2] * width),
        bottom_right_y: Math.round(img.bbox[3] * height),
      })),
      markdown,
    },
    detectedImages,
    charCount,
  }
}
