interface TappableTextProps {
  text: string
  onWordTap: (word: string) => void
  className?: string
  isFirstParagraph?: boolean
  selectedWord?: string | null      // currently tapped word → yellow underline
  savedWords?: Set<string>          // already-saved words  → green dotted underline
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
        const isWord = /^[a-zA-Z0-9'-]+$/.test(token)

        if (!isWord) {
          return <span key={index}>{token}</span>
        }

        const underlineClass = getWordClass(token)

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
                onClick={() => onWordTap(token)}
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
            onClick={() => onWordTap(token)}
            className={`cursor-pointer rounded-sm hover:bg-amber-100/60 active:bg-amber-200 transition-all select-text inline px-0.5 ${underlineClass}`}
          >
            {token}
          </span>
        )
      })}
    </span>
  )
}
