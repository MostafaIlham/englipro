interface TappableTextProps {
  text: string
  onWordTap: (word: string, contextSentence?: string) => void
  className?: string
  isFirstParagraph?: boolean
  selectedWord?: string | null      // currently tapped word → yellow underline
  savedWords?: Set<string>          // already-saved words  → green dotted underline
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
  const tokens = text.match(/([a-zA-Z0-9'-]+|[^a-zA-Z0-9'-]+)/g) || [text]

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

        if (!isWord) {
          return <span key={index}>{token}</span>
        }

        const underlineClass = getWordClass(token)
        const handleTap = () => {
          const sentence = extractSentenceAt(text, tokenOffset)
          onWordTap(token, sentence)
        }

        // Drop cap for the very first word of the first paragraph
        if (isFirstParagraph && !isFirstWordHandled) {
          isFirstWordHandled = true
          const firstChar = token.charAt(0)
          const restOfWord = token.slice(1)

          return (
            <span key={index} className="inline">
              <span className="font-display float-left text-4xl sm:text-5xl font-black text-[#0A5C46] leading-none mr-2 mt-0.5 select-none">
                {firstChar}
              </span>
              <span
                onClick={handleTap}
                className={`cursor-pointer rounded-sm hover:bg-amber-100/60 active:bg-amber-200 transition-colors select-text inline px-0.5 ${underlineClass}`}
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
            className={`cursor-pointer rounded-sm hover:bg-amber-100/60 active:bg-amber-200 transition-all select-text inline px-0.5 ${underlineClass}`}
          >
            {token}
          </span>
        )
      })}
    </span>
  )
}
