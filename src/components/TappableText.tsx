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

export default function TappableText({
  text,
  onWordTap,
  className = '',
  isFirstParagraph = false,
  enableDropCap = false,
  selectedWord,
  savedWords,
}: TappableTextProps) {
  const phraseMatches = useMemo(() => findPhrasesInText(text), [text])
  const tokens = useMemo(() => text.match(/([a-zA-Z0-9'-]+|[^a-zA-Z0-9'-]+)/g) || [text], [text])

  // Single delegated click handler per paragraph (zero per-word closures on long book chapters)
  const handleContainerClick = (e: MouseEvent<HTMLSpanElement>) => {
    const target = (e.target as HTMLElement).closest('[data-word]') as HTMLElement | null
    if (!target) return
    const tappedWord = target.dataset.word
    const offsetStr = target.dataset.offset
    if (!tappedWord) return
    const charOffset = offsetStr ? parseInt(offsetStr, 10) : 0
    const sentence = extractSentenceAt(text, isNaN(charOffset) ? 0 : charOffset)
    const phraseIdx = target.dataset.phraseIdx ? parseInt(target.dataset.phraseIdx, 10) : -1
    const matchedPhrase = phraseIdx >= 0 ? phraseMatches[phraseIdx]?.entry || null : null
    onWordTap(tappedWord, sentence, matchedPhrase)
  }

  let isFirstWordHandled = false
  let runningOffset = 0
  const selectedLower = selectedWord?.toLowerCase() || ''

  return (
    <span className={`inline ${className}`} onClick={handleContainerClick}>
      {tokens.map((token, index) => {
        const tokenOffset = runningOffset
        runningOffset += token.length

        const isWord = /^[a-zA-Z0-9'-]+$/.test(token)
        const phraseIdx = phraseMatches.findIndex(m => tokenOffset >= m.start && tokenOffset < m.end)
        const hasPhrase = phraseIdx !== -1

        if (!isWord) {
          return (
            <span key={index} className={hasPhrase ? 'phrase-tagged' : undefined}>
              {token}
            </span>
          )
        }

        const clean = token.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '').toLowerCase()
        const underlineClass =
          selectedLower && clean === selectedLower
            ? 'word-tapped'
            : savedWords?.has(clean)
              ? 'word-saved'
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
                  className={`cursor-pointer rounded-sm hover:bg-[#E3F7B5]/60 active:bg-[#C6F36B] transition-colors select-text inline ${underlineClass} ${phraseClass}`}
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
            className={`cursor-pointer rounded-sm hover:bg-[#E3F7B5]/60 active:bg-[#C6F36B] transition-all select-text inline ${underlineClass} ${phraseClass}`}
          >
            {token}
          </span>
        )
      })}
    </span>
  )
}
