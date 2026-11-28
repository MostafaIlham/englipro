import { useMemo } from 'react'
import { findPhrasesInText, type PhraseEntry } from '../lib/phraseTagger'

interface TappableTextProps {
  text: string
  onWordTap: (word: string, contextSentence?: string, matchedPhrase?: PhraseEntry | null) => void
  className?: string
  isFirstParagraph?: boolean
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
  selectedWord,
  savedWords,
}: TappableTextProps) {
  const phraseMatches = useMemo(() => findPhrasesInText(text), [text])
  const tokens = useMemo(() => text.match(/([a-zA-Z0-9'-]+|[^a-zA-Z0-9'-]+)/g) || [text], [text])

  let isFirstWordHandled = false
  let runningOffset = 0

  const getWordClass = (token: string) => {
    const clean = token.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '').toLowerCase()
    if (selectedWord && clean === selectedWord.toLowerCase()) {
      return 'word-tapped'
    }
    if (savedWords && savedWords.has(clean)) {
      return 'word-saved'
    }
    return ''
  }

  return (
    <span className={`inline ${className}`}>
      {tokens.map((token, index) => {
        const tokenOffset = runningOffset
        runningOffset += token.length

        const isWord = /^[a-zA-Z0-9'-]+$/.test(token)
        const phraseMatch = phraseMatches.find(m => tokenOffset >= m.start && tokenOffset < m.end)

        if (!isWord) {
          return (
            <span key={index} className={phraseMatch ? 'phrase-tagged' : undefined}>
              {token}
            </span>
          )
        }

        const underlineClass = getWordClass(token)
        const phraseClass = phraseMatch ? 'phrase-tagged' : ''
        const handleTap = () => {
          const sentence = extractSentenceAt(text, tokenOffset)
          onWordTap(token, sentence, phraseMatch?.entry || null)
        }

        if (isFirstParagraph && !isFirstWordHandled) {
          isFirstWordHandled = true
          const firstChar = token.charAt(0)
          const restOfWord = token.slice(1)

          return (
            <span key={index} className="inline">
              <span className="font-serif float-left text-4xl sm:text-5xl font-bold text-[#08543F] leading-none mr-2 mt-0.5 select-none">
                {firstChar}
              </span>
              <span
                onClick={handleTap}
                className={`cursor-pointer rounded-sm hover:bg-[#E3F7B5]/60 active:bg-[#C6F36B] transition-colors select-text inline px-0.5 ${underlineClass} ${phraseClass}`}
              >
                {restOfWord}
              </span>
            </span>
          )
        }

        return (
          <span
            key={index}
            onClick={handleTap}
            className={`cursor-pointer rounded-sm hover:bg-[#E3F7B5]/60 active:bg-[#C6F36B] transition-all select-text inline px-0.5 ${underlineClass} ${phraseClass}`}
          >
            {token}
          </span>
        )
      })}
    </span>
  )
}
