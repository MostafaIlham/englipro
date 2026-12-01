import TappableText from './TappableText'
import type { BookBoxBlock } from '../lib/bookCallouts'
import type { PhraseEntry } from '../lib/phraseTagger'

interface BookCalloutBoxProps {
  callout: BookBoxBlock
  textSizeClass: string
  onWordTap: (word: string, contextSentence?: string, matchedPhrase?: PhraseEntry | null) => void
  selectedWord?: string | null
  savedWords?: Set<string>
  banglaText?: string
  theme?: 'light' | 'sepia' | 'dark'
}

export default function BookCalloutBox({
  callout,
  textSizeClass,
  onWordTap,
  selectedWord,
  savedWords,
  banglaText,
  theme = 'light',
}: BookCalloutBoxProps) {
  const boxClass =
    theme === 'dark'
      ? 'border-[#C6F36B]/50 bg-[#1B2A23] text-slate-100'
      : theme === 'sepia'
        ? 'border-[#8C6D46] bg-[#EFE4C8] text-[#2B2118]'
        : 'border-[#0A5C46] bg-[#EEF8D3] text-[#1A2B24]'

  const titleClass =
    theme === 'dark'
      ? 'text-[#C6F36B]'
      : theme === 'sepia'
        ? 'text-[#5C4324]'
        : 'text-[#0A5C46]'

  const bodyClass =
    theme === 'dark'
      ? 'text-slate-100'
      : theme === 'sepia'
        ? 'text-[#2B2118]'
        : 'text-[#1A2B24]'

  const dividerClass =
    theme === 'dark'
      ? 'border-[#C6F36B]/20'
      : theme === 'sepia'
        ? 'border-[#8C6D46]/20'
        : 'border-[#0A5C46]/15'

  return (
    <aside
      aria-label={callout.title || 'Highlighted box'}
      className={`my-5 rounded-[20px] border-2 px-[18px] py-4 ${boxClass}`}
    >
      {callout.title && (
        <p className={`text-xs font-extrabold mb-1.5 font-ui tracking-tight ${titleClass}`}>
          {callout.title}
        </p>
      )}
      <p className={`${textSizeClass} font-serif ${bodyClass}`}>
        <TappableText
          text={callout.text}
          onWordTap={onWordTap}
          selectedWord={selectedWord}
          savedWords={savedWords}
        />
      </p>
      {banglaText && (
        <div className={`mt-3 pt-2.5 border-t ${dividerClass}`}>
          <span className={`text-[10px] font-bold uppercase tracking-wider block mb-0.5 font-ui ${titleClass}`}>
            বাংলা অনুবাদ
          </span>
          <p className={`bn text-sm leading-relaxed ${bodyClass}`}>{banglaText}</p>
        </div>
      )}
    </aside>
  )
}
