import type {
  BlockSourceMeta,
  BookPageRecord,
  ContentBlockBody,
  DraftContentBlock,
  HiddenReason,
  TextMark,
} from '../types/bookBlocks'

export interface ChapterHint {
  title: string
  startPage: number
}

export interface BuiltDraftChapter {
  idx: number
  title: string
  startPage: number
  endPage: number
  blocks: DraftContentBlock[]
}

interface RawMistralImage {
  id?: string
  top_left_x?: number
  top_left_y?: number
  bottom_right_x?: number
  bottom_right_y?: number
}

interface RawMistralDimensions {
  width?: number
  height?: number
}

interface RawStructuredBlock {
  type?: string
  level?: number
  text?: string
  markdown?: string
  content?: string
  attribution?: string
  ordered?: boolean
  items?: string[]
  title?: string
  paragraphs?: string[]
  aside_text?: string
  imageUrl?: string
  width?: number
  height?: number
  caption?: string
  alt?: string
  ref?: string
  header?: string[]
  rows?: string[][]
  bbox?: unknown
  confidence?: number
  marks?: TextMark[]
}

interface InternalPageStream {
  page: number
  blocks: DraftContentBlock[]
}

const STANDALONE_PAGE_NUMBER_RE = /^(?:\d{1,4}|[ivxlcdm]{1,6})$/i

const JUNK_QUARANTINE_RE =
  /\bISBN\b|©|all rights reserved|printed in\b|library of congress|read and download|scan the code|https?:\/\/|\b[a-z0-9-]+\.(org|com|net)\/\S*/i

const BACK_MATTER_HEADING_RE =
  /^(acknowledgments?|about this edition|notes|endnotes|bibliography|references|index|about the author)\b/i

const CHAPTER_HEADING_RE =
  /^(chapter|part|unit|section)\s+[\divxlc]+\b/i

const FOOTNOTE_PATTERN_RE = /^(?:\d{1,2}[.)]?|[¹²³⁴⁵⁶⁷⁸⁹⁰]+)\s+[A-Z]/

const CAPTION_REF_RE =
  /\b((?:Figure|Fig\.?|Diagram|Chart|Graph|Table|Plate|Map)\s+\d+(?:\.\d+)*)\b/i

const SPACED_ALL_CAPS_RE = /\b([A-Z](?: [A-Z]){3,})\b/g

const HYPHEN_PREFIX_WHITELIST = new Set([
  'self',
  'well',
  'non',
  'ex',
  'high',
  'low',
  'long',
  'co',
  're',
  'pre',
  'anti',
  'multi',
  'semi',
  'sub',
])

const DROP_CAP_RE = /^(?!A\s|I\s)([A-Z])\s+([a-z]{2,})/

function fnv1aShortHash(input: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(36).slice(0, 6).padStart(6, '0')
}

function makeBlockId(page: number, idx: number, seed: string): string {
  return `p${page}_b${idx}_${fnv1aShortHash(`${page}:${idx}:${seed}`)}`
}

function clamp01(val: number): number {
  if (!Number.isFinite(val)) return 0
  return Math.round(Math.max(0, Math.min(1, val)) * 10000) / 10000
}

function normalizeBboxTuple(
  raw: unknown,
  dims?: RawMistralDimensions,
): [number, number, number, number] {
  if (!Array.isArray(raw) || raw.length < 4) {
    return [0, 0, 1, 1]
  }
  const n0 = Number(raw[0])
  const n1 = Number(raw[1])
  const n2 = Number(raw[2])
  const n3 = Number(raw[3])
  if (![n0, n1, n2, n3].every((n) => Number.isFinite(n))) {
    return [0, 0, 1, 1]
  }
  const w = dims?.width && dims.width > 0 ? dims.width : 1
  const h = dims?.height && dims.height > 0 ? dims.height : 1
  const needsScale = n0 > 1 || n1 > 1 || n2 > 1 || n3 > 1
  if (needsScale && w > 1 && h > 1) {
    return [clamp01(n0 / w), clamp01(n1 / h), clamp01(n2 / w), clamp01(n3 / h)]
  }
  return [clamp01(n0), clamp01(n1), clamp01(n2), clamp01(n3)]
}

function normalizeMistralImageBbox(
  img: RawMistralImage,
  dims?: RawMistralDimensions,
): { bbox: [number, number, number, number]; width: number; height: number } {
  const x1 = typeof img.top_left_x === 'number' ? img.top_left_x : 0
  const y1 = typeof img.top_left_y === 'number' ? img.top_left_y : 0
  const x2 = typeof img.bottom_right_x === 'number' ? img.bottom_right_x : dims?.width ?? 1
  const y2 = typeof img.bottom_right_y === 'number' ? img.bottom_right_y : dims?.height ?? 1

  const dimW = dims?.width && dims.width > 0 ? dims.width : 0
  const dimH = dims?.height && dims.height > 0 ? dims.height : 0

  const isPixelSpace = x1 > 1 || y1 > 1 || x2 > 1 || y2 > 1
  const bbox: [number, number, number, number] =
    dimW > 0 && dimH > 0
      ? [clamp01(x1 / dimW), clamp01(y1 / dimH), clamp01(x2 / dimW), clamp01(y2 / dimH)]
      : [clamp01(x1), clamp01(y1), clamp01(x2), clamp01(y2)]

  const pixelW = isPixelSpace
    ? Math.max(1, Math.round(x2 - x1))
    : Math.max(1, Math.round((bbox[2] - bbox[0]) * (dimW || 1000)))
  const pixelH = isPixelSpace
    ? Math.max(1, Math.round(y2 - y1))
    : Math.max(1, Math.round((bbox[3] - bbox[1]) * (dimH || 1000)))

  return { bbox, width: pixelW, height: pixelH }
}

function asMistralImages(raw: unknown): RawMistralImage[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((item): item is RawMistralImage => Boolean(item && typeof item === 'object'))
}

function asMistralDimensions(raw: unknown): RawMistralDimensions | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const obj = raw as Record<string, unknown>
  return {
    width: typeof obj.width === 'number' ? obj.width : undefined,
    height: typeof obj.height === 'number' ? obj.height : undefined,
  }
}

function collapseSpacedCapsString(text: string): string {
  return text
    .replace(SPACED_ALL_CAPS_RE, (match) => match.replace(/\s+/g, ''))
    .replace(/\s{2,}/g, ' ')
}

function extractInlineMarks(raw: string): { text: string; marks?: TextMark[] } {
  if (!raw || (!raw.includes('**') && !raw.includes('*') && !raw.includes('=='))) {
    return { text: raw }
  }

  const tokenRe = /(\*\*[^*]+\*\*|==[^=]+==|\*[^*\n]+\*)/g
  let plain = ''
  const marks: TextMark[] = []
  let lastIdx = 0
  let match: RegExpExecArray | null

  while ((match = tokenRe.exec(raw)) !== null) {
    if (match.index > lastIdx) {
      plain += raw.slice(lastIdx, match.index)
    }

    const tok = match[0]
    const start = plain.length
    if (tok.startsWith('**') && tok.endsWith('**')) {
      const inner = tok.slice(2, -2)
      plain += inner
      if (inner.length > 0) marks.push({ start, end: start + inner.length, style: 'bold' })
    } else if (tok.startsWith('==') && tok.endsWith('==')) {
      const inner = tok.slice(2, -2)
      plain += inner
      if (inner.length > 0) marks.push({ start, end: start + inner.length, style: 'highlight' })
    } else if (tok.startsWith('*') && tok.endsWith('*')) {
      const inner = tok.slice(1, -1)
      plain += inner
      if (inner.length > 0) marks.push({ start, end: start + inner.length, style: 'italic' })
    } else {
      plain += tok
    }

    lastIdx = tokenRe.lastIndex
  }

  if (lastIdx < raw.length) {
    plain += raw.slice(lastIdx)
  }

  return marks.length > 0 ? { text: plain, marks } : { text: plain }
}

function stripInlineDelimiters(raw: string): string {
  return extractInlineMarks(raw).text
}

function parseMarkdownTableRows(lines: string[]): {
  header?: string[]
  rows: string[][]
} {
  const splitCells = (line: string): string[] => {
    const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '')
    return trimmed.split('|').map((cell) => stripInlineDelimiters(cell.trim()))
  }

  if (lines.length === 0) return { rows: [] }
  const isSep = (line: string) =>
    /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/.test(line.trim())

  if (lines.length >= 2 && isSep(lines[1])) {
    const header = splitCells(lines[0])
    const rows = lines.slice(2).filter((l) => !isSep(l)).map(splitCells)
    return { header, rows }
  }

  return { rows: lines.filter((l) => !isSep(l)).map(splitCells) }
}

function extractFigureRef(text: string | undefined): string | undefined {
  if (!text) return undefined
  const m = text.match(CAPTION_REF_RE)
  return m ? m[1].replace(/\s+/g, ' ').trim() : undefined
}

function findMatchingImage(
  refUrl: string,
  images: RawMistralImage[],
  usedIndices: Set<number>,
): RawMistralImage | undefined {
  const normalizedTarget = refUrl.split('/').pop()?.trim().toLowerCase() || ''
  for (let i = 0; i < images.length; i++) {
    if (usedIndices.has(i)) continue
    const imgId = (images[i].id || '').split('/').pop()?.trim().toLowerCase() || ''
    if (imgId && (imgId === normalizedTarget || imgId === refUrl.trim().toLowerCase())) {
      usedIndices.add(i)
      return images[i]
    }
  }
  return undefined
}

function normalizeStructuredBlocks(
  page: number,
  rawBlocks: unknown[],
  dims?: RawMistralDimensions,
): DraftContentBlock[] {
  const blocks: DraftContentBlock[] = []

  rawBlocks.forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return
    const b = entry as RawStructuredBlock
    const kind = (b.type || 'paragraph').toLowerCase()
    const rawText = (b.text ?? b.markdown ?? b.content ?? '').trim()
    const src: BlockSourceMeta = {
      page,
      bbox: normalizeBboxTuple(b.bbox, dims),
      ...(typeof b.confidence === 'number' ? { confidence: b.confidence } : {}),
    }

    if (kind === 'divider' || kind === 'hr') {
      blocks.push({ id: makeBlockId(page, idx, 'divider'), type: 'divider', src })
      return
    }

    if (kind === 'heading' || kind === 'title' || kind === 'header') {
      const text = stripInlineDelimiters(rawText.replace(/^#{1,6}\s+/, ''))
      if (!text) return
      const level: 2 | 3 | 4 = b.level === 3 ? 3 : b.level === 4 ? 4 : 2
      blocks.push({ id: makeBlockId(page, idx, text), type: 'heading', level, text, src })
      return
    }

    if (kind === 'quote' || kind === 'blockquote') {
      const text = stripInlineDelimiters(rawText)
      if (!text) return
      blocks.push({
        id: makeBlockId(page, idx, text),
        type: 'quote',
        text,
        ...(b.attribution ? { attribution: b.attribution.trim() } : {}),
        src,
      })
      return
    }

    if (kind === 'list') {
      const items = (Array.isArray(b.items) ? b.items : rawText.split('\n'))
        .map((s) => stripInlineDelimiters(s.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()))
        .filter(Boolean)
      if (items.length === 0) return
      blocks.push({
        id: makeBlockId(page, idx, items[0]),
        type: 'list',
        ordered: Boolean(b.ordered),
        items,
        src,
      })
      return
    }

    if (kind === 'box' || kind === 'aside' || kind === 'aside_text' || kind === 'callout') {
      const paras = Array.isArray(b.paragraphs)
        ? b.paragraphs.map((p) => stripInlineDelimiters(p.trim())).filter(Boolean)
        : (b.aside_text || rawText)
            .split(/\n\s*\n/)
            .map((p) => stripInlineDelimiters(p.trim()))
            .filter(Boolean)
      if (paras.length === 0) return
      blocks.push({
        id: makeBlockId(page, idx, paras[0]),
        type: 'box',
        ...(b.title ? { title: stripInlineDelimiters(b.title.trim()) } : {}),
        paragraphs: paras,
        src,
      })
      return
    }

    if (kind === 'figure' || kind === 'image') {
      const caption = b.caption ? stripInlineDelimiters(b.caption.trim()) : undefined
      const alt = (b.alt ? stripInlineDelimiters(b.alt.trim()) : caption) || 'Diagram figure'
      const ref = b.ref || extractFigureRef(caption || alt)
      blocks.push({
        id: makeBlockId(page, idx, alt),
        type: 'figure',
        imageUrl: typeof b.imageUrl === 'string' ? b.imageUrl : '',
        width: typeof b.width === 'number' && b.width > 0 ? b.width : 800,
        height: typeof b.height === 'number' && b.height > 0 ? b.height : 500,
        alt,
        ...(caption ? { caption } : {}),
        ...(ref ? { ref } : {}),
        src,
      })
      return
    }

    if (kind === 'table') {
      const parsed =
        Array.isArray(b.rows) && b.rows.length > 0
          ? {
              header: Array.isArray(b.header)
                ? b.header.map((c) => stripInlineDelimiters(c.trim()))
                : undefined,
              rows: b.rows.map((r) => r.map((c) => stripInlineDelimiters(c.trim()))),
            }
          : parseMarkdownTableRows(rawText.split('\n'))

      if (parsed.rows.length === 0 && !parsed.header?.length) return
      blocks.push({
        id: makeBlockId(page, idx, 'table'),
        type: 'table',
        ...(parsed.header ? { header: parsed.header } : {}),
        rows: parsed.rows,
        ...(b.caption ? { caption: stripInlineDelimiters(b.caption.trim()) } : {}),
        src,
      })
      return
    }

    if (!rawText) return
    if (b.marks && Array.isArray(b.marks)) {
      blocks.push({
        id: makeBlockId(page, idx, rawText),
        type: 'paragraph',
        text: rawText,
        ...(b.marks.length > 0 ? { marks: b.marks } : {}),
        src,
      })
    } else {
      const extracted = extractInlineMarks(rawText)
      blocks.push({
        id: makeBlockId(page, idx, extracted.text),
        type: 'paragraph',
        text: extracted.text,
        ...(extracted.marks ? { marks: extracted.marks } : {}),
        src,
      })
    }
  })

  return blocks
}

function normalizeMarkdownPage(
  page: number,
  markdown: string,
  images: RawMistralImage[],
  dims?: RawMistralDimensions,
): DraftContentBlock[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const usedImageIndices = new Set<number>()
  const draftRawBlocks: Array<ContentBlockBody & { _customSrc?: BlockSourceMeta }> = []

  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    if (/^(?:---|\*\*\*|___)\s*$/.test(trimmed)) {
      draftRawBlocks.push({ type: 'divider' })
      i++
      continue
    }

    const boxOpenMatch =
      trimmed.match(/^\[BOX(?:\s+title="([^"]*)")?\]$/i) ||
      trimmed.match(/^:::(?:box|aside)(?:\s+title="([^"]*)")?$/i)
    if (boxOpenMatch) {
      const boxTitle = boxOpenMatch[1]?.trim()
      const closeRe = /^\[\/BOX\]$|^:::$/i
      const innerLines: string[] = []
      i++
      while (i < lines.length && !closeRe.test(lines[i].trim())) {
        innerLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      const paras = innerLines
        .join('\n')
        .split(/\n\s*\n/)
        .map((p) => stripInlineDelimiters(p.replace(/\s+/g, ' ').trim()))
        .filter(Boolean)
      if (paras.length > 0) {
        draftRawBlocks.push({
          type: 'box',
          ...(boxTitle ? { title: stripInlineDelimiters(boxTitle) } : {}),
          paragraphs: paras,
        })
      }
      continue
    }

    const singleAsideMatch = trimmed.match(/^<aside>([\s\S]+?)<\/aside>$/i)
    if (singleAsideMatch) {
      const inner = stripInlineDelimiters(singleAsideMatch[1].trim())
      if (inner) {
        draftRawBlocks.push({ type: 'box', paragraphs: [inner] })
      }
      i++
      continue
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*$/)
    if (headingMatch) {
      const hashes = headingMatch[1].length
      const level: 2 | 3 | 4 = hashes <= 2 ? 2 : hashes === 3 ? 3 : 4
      const text = stripInlineDelimiters(headingMatch[2].trim())
      if (text) {
        draftRawBlocks.push({ type: 'heading', level, text })
      }
      i++
      continue
    }

    const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/)
    if (imgMatch) {
      const rawAlt = stripInlineDelimiters(imgMatch[1].trim())
      const imgRef = imgMatch[2].trim()
      const matched = findMatchingImage(imgRef, images, usedImageIndices)
      const norm = matched
        ? normalizeMistralImageBbox(matched, dims)
        : { bbox: [0.05, 0.2, 0.95, 0.6] as [number, number, number, number], width: 800, height: 500 }

      let caption: string | undefined
      let peek = i + 1
      while (peek < lines.length && !lines[peek].trim()) peek++
      if (peek < lines.length) {
        const candidate = lines[peek].trim()
        const plainCand = stripInlineDelimiters(candidate)
        if (
          CAPTION_REF_RE.test(plainCand) &&
          plainCand.length <= 240 &&
          !candidate.startsWith('#') &&
          !candidate.startsWith('!')
        ) {
          caption = plainCand
          i = peek
        }
      }

      const ref = extractFigureRef(caption || rawAlt)
      const alt = caption || rawAlt || ref || `Figure on page ${page}`
      draftRawBlocks.push({
        type: 'figure',
        imageUrl: '',
        width: norm.width,
        height: norm.height,
        alt,
        ...(caption ? { caption } : {}),
        ...(ref ? { ref } : {}),
        _customSrc: { page, bbox: norm.bbox },
      })
      i++
      continue
    }

    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/.test(lines[i + 1].trim())
    ) {
      const tableLines: string[] = [lines[i], lines[i + 1]]
      i += 2
      while (i < lines.length && lines[i].trim().includes('|')) {
        tableLines.push(lines[i])
        i++
      }
      const parsed = parseMarkdownTableRows(tableLines)
      if (parsed.rows.length > 0 || (parsed.header && parsed.header.length > 0)) {
        draftRawBlocks.push({
          type: 'table',
          ...(parsed.header ? { header: parsed.header } : {}),
          rows: parsed.rows,
        })
      }
      continue
    }

    if (/^>\s?/.test(trimmed)) {
      const quoteLines: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''))
        i++
      }
      let attribution: string | undefined
      if (quoteLines.length > 1) {
        const lastLine = quoteLines[quoteLines.length - 1].trim()
        if (/^(?:—|--|-)\s+\S/.test(lastLine)) {
          attribution = stripInlineDelimiters(lastLine.replace(/^(?:—|--|-)\s+/, '').trim())
          quoteLines.pop()
        }
      }
      const text = stripInlineDelimiters(quoteLines.join(' ').replace(/\s+/g, ' ').trim())
      if (text) {
        draftRawBlocks.push({
          type: 'quote',
          text,
          ...(attribution ? { attribution } : {}),
        })
      }
      continue
    }

    const isBullet = /^[-*•]\s+\S/.test(trimmed)
    const isOrdered = /^\d+[.)]\s+\S/.test(trimmed)
    if (isBullet || isOrdered) {
      const itemRe = isBullet ? /^[-*•]\s+(.+)$/ : /^\d+[.)]\s+(.+)$/
      const items: string[] = []
      while (i < lines.length) {
        const curTrim = lines[i].trim()
        const m = curTrim.match(itemRe)
        if (!m) break
        let itemText = m[1].trim()
        while (
          i + 1 < lines.length &&
          lines[i + 1].trim() &&
          !/^(?:[-*•]\s+|\d+[.)]\s+|#{1,6}\s+|>\s?|!\[)/.test(lines[i + 1].trim())
        ) {
          i++
          itemText += ` ${lines[i].trim()}`
        }
        items.push(stripInlineDelimiters(itemText.replace(/\s+/g, ' ').trim()))
        i++
      }
      if (items.length > 0) {
        draftRawBlocks.push({
          type: 'list',
          ordered: isOrdered,
          items,
        })
      }
      continue
    }

    const paraLines: string[] = [trimmed]
    i++
    while (i < lines.length) {
      const nextTrim = lines[i].trim()
      if (!nextTrim) break
      if (
        /^(?:#{1,6}\s+|>\s?|[-*•]\s+\S|\d+[.)]\s+\S|!\[|---|___|\*\*\*|\[BOX|:::|<aside>)/i.test(
          nextTrim,
        )
      ) {
        break
      }
      if (
        nextTrim.includes('|') &&
        i + 1 < lines.length &&
        /^\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?$/.test(lines[i + 1].trim())
      ) {
        break
      }
      paraLines.push(nextTrim)
      i++
    }

    const joined = paraLines.join(' ').replace(/\s+/g, ' ').trim()
    if (joined) {
      const extracted = extractInlineMarks(joined)
      draftRawBlocks.push({
        type: 'paragraph',
        text: extracted.text,
        ...(extracted.marks ? { marks: extracted.marks } : {}),
      })
    }
  }

  images.forEach((img, idx) => {
    if (usedImageIndices.has(idx)) return
    const norm = normalizeMistralImageBbox(img, dims)
    const label = `Figure on page ${page}`
    draftRawBlocks.push({
      type: 'figure',
      imageUrl: '',
      width: norm.width,
      height: norm.height,
      alt: label,
      _customSrc: { page, bbox: norm.bbox },
    })
  })

  const total = Math.max(1, draftRawBlocks.length)
  return draftRawBlocks.map((entry, idx) => {
    const { _customSrc, ...rest } = entry
    const body = rest as ContentBlockBody
    const bandY1 = clamp01(idx / total)
    const bandY2 = clamp01((idx + 1) / total)
    const src: BlockSourceMeta = _customSrc ?? {
      page,
      bbox: [0.05, bandY1, 0.95, bandY2],
    }
    const seed =
      body.type === 'heading' || body.type === 'paragraph' || body.type === 'quote'
        ? body.text
        : body.type === 'list'
          ? body.items[0] || ''
          : body.type === 'box'
            ? body.paragraphs[0] || ''
            : body.type
    return {
      ...body,
      id: makeBlockId(page, idx, seed),
      src,
    }
  })
}

function normalizePageBlocks(pageRecord: BookPageRecord): DraftContentBlock[] {
  const ocr = pageRecord.ocr
  if (!ocr) return []

  const dims = asMistralDimensions(ocr.dimensions)
  const rawBlocks = ocr.blocks
  if (Array.isArray(rawBlocks) && rawBlocks.length > 0) {
    return normalizeStructuredBlocks(pageRecord.page, rawBlocks, dims)
  }

  const markdown = typeof ocr.markdown === 'string' ? ocr.markdown : ''
  if (!markdown.trim()) return []
  const images = asMistralImages(ocr.images)
  return normalizeMarkdownPage(pageRecord.page, markdown, images, dims)
}

function getBlockSampleText(block: DraftContentBlock): string {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
      return block.text
    case 'quote':
      return block.attribution ? `${block.text} ${block.attribution}` : block.text
    case 'list':
      return block.items.join(' ')
    case 'box':
      return [block.title || '', ...block.paragraphs].join(' ').trim()
    case 'figure':
      return block.caption || block.alt
    case 'table':
      return [
        block.caption || '',
        ...(block.header || []),
        ...block.rows.flat(),
      ]
        .join(' ')
        .trim()
    case 'visual':
      return block.caption || block.title || ''
    case 'divider':
      return ''
  }
}

function normalizeRunningHeaderKey(text: string): string {
  return collapseSpacedCapsString(text)
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

function isEdgeTextCandidate(block: DraftContentBlock): boolean {
  return block.type === 'heading' || block.type === 'paragraph'
}

function countWordsSimple(text: string): number {
  const trimmed = text.trim()
  if (!trimmed) return 0
  return trimmed.split(/\s+/).length
}

function getTopBottomEdgeIndices(blocks: DraftContentBlock[]): number[] {
  const len = blocks.length
  if (len === 0) return []
  const indices = new Set<number>([0, len - 1])

  const firstRaw = getBlockSampleText(blocks[0]).trim()
  if (len > 1 && isEdgeTextCandidate(blocks[0]) && STANDALONE_PAGE_NUMBER_RE.test(firstRaw)) {
    indices.add(1)
  }

  const lastRaw = getBlockSampleText(blocks[len - 1]).trim()
  if (
    len > 1 &&
    isEdgeTextCandidate(blocks[len - 1]) &&
    STANDALONE_PAGE_NUMBER_RE.test(lastRaw)
  ) {
    indices.add(len - 2)
  }

  return Array.from(indices)
}

/**
 * Step 2: Running Header, Footer & Page-Number Quarantine (cross-page frequency check).
 */
function quarantineRunningHeadersFootersAndPageNumbers(
  streams: InternalPageStream[],
): void {
  const totalPages = streams.length
  if (totalPages === 0) return

  const keyPagesMap = new Map<string, Set<number>>()

  for (const stream of streams) {
    const edgeIndices = getTopBottomEdgeIndices(stream.blocks)
    for (const edgeIdx of edgeIndices) {
      const block = stream.blocks[edgeIdx]
      const raw = getBlockSampleText(block).trim()
      if (!raw || !isEdgeTextCandidate(block)) continue

      // Standalone page number / Roman numeral at top or bottom of a page
      if (STANDALONE_PAGE_NUMBER_RE.test(raw)) {
        block.hidden = true
        block.hiddenReason = 'junk'
        continue
      }

      if (raw.length <= 80 && !CHAPTER_HEADING_RE.test(collapseSpacedCapsString(raw))) {
        const normKey = normalizeRunningHeaderKey(raw)
        if (normKey.length >= 2) {
          let pageSet = keyPagesMap.get(normKey)
          if (!pageSet) {
            pageSet = new Set<number>()
            keyPagesMap.set(normKey, pageSet)
          }
          pageSet.add(stream.page)
        }
      }
    }
  }

  const repeatedEdgeKeys = new Set<string>()
  for (const [key, pageSet] of keyPagesMap.entries()) {
    const count = pageSet.size
    const meetsAbsolute = count >= 3
    const meetsRatio = totalPages >= 4 && count / totalPages >= 0.3
    if (meetsAbsolute || meetsRatio) {
      repeatedEdgeKeys.add(key)
    }
  }

  if (repeatedEdgeKeys.size === 0) return

  for (const stream of streams) {
    const edgeIndices = getTopBottomEdgeIndices(stream.blocks)
    for (const edgeIdx of edgeIndices) {
      const block = stream.blocks[edgeIdx]
      if (!isEdgeTextCandidate(block)) continue
      const normKey = normalizeRunningHeaderKey(getBlockSampleText(block))
      if (repeatedEdgeKeys.has(normKey)) {
        block.hidden = true
        block.hiddenReason = 'junk'
      }
    }
  }
}

function isStandalonePageNumberText(block: DraftContentBlock): boolean {
  const sample = getBlockSampleText(block).trim()
  return Boolean(sample && STANDALONE_PAGE_NUMBER_RE.test(sample))
}

function isBackMatterMarkerBlock(block: DraftContentBlock): boolean {
  if (block.hidden) return false
  const text = collapseSpacedCapsString(getBlockSampleText(block)).trim()
  if (!text) return false
  if (block.type === 'heading') {
    return BACK_MATTER_HEADING_RE.test(text)
  }
  if (block.type === 'paragraph' && countWordsSimple(text) <= 6) {
    return BACK_MATTER_HEADING_RE.test(text)
  }
  return false
}

function isTopLevelChapterHeading(block: DraftContentBlock): boolean {
  if (block.type !== 'heading') return false
  const text = collapseSpacedCapsString(block.text).trim()
  if (BACK_MATTER_HEADING_RE.test(text)) return false
  return block.level === 2 || CHAPTER_HEADING_RE.test(text)
}

/**
 * Step 3: Junk, Promo, Footnote, Back-Matter & Front-Matter Quarantine (never hard-delete).
 */
function applyContentQuarantine(
  streams: InternalPageStream[],
  chapterHints?: ChapterHint[],
): void {
  const hasHints = Boolean(chapterHints && chapterHints.length > 0)
  const minHintPage = hasHints
    ? Math.min(...chapterHints!.map((h) => h.startPage))
    : Number.POSITIVE_INFINITY

  const hasAutoChapterHeading =
    !hasHints &&
    streams.some((s) =>
      s.blocks.some(
        (b) =>
          !b.hidden &&
          isTopLevelChapterHeading(b) &&
          !JUNK_QUARANTINE_RE.test(getBlockSampleText(b)),
      ),
    )

  let seenBodyStart = false
  let inBackMatter = false

  for (const stream of streams) {
    const blocks = stream.blocks
    const len = blocks.length

    // Determine bottom boundary before trailing quarantined page numbers/footers
    let lastContentIdx = len - 1
    while (
      lastContentIdx >= 0 &&
      (blocks[lastContentIdx].hidden || isStandalonePageNumberText(blocks[lastContentIdx]))
    ) {
      lastContentIdx--
    }

    for (let idx = 0; idx < len; idx++) {
      const block = blocks[idx]
      const sample = getBlockSampleText(block).trim()

      let reason: HiddenReason | undefined = block.hidden ? block.hiddenReason : undefined

      // 3a. Promo / Copyright / URL junk
      if (!reason && sample && JUNK_QUARANTINE_RE.test(sample)) {
        reason = 'junk'
      }

      // 3b. Footnotes near bottom of page (last 1-3 blocks before trailing page number)
      if (
        !reason &&
        block.type === 'paragraph' &&
        lastContentIdx >= 0 &&
        idx >= Math.max(0, lastContentIdx - 2) &&
        idx <= lastContentIdx
      ) {
        const wordTotal = countWordsSimple(sample)
        if (wordTotal > 0 && wordTotal < 40 && FOOTNOTE_PATTERN_RE.test(sample)) {
          reason = 'footnote'
        }
      }

      // 3c. Back-matter detection (heading or standalone title line)
      if (!reason && isBackMatterMarkerBlock(block)) {
        inBackMatter = true
        reason = 'back-matter'
      } else if (inBackMatter) {
        reason = reason ?? 'back-matter'
      }

      // 3d. Front-matter detection (before first hinted page or first top-level chapter heading)
      if (!reason && !inBackMatter) {
        if (hasHints) {
          if (stream.page < minHintPage) {
            reason = 'front-matter'
          }
        } else if (hasAutoChapterHeading && !seenBodyStart) {
          if (!block.hidden && isTopLevelChapterHeading(block)) {
            seenBodyStart = true
          } else {
            reason = 'front-matter'
          }
        }
      }

      if (reason) {
        block.hidden = true
        block.hiddenReason = reason
      }
    }
  }
}

function replaceWithMarkAdjustments(
  initialText: string,
  initialMarks: TextMark[] | undefined,
  pattern: RegExp,
  replacer: (...args: string[]) => string,
): { text: string; marks?: TextMark[] } {
  const globalFlags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`
  const re = new RegExp(pattern.source, globalFlags)
  let marks = initialMarks?.map((m) => ({ ...m }))
  let result = ''
  let lastIndex = 0
  let cumulativeDelta = 0
  let match: RegExpExecArray | null

  while ((match = re.exec(initialText)) !== null) {
    const matchStart = match.index
    const matchStr = match[0]
    const matchEnd = matchStart + matchStr.length
    const replacement = replacer(...match)

    result += initialText.slice(lastIndex, matchStart) + replacement
    const delta = replacement.length - matchStr.length

    if (marks && marks.length > 0 && delta !== 0) {
      const shiftedStart = matchStart + cumulativeDelta
      const shiftedEnd = matchEnd + cumulativeDelta
      marks = marks.map((m) => {
        const adjust = (pos: number) => {
          if (pos <= shiftedStart) return pos
          if (pos >= shiftedEnd) return pos + delta
          return Math.min(pos, shiftedStart + replacement.length)
        }
        return {
          ...m,
          start: adjust(m.start),
          end: adjust(m.end),
        }
      })
    }

    cumulativeDelta += delta
    lastIndex = matchEnd
    if (matchStr.length === 0) re.lastIndex++
  }

  result += initialText.slice(lastIndex)
  const validMarks = marks?.filter((m) => m.end > m.start)
  return {
    text: result,
    marks: validMarks && validMarks.length > 0 ? validMarks : undefined,
  }
}

function cleanStringArtifacts(
  input: string,
  options: { applyDropCap?: boolean; stripStrayHashes?: boolean; marks?: TextMark[] } = {},
): { text: string; marks?: TextMark[] } {
  let currentText = input
  let currentMarks = options.marks

  // 4a. Spaced-out all-caps headings (e.g. "S Y N O P S I S" -> "SYNOPSIS")
  const collapsedCaps = replaceWithMarkAdjustments(
    currentText,
    currentMarks,
    SPACED_ALL_CAPS_RE,
    (full) => full.replace(/\s+/g, ''),
  )
  currentText = collapsedCaps.text
  currentMarks = collapsedCaps.marks

  // 4b. Stray inline markdown ## tokens inside paragraphs
  if (options.stripStrayHashes) {
    const strippedHashes = replaceWithMarkAdjustments(
      currentText,
      currentMarks,
      /(?:^|\s)#{2,6}\s+/g,
      (full) => (full.startsWith(' ') ? ' ' : ''),
    )
    currentText = strippedHashes.text
    currentMarks = strippedHashes.marks
  }

  // 4c. Dehyphenation (preserve whitelisted prefixes with hyphen, join non-whitelisted)
  const dehyphenated = replaceWithMarkAdjustments(
    currentText,
    currentMarks,
    /([a-zA-Z]+)-\s+([a-z]+)/g,
    (_full, prefix, suffix) => {
      if (HYPHEN_PREFIX_WHITELIST.has(prefix.toLowerCase())) {
        return `${prefix}-${suffix}`
      }
      return `${prefix}${suffix}`
    },
  )
  currentText = dehyphenated.text
  currentMarks = dehyphenated.marks

  // 4d. Glued capitals (e.g. OFBritish -> OF British; skips iPhone / McDonald)
  const unglued = replaceWithMarkAdjustments(
    currentText,
    currentMarks,
    /([A-Z]{2,})([A-Z][a-z]+)/g,
    (_full, upper, word) => `${upper} ${word}`,
  )
  currentText = unglued.text
  currentMarks = unglued.marks

  // 4e. Drop caps at paragraph start
  if (options.applyDropCap) {
    const dropFixed = replaceWithMarkAdjustments(
      currentText,
      currentMarks,
      DROP_CAP_RE,
      (_full, cap, rest) => `${cap}${rest}`,
    )
    currentText = dropFixed.text
    currentMarks = dropFixed.marks
  }

  return { text: currentText, marks: currentMarks }
}

/**
 * Step 4: Text Artifact Cleanup on text blocks.
 */
function cleanupTextArtifacts(streams: InternalPageStream[]): void {
  for (const stream of streams) {
    for (let idx = 0; idx < stream.blocks.length; idx++) {
      const block = stream.blocks[idx]

      switch (block.type) {
        case 'heading': {
          block.text = cleanStringArtifacts(block.text).text.replace(/\s{2,}/g, ' ').trim()
          break
        }
        case 'paragraph': {
          const cleaned = cleanStringArtifacts(block.text, {
            applyDropCap: !block.hidden,
            stripStrayHashes: true,
            marks: block.marks,
          })
          block.text = cleaned.text
          if (cleaned.marks) {
            block.marks = cleaned.marks
          } else {
            delete block.marks
          }
          break
        }
        case 'quote': {
          block.text = cleanStringArtifacts(block.text, { stripStrayHashes: true }).text
          if (block.attribution) {
            block.attribution = cleanStringArtifacts(block.attribution).text
          }
          break
        }
        case 'list': {
          block.items = block.items.map(
            (item) => cleanStringArtifacts(item, { stripStrayHashes: true }).text,
          )
          break
        }
        case 'box': {
          if (block.title) {
            block.title = cleanStringArtifacts(block.title).text
          }
          block.paragraphs = block.paragraphs.map(
            (p) => cleanStringArtifacts(p, { stripStrayHashes: true }).text,
          )
          break
        }
        case 'figure': {
          if (block.caption) {
            block.caption = cleanStringArtifacts(block.caption, { stripStrayHashes: true }).text
          }
          break
        }
        case 'table': {
          if (block.caption) {
            block.caption = cleanStringArtifacts(block.caption).text
          }
          if (block.header) {
            block.header = block.header.map((c) => cleanStringArtifacts(c).text)
          }
          block.rows = block.rows.map((row) =>
            row.map((cell) => cleanStringArtifacts(cell).text),
          )
          break
        }
        case 'visual':
        case 'divider':
          break
      }
    }
  }
}

/**
 * Step 5: Cross-page sentence merge (runs AFTER quarantine so running headers/footnotes
 * never block merging unfinished paragraphs or lowercase-starting continuations).
 * Iterates backward so paragraphs spanning 3+ consecutive pages chain cleanly.
 */
function mergeAcrossPageBreaks(streams: InternalPageStream[]): void {
  for (let i = streams.length - 2; i >= 0; i--) {
    const curr = streams[i]
    const next = streams[i + 1]
    if (next.page !== curr.page + 1) continue

    let leftIdx = -1
    for (let k = curr.blocks.length - 1; k >= 0; k--) {
      const b = curr.blocks[k]
      if (b.hidden) continue
      if (b.type === 'figure') continue
      leftIdx = k
      break
    }

    let rightIdx = -1
    for (let k = 0; k < next.blocks.length; k++) {
      const b = next.blocks[k]
      if (b.hidden) continue
      if (b.type === 'figure') continue
      rightIdx = k
      break
    }

    if (leftIdx === -1 || rightIdx === -1) continue

    const leftBlock = curr.blocks[leftIdx]
    const rightBlock = next.blocks[rightIdx]
    if (leftBlock.type !== 'paragraph' || rightBlock.type !== 'paragraph') {
      continue
    }

    const leftTrimmed = leftBlock.text.trimEnd()
    const rightTrimmed = rightBlock.text.trimStart()
    if (!leftTrimmed || !rightTrimmed) continue

    const lacksTerminalPunctuation = !/[.!?…"”'’)]$/.test(leftTrimmed)
    const startsLowercase = /^[a-z]/.test(rightTrimmed)
    if (!lacksTerminalPunctuation && !startsLowercase) {
      continue
    }

    const trailingHyphenMatch = leftTrimmed.match(/([a-zA-Z]+)-$/)
    const leadingWordMatch = rightTrimmed.match(/^([a-z]+)/)

    let mergedText: string
    let shiftDelta: number

    if (trailingHyphenMatch && leadingWordMatch) {
      const prefix = trailingHyphenMatch[1].toLowerCase()
      if (HYPHEN_PREFIX_WHITELIST.has(prefix)) {
        mergedText = `${leftTrimmed}${rightTrimmed}`
        shiftDelta = leftTrimmed.length
      } else {
        const stem = leftTrimmed.slice(0, -1)
        mergedText = `${stem}${rightTrimmed}`
        shiftDelta = stem.length
      }
    } else {
      mergedText = `${leftTrimmed} ${rightTrimmed}`
      shiftDelta = leftTrimmed.length + 1
    }

    const leftMarks = leftBlock.marks ?? []
    const rightTrimLeadCount = rightBlock.text.length - rightTrimmed.length
    const rightMarks = (rightBlock.marks ?? [])
      .map((m) => ({
        start: Math.max(0, m.start - rightTrimLeadCount) + shiftDelta,
        end: Math.max(0, m.end - rightTrimLeadCount) + shiftDelta,
        style: m.style,
      }))
      .filter((m) => m.end > m.start)

    const combinedMarks = [...leftMarks, ...rightMarks]
    leftBlock.text = mergedText
    if (combinedMarks.length > 0) {
      leftBlock.marks = combinedMarks
    } else {
      delete leftBlock.marks
    }

    next.blocks.splice(rightIdx, 1)
  }
}

/**
 * Step 6: Split normalized/cleaned streams into chapters via explicit hints or headings.
 */
function splitIntoChapters(
  streams: InternalPageStream[],
  chapterHints?: ChapterHint[],
): BuiltDraftChapter[] {
  if (streams.length === 0) return []

  const allEntries: Array<{ page: number; block: DraftContentBlock }> = []
  for (const s of streams) {
    for (const block of s.blocks) {
      allEntries.push({ page: s.page, block })
    }
  }

  if (allEntries.length === 0) return []

  const cleanedHints = (chapterHints ?? [])
    .filter((h) => Number.isFinite(h.startPage) && h.title.trim().length > 0)
    .map((h) => ({ title: h.title.trim(), startPage: Math.trunc(h.startPage) }))
    .sort((a, b) => a.startPage - b.startPage)

  if (cleanedHints.length > 0) {
    const chapters: BuiltDraftChapter[] = []
    for (let i = 0; i < cleanedHints.length; i++) {
      const hint = cleanedHints[i]
      const nextHintStart =
        i + 1 < cleanedHints.length ? cleanedHints[i + 1].startPage : Number.POSITIVE_INFINITY

      const selectedEntries = allEntries.filter(({ page }) =>
        i === 0
          ? page < nextHintStart
          : page >= hint.startPage && page < nextHintStart,
      )

      const chapterBlocks = selectedEntries.map((e) => e.block)
      const visiblePages = selectedEntries
        .filter((e) => !e.block.hidden)
        .map((e) => e.page)
      const allPages = selectedEntries.map((e) => e.page)

      const startPage = visiblePages.length > 0 ? Math.min(...visiblePages) : hint.startPage
      const endPage = allPages.length > 0 ? Math.max(...allPages) : startPage

      chapters.push({
        idx: i + 1,
        title: hint.title,
        startPage,
        endPage,
        blocks: chapterBlocks,
      })
    }
    return chapters
  }

  const splitIndices: number[] = []
  allEntries.forEach(({ block }, idx) => {
    if (!block.hidden && isTopLevelChapterHeading(block)) {
      splitIndices.push(idx)
    }
  })

  if (splitIndices.length === 0) {
    const visiblePages = allEntries.filter((e) => !e.block.hidden).map((e) => e.page)
    const pagesToUse = visiblePages.length > 0 ? visiblePages : allEntries.map((e) => e.page)
    return [
      {
        idx: 1,
        title: 'Chapter 1',
        startPage: Math.min(...pagesToUse),
        endPage: Math.max(...pagesToUse),
        blocks: allEntries.map((e) => e.block),
      },
    ]
  }

  const chapters: BuiltDraftChapter[] = []
  for (let i = 0; i < splitIndices.length; i++) {
    const headingIdx = splitIndices[i]
    const sliceStart = i === 0 ? 0 : headingIdx
    const sliceEnd = i + 1 < splitIndices.length ? splitIndices[i + 1] : allEntries.length
    const slice = allEntries.slice(sliceStart, sliceEnd)

    const headingBlock = allEntries[headingIdx].block
    const title =
      headingBlock.type === 'heading' ? headingBlock.text.trim() : `Chapter ${i + 1}`

    const visiblePages = slice.filter((e) => !e.block.hidden).map((e) => e.page)
    const fallbackPages = slice.map((e) => e.page)
    const startPage =
      visiblePages.length > 0 ? Math.min(...visiblePages) : Math.min(...fallbackPages)
    const endPage =
      visiblePages.length > 0 ? Math.max(...visiblePages) : Math.max(...fallbackPages)

    chapters.push({
      idx: i + 1,
      title: title || `Chapter ${i + 1}`,
      startPage,
      endPage,
      blocks: slice.map((e) => e.block),
    })
  }

  return chapters
}

/**
 * Deterministically transforms raw `book_pages` OCR payloads into editable
 * chapter drafts in strict pipeline order:
 * 1. Normalize raw OCR payload (sorted ascending by page)
 * 2. Running header, footer & standalone page-number quarantine (cross-page frequency)
 * 3. Junk, promo/URL, footnote, back-matter & front-matter quarantine (never hard-delete)
 * 4. Text artifact cleanup (spaced caps, dehyphenation, glued caps, drop caps, stray ##)
 * 5. Cross-page sentence merge (unfinished or lowercase continuations across pages)
 * 6. Split into chapters via hints or top-level headings
 */
export function buildDraftChaptersFromPages(
  pages: BookPageRecord[],
  options?: { chapterHints?: ChapterHint[] },
): BuiltDraftChapter[] {
  const sortedDonePages = pages
    .filter((p) => p.status === 'done' && p.ocr !== null)
    .sort((a, b) => a.page - b.page)

  if (sortedDonePages.length === 0) {
    return []
  }

  const streams: InternalPageStream[] = sortedDonePages.map((p) => ({
    page: p.page,
    blocks: normalizePageBlocks(p),
  }))

  quarantineRunningHeadersFootersAndPageNumbers(streams)
  applyContentQuarantine(streams, options?.chapterHints)
  cleanupTextArtifacts(streams)
  mergeAcrossPageBreaks(streams)

  return splitIntoChapters(streams, options?.chapterHints)
}
