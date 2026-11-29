import * as pdfjsLib from 'pdfjs-dist'

export interface PdfChapterOutput {
  index: number
  title: string
  body: string
  wordCount: number
  firstLines: string[]
  lastLines: string[]
  flags: string[]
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
}

interface RawSpan {
  str: string
  x: number
  y: number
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
  /^(?:cover|title\s*page|copyright|dedication|epigraph|contents|table\s+of\s+contents|front\s*matter|halftitle|half\s*title)$/i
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

    // Detect subheading by font size or short bold line
    const wc = countWords(t)
    const isHeadingBySize = line.fontSize >= bodyFontSize * 1.22 && wc <= 12 && !/[.!?]$/.test(t)
    const isHeadingByCaps =
      /^[A-Z][A-Z0-9\s'’\-:]{3,60}$/.test(t) && wc >= 2 && wc <= 10 && !/^(?:CHAPTER|PART)\b/i.test(t)
    const isHeadingByBold = line.isBold && wc <= 9 && !/[.,;!?]$/.test(t) && t.length <= 70

    if (isHeadingBySize || isHeadingByCaps || isHeadingByBold) {
      flushPara()
      const cleanHeading = t.replace(/\s{2,}/g, ' ').trim()
      if (!detectedHeadings.includes(cleanHeading)) detectedHeadings.push(cleanHeading)
      blocks.push(`## ${cleanHeading}`)
      continue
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

export async function extractPdfBookWithGeometry(
  arrayBuffer: ArrayBuffer,
  options: {
    stripFront: boolean
    stripBack: boolean
    onProgress?: (msg: string) => void
  }
): Promise<PdfExtractSummary> {
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise
  const totalPages = pdf.numPages
  const outlineEntries = await resolveOutlineEntries(pdf)

  const allLines: PdfLine[] = []
  const sizeCounts = new Map<number, number>()
  let totalSelectableChars = 0

  for (let p = 1; p <= totalPages; p++) {
    options.onProgress?.(`PDF বিশ্লেষণ চলছে... (${p} / ${totalPages} পৃষ্ঠা)`)
    const page = await pdf.getPage(p)
    const viewport = page.getViewport({ scale: 1 })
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
      const fontMeta = styles[item.fontName]?.fontFamily || item.fontName || ''
      const isBold = /bold|black|heavy|semibold/i.test(String(fontMeta))

      spans.push({ str, x, y, fontSize, isBold })
      const roundedSize = Math.round(fontSize)
      sizeCounts.set(roundedSize, (sizeCounts.get(roundedSize) || 0) + str.trim().length)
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
        } else if (prevEnd !== -1 && g.x - prevEnd > g.fontSize * 0.2 && !lineText.endsWith(' ')) {
          lineText += ' ' + clean
        } else {
          lineText += clean
        }
        prevEnd = g.x < -500 ? -1 : g.x + clean.length * (g.fontSize * 0.48)
      }

      const avgSize =
        filtered.reduce((acc, g) => acc + g.fontSize * g.str.length, 0) /
        Math.max(1, filtered.reduce((acc, g) => acc + g.str.length, 0))

      allLines.push({
        pageNum: p,
        pageHeight,
        y: baseY,
        x: filtered[0].x,
        fontSize: Math.round(avgSize * 10) / 10,
        isBold: filtered.every(g => g.isBold),
        text: lineText.replace(/\s{2,}/g, ' ').trim(),
      })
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
          chapters.push({
            index: chapters.length + 1,
            title: bodyOutline[i].title,
            body,
            wordCount: wc,
            firstLines,
            lastLines,
            flags: getChapterFlags(body, wc),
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
        }
      }
    }
  }

  // No usable bookmarks -> return structured text joined cleanly by geometry for AdminBookTab's fallback splitter
  const bodyText = joinLinesToParagraphs(cleanLines, bodyFontSize, detectedHeadings)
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
      },
    ],
    frontMatterText: '',
    backMatterText: '',
  }
}
