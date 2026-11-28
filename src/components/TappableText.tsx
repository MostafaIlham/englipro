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

/** Extracts the sentence containing character offset `charOffset` in `text`. */
function extractSentenceAt(text: string, charOffset: number): string {
  const before = text.slice(0, charOffset)
  const after = text.slice(charOffset)
  const startMatch = Math.max(
    before.lastIndexOf('. '),
    before.lastIndexOf('! '),
    before.lastIndexOf('? '),
    before.lastIndexOf('\n')
  )
  const start = startMatch === -1 ? 0 : startMatch + 2
  const endRel = after.search(/[.!?](?:\s|$)|\n/)
  const end = endRel === -1 ? text.length : charOffset + endRel + 1
  return text.slice(start, end).trim()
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
