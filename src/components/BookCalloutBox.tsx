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
}

export default function BookCalloutBox({
  callout,
  textSizeClass,
  onWordTap,
  selectedWord,
  savedWords,
  banglaText,
}: BookCalloutBoxProps) {
  return (
    <aside
      aria-label={callout.title || 'Highlighted box'}
      className="my-5 rounded-[20px] border-2 border-[#0A5C46] bg-[#EEF8D3] px-[18px] py-4 text-[#1A2B24]"
    >
      {callout.title && (
        <p className="text-xs font-extrabold text-[#0A5C46] mb-1.5 font-ui tracking-tight">
          {callout.title}
        </p>
      )}
      <p className={`${textSizeClass} font-serif text-[#1A2B24]`}>
        <TappableText
          text={callout.text}
          onWordTap={onWordTap}
          selectedWord={selectedWord}
          savedWords={savedWords}
        />
      </p>
      {banglaText && (
        <div className="mt-3 pt-2.5 border-t border-[#0A5C46]/15">
          <span className="text-[10px] font-bold text-[#0A5C46] uppercase tracking-wider block mb-0.5 font-ui">
            বাংলা অনুবাদ
          </span>
          <p className="bn text-sm leading-relaxed text-[#1A2B24]">{banglaText}</p>
        </div>
      )}
    </aside>
  )
}
