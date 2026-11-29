import { Info, Lightbulb, Sparkles, BookmarkCheck, AlertTriangle, Quote } from 'lucide-react'
import TappableText from './TappableText'
import type { CalloutKind, ParsedCallout } from '../lib/bookCallouts'
import type { PhraseEntry } from '../lib/phraseTagger'

interface BookCalloutBoxProps {
  callout: ParsedCallout
  theme: 'light' | 'sepia' | 'dark'
  textSizeClass: string
  onWordTap: (word: string, contextSentence?: string, matchedPhrase?: PhraseEntry | null) => void
  selectedWord?: string | null
  savedWords?: Set<string>
  banglaText?: string
}

interface CalloutThemeStyles {
  container: string
  badge: string
  body: string
  attribution: string
}

const ICONS: Record<CalloutKind, typeof Info> = {
  note: Info,
  tip: Lightbulb,
  summary: Sparkles,
  important: BookmarkCheck,
  warning: AlertTriangle,
  quote: Quote,
}

function getCalloutStyles(kind: CalloutKind, theme: 'light' | 'sepia' | 'dark'): CalloutThemeStyles {
  if (theme === 'dark') {
    const darkMap: Record<CalloutKind, CalloutThemeStyles> = {
      note: {
        container: 'bg-[#1B2724] border-[#2C463E] border-l-4 border-l-teal-400',
        badge: 'text-teal-300',
        body: 'text-slate-100',
        attribution: 'text-slate-400',
      },
      tip: {
        container: 'bg-[#1B291E] border-[#2C4A33] border-l-4 border-l-[#DCF69A]',
        badge: 'text-[#DCF69A]',
        body: 'text-slate-100',
        attribution: 'text-slate-400',
      },
      summary: {
        container: 'bg-[#262318] border-[#4A4024] border-l-4 border-l-amber-400',
        badge: 'text-amber-300',
        body: 'text-slate-100',
        attribution: 'text-slate-400',
      },
      important: {
        container: 'bg-[#192A23] border-[#2B5242] border-l-4 border-l-emerald-400',
        badge: 'text-emerald-300',
        body: 'text-slate-100',
        attribution: 'text-slate-400',
      },
      warning: {
        container: 'bg-[#2B1D1D] border-[#543030] border-l-4 border-l-rose-400',
        badge: 'text-rose-300',
        body: 'text-slate-100',
        attribution: 'text-slate-400',
      },
      quote: {
        container: 'bg-[#1C2320] border-[#2C3732] border-l-4 border-l-emerald-500/80',
        badge: 'text-emerald-300/90',
        body: 'text-slate-100 italic',
        attribution: 'text-slate-400',
      },
    }
    return darkMap[kind]
  }

  if (theme === 'sepia') {
    const sepiaMap: Record<CalloutKind, CalloutThemeStyles> = {
      note: {
        container: 'bg-[#ECE2CA] border-[#D8CBAF] border-l-4 border-l-[#0D6B57]',
        badge: 'text-[#0D6B57]',
        body: 'text-[#2B2118]',
        attribution: 'text-[#6A5A49]',
      },
      tip: {
        container: 'bg-[#E9E4C5] border-[#D3CCA3] border-l-4 border-l-[#3E6B1E]',
        badge: 'text-[#3E6B1E]',
        body: 'text-[#2B2118]',
        attribution: 'text-[#6A5A49]',
      },
      summary: {
        container: 'bg-[#EFE0BD] border-[#D8C18D] border-l-4 border-l-amber-700',
        badge: 'text-amber-800',
        body: 'text-[#2B2118]',
        attribution: 'text-[#6A5A49]',
      },
      important: {
        container: 'bg-[#E7E3CC] border-[#C9C29F] border-l-4 border-l-[#08543F]',
        badge: 'text-[#08543F]',
        body: 'text-[#2B2118]',
        attribution: 'text-[#6A5A49]',
      },
      warning: {
        container: 'bg-[#F0DDD3] border-[#DBB6A5] border-l-4 border-l-rose-700',
        badge: 'text-rose-800',
        body: 'text-[#2B2118]',
        attribution: 'text-[#6A5A49]',
      },
      quote: {
        container: 'bg-[#EDE3CB] border-[#D8CCB1] border-l-4 border-l-[#08543F]',
        badge: 'text-[#08543F]',
        body: 'text-[#2B2118] italic',
        attribution: 'text-[#6A5A49]',
      },
    }
    return sepiaMap[kind]
  }

  const lightMap: Record<CalloutKind, CalloutThemeStyles> = {
    note: {
      container: 'bg-[#F1F8F6] border-[#D6EAE3] border-l-4 border-l-[#0D6B57]',
      badge: 'text-[#0D6B57]',
      body: 'text-[#1A2B24]',
      attribution: 'text-slate-500',
    },
    tip: {
      container: 'bg-[#F5FAE8] border-[#DCECA9] border-l-4 border-l-[#4F7D18]',
      badge: 'text-[#3D6410]',
      body: 'text-[#1A2B24]',
      attribution: 'text-slate-500',
    },
    summary: {
      container: 'bg-[#FFF9EC] border-[#F0DFB4] border-l-4 border-l-amber-600',
      badge: 'text-amber-800',
      body: 'text-[#1A2B24]',
      attribution: 'text-slate-500',
    },
    important: {
      container: 'bg-[#EFF6F3] border-[#CFE3DA] border-l-4 border-l-[#08543F]',
      badge: 'text-[#08543F]',
      body: 'text-[#1A2B24]',
      attribution: 'text-slate-500',
    },
    warning: {
      container: 'bg-[#FEF3F2] border-[#F6D0CD] border-l-4 border-l-rose-600',
      badge: 'text-rose-700',
      body: 'text-[#1A2B24]',
      attribution: 'text-slate-500',
    },
    quote: {
      container: 'bg-[#F6F4ED] border-[#E5DFD1] border-l-4 border-l-[#08543F]',
      badge: 'text-[#08543F]',
      body: 'text-[#1A2B24] italic',
      attribution: 'text-slate-500',
    },
  }
  return lightMap[kind]
}

export default function BookCalloutBox({
  callout,
  theme,
  textSizeClass,
  onWordTap,
  selectedWord,
  savedWords,
  banglaText,
}: BookCalloutBoxProps) {
  const Icon = ICONS[callout.kind]
  const styles = getCalloutStyles(callout.kind, theme)

  return (
    <aside
      className={`my-5 rounded-2xl border px-4 py-3.5 sm:px-5 sm:py-4 shadow-sm transition-colors ${styles.container}`}
      aria-label={callout.label}
    >
      <div className={`flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider mb-1.5 font-ui ${styles.badge}`}>
        <Icon size={14} className="shrink-0" />
        <span>{callout.label}</span>
      </div>
      <p className={`${textSizeClass} font-serif ${styles.body}`}>
        <TappableText
          text={callout.body}
          onWordTap={onWordTap}
          selectedWord={selectedWord}
          savedWords={savedWords}
        />
      </p>
      {callout.attribution && (
        <p className={`mt-2 text-xs font-semibold font-ui ${styles.attribution}`}>
          — {callout.attribution}
        </p>
      )}
      {banglaText && (
        <div className="mt-3 pt-2.5 border-t border-black/10 dark:border-white/10">
          <span className={`text-[10px] font-bold uppercase tracking-wider block mb-0.5 font-ui ${styles.badge}`}>
            বাংলা অনুবাদ
          </span>
          <p className="bn text-sm leading-relaxed opacity-90">{banglaText}</p>
        </div>
      )}
    </aside>
  )
}
