import { useMemo, type MouseEvent } from 'react'
import { findPhrasesInText, type PhraseEntry } from '../lib/phraseTagger'

interface TappableTextProps {
  text: string
  onWordTap: (word: string, contextSentence?: string, matchedPhrase?: PhraseEntry | null) => void
  className?: string
  isFirstParagraph?: boolean
  enableDropCap?: boolean
  selectedWord?: string | null
  savedWords?: Set<string>
}

/**
 * Trims a long sentence (> ~200 chars) around `relOffset` at word boundaries,
 * adding "…" only where trimmed so it never starts or ends mid-word.
 */
function trimSentenceAtWordBoundaries(sentence: string, relOffset: number, maxLen = 200): string {
  const clean = sentence.replace(/\s+/g, ' ').trim()
  if (clean.length <= maxLen) return clean

  const half = Math.floor(maxLen / 2)
  let start = Math.max(0, relOffset - half)
  let end = Math.min(clean.length, start + maxLen)
  if (end === clean.length) {
    start = Math.max(0, end - maxLen)
  }

  // Snap start forward to a word boundary if we cut mid-text
  if (start > 0) {
    const nextSpace = clean.indexOf(' ', start)
    if (nextSpace !== -1 && nextSpace < relOffset) {
      start = nextSpace + 1
    }
  }

  // Snap end backward to a word boundary if we cut mid-text
  if (end < clean.length) {
    const prevSpace = clean.lastIndexOf(' ', end)
    if (prevSpace !== -1 && prevSpace > relOffset) {
      end = prevSpace
    }
  }

  const slice = clean.slice(start, end).trim()
  return `${start > 0 ? '…' : ''}${slice}${end < clean.length ? '…' : ''}`
}

/** Extracts the full sentence containing character offset `charOffset` in `text` using Intl.Segmenter. */
function extractSentenceAt(text: string, charOffset: number): string {
  const safeOffset = Math.max(0, Math.min(charOffset, Math.max(0, text.length - 1)))

  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    try {
      const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })
      for (const seg of segmenter.segment(text)) {
        const segEnd = seg.index + seg.segment.length
        if (safeOffset >= seg.index && safeOffset < segEnd) {
          const rawSeg = seg.segment
          const leadingWs = rawSeg.length - rawSeg.trimStart().length
          const trimmed = rawSeg.trim()
          if (!trimmed) continue
          const relOffset = Math.max(0, safeOffset - seg.index - leadingWs)
          return trimSentenceAtWordBoundaries(trimmed, relOffset, 200)
        }
      }
    } catch {
      // Fall through to regex fallback
    }
  }

  const before = text.slice(0, safeOffset)
  const after = text.slice(safeOffset)
  const startMatch = Math.max(
    before.lastIndexOf('. '),
    before.lastIndexOf('! '),
    before.lastIndexOf('? '),
    before.lastIndexOf('\n')
  )
  const start = startMatch === -1 ? 0 : startMatch + 2
  const endRel = after.search(/[.!?](?:\s|$)|\n/)
  const end = endRel === -1 ? text.length : safeOffset + endRel + 1
  const raw = text.slice(start, end).trim()
  return trimSentenceAtWordBoundaries(raw, Math.max(0, safeOffset - start), 200)
}

interface TextSegment {
  text: string
  bold?: boolean
  italic?: boolean
  highlight?: boolean
}

function parseInlineSegments(raw: string): TextSegment[] {
  const regex = /(\*\*[^*]+\*\*|==[^=]+==|\*[^*]+\*)/g
  const segments: TextSegment[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = regex.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      segments.push({ text: raw.slice(lastIndex, match.index) })
    }
    const token = match[0]
    if (token.startsWith('**') && token.endsWith('**')) {
      segments.push({ text: token.slice(2, -2), bold: true })
    } else if (token.startsWith('==') && token.endsWith('==')) {
      segments.push({ text: token.slice(2, -2), highlight: true })
    } else if (token.startsWith('*') && token.endsWith('*')) {
      segments.push({ text: token.slice(1, -1), italic: true })
    } else {
      segments.push({ text: token })
    }
    lastIndex = regex.lastIndex
  }

  if (lastIndex < raw.length) {
    segments.push({ text: raw.slice(lastIndex) })
  }
  return segments.length > 0 ? segments : [{ text: raw }]
}

export default function TappableText({
  text,
  onWordTap,
  className = '',
  isFirstParagraph = false,
  enableDropCap = false,
  selectedWord,
  savedWords,
}: TappableTextProps) {
  const segments = useMemo(() => parseInlineSegments(text), [text])
  const plainText = useMemo(() => segments.map(s => s.text).join(''), [segments])
  const phraseMatches = useMemo(() => findPhrasesInText(plainText), [plainText])

  // Single delegated click handler per paragraph (zero per-word closures on long book chapters)
  const handleContainerClick = (e: MouseEvent<HTMLSpanElement>) => {
    const target = (e.target as HTMLElement).closest('[data-word]') as HTMLElement | null
    if (!target) return
    const tappedWord = target.dataset.word
    const offsetStr = target.dataset.offset
    if (!tappedWord) return
    const charOffset = offsetStr ? parseInt(offsetStr, 10) : 0
    const sentence = extractSentenceAt(plainText, isNaN(charOffset) ? 0 : charOffset)
    const phraseIdx = target.dataset.phraseIdx ? parseInt(target.dataset.phraseIdx, 10) : -1
    const matchedPhrase = phraseIdx >= 0 ? phraseMatches[phraseIdx]?.entry || null : null
    onWordTap(tappedWord, sentence, matchedPhrase)
  }

  let isFirstWordHandled = false
  let runningOffset = 0
  const selectedLower = selectedWord?.toLowerCase() || ''

  const renderTokens = (segText: string) => {
    const segTokens =
      segText.match(/([a-zA-Z0-9'\u2018\u2019-]+|[^a-zA-Z0-9'\u2018\u2019-]+)/g) || [segText]
    return segTokens.map((token, index) => {
      const tokenOffset = runningOffset
      runningOffset += token.length

      // Pure numbers (e.g. "20", "2003") are not dictionary words, so keep them non-tappable
      const isWord = /^[a-zA-Z0-9'\u2018\u2019-]+$/.test(token) && /[a-zA-Z]/.test(token)
      const phraseIdx = phraseMatches.findIndex(m => tokenOffset >= m.start && tokenOffset < m.end)
      const hasPhrase = phraseIdx !== -1

      if (!isWord) {
        return (
          <span key={index} className={hasPhrase ? 'phrase-tagged' : undefined}>
            {token}
          </span>
        )
      }

      const clean = token
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '')
        .toLowerCase()
      const underlineClass =
        selectedLower && clean === selectedLower
          ? 'bg-brand/15 rounded px-0.5'
          : savedWords?.has(clean)
            ? 'underline decoration-leaf decoration-2 underline-offset-4'
            : ''
      const phraseClass = hasPhrase ? 'phrase-tagged' : ''

      if (isFirstParagraph && enableDropCap && !isFirstWordHandled) {
        isFirstWordHandled = true
        const firstChar = token.charAt(0)
        const restOfWord = token.slice(1)

        if (/^[A-Z]$/.test(firstChar) && restOfWord.length > 0) {
          return (
            <span key={index} className="inline">
              <span className="font-serif float-left text-4xl sm:text-5xl font-bold text-[#08543F] leading-none mr-1.5 mt-0.5 select-none">
                {firstChar}
              </span>
              <span
                data-word={token}
                data-offset={tokenOffset}
                data-phrase-idx={hasPhrase ? phraseIdx : undefined}
                className={`cursor-pointer rounded-sm hover:bg-brand/10 active:bg-brand/20 transition-colors select-text inline ${underlineClass} ${phraseClass}`}
              >
                {restOfWord}
              </span>
            </span>
          )
        }
      }

      return (
        <span
          key={index}
          data-word={token}
          data-offset={tokenOffset}
          data-phrase-idx={hasPhrase ? phraseIdx : undefined}
          className={`cursor-pointer rounded-sm hover:bg-brand/10 active:bg-brand/20 transition-all select-text inline ${underlineClass} ${phraseClass}`}
        >
          {token}
        </span>
      )
    })
  }

  return (
    <span className={`inline ${className}`} onClick={handleContainerClick}>
      {segments.map((seg, sIdx) => {
        const rendered = renderTokens(seg.text)
        if (seg.bold) {
          return (
            <strong key={sIdx} className="font-bold">
              {rendered}
            </strong>
          )
        }
        if (seg.italic) {
          return (
            <em key={sIdx} className="italic">
              {rendered}
            </em>
          )
        }
        if (seg.highlight) {
          return (
            <mark key={sIdx} className="bg-[#EEF8D3] text-[#11231D] px-1 rounded-sm">
              {rendered}
            </mark>
          )
        }
        return <span key={sIdx}>{rendered}</span>
      })}
    </span>
  )
}
