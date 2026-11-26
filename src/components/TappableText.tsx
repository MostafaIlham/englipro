interface TappableTextProps {
  text: string
  onWordTap: (word: string) => void
  className?: string
  isFirstParagraph?: boolean
}

export default function TappableText({
  text,
  onWordTap,
  className = '',
  isFirstParagraph = false,
}: TappableTextProps) {
  // Regex matches words (sequences of letters/hyphens) vs whitespace/punctuation
  const tokens = text.match(/([a-zA-Z0-9'-]+|[^a-zA-Z0-9'-]+)/g) || [text]

  let isFirstWordHandled = false

  return (
    <span className={`inline ${className}`}>
      {tokens.map((token, index) => {
        const isWord = /^[a-zA-Z0-9'-]+$/.test(token)

        if (!isWord) {
          return <span key={index}>{token}</span>
        }

        // Drop cap for the very first letter of the first paragraph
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
                className="cursor-pointer rounded-md hover:bg-emerald-100/70 hover:text-[#0A5C46] active:bg-emerald-200 transition-colors select-text inline px-0.5"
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
            className="cursor-pointer rounded-md hover:bg-emerald-100/80 hover:text-[#0A5C46] active:bg-emerald-200 transition-all select-text inline px-0.5 font-medium"
          >
            {token}
          </span>
        )
      })}
    </span>
  )
}
