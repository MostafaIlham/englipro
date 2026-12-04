import { useState } from 'react'
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  Newspaper,
  Quote,
  StickyNote,
  Trash2,
  Volume2,
  X,
} from 'lucide-react'
import type { DictionaryWord, UserWord } from '../../types'
import type { WordOriginType } from '../../lib/wordRevisionRpc'

export interface WordOriginEntry {
  id: string
  word_id: string
  origin_type: WordOriginType
  origin_id: string
  origin_title: string
  publication: string | null
  context_sentence: string | null
  created_at: string
}

export interface VaultSavedWordItem extends Omit<UserWord, 'word'> {
  word: DictionaryWord | null
  origins: WordOriginEntry[]
}

export interface WordVaultCardProps {
  item: VaultSavedWordItem
  todayDhaka: string
  contextSentence: string | null
  removing: boolean
  onPlayAudio: (text: string) => void
  onSaveNote: (item: VaultSavedWordItem, cleanNote: string | null) => Promise<void>
  onRemoveWord: (item: VaultSavedWordItem) => Promise<void>
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d)
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function renderHighlightedQuote(sentence: string, word: string) {
  const clean = word.trim()
  if (!clean) return sentence
  const regex = new RegExp(`(\\b${escapeRegExp(clean)}\\b)`, 'gi')
  const parts = sentence.split(regex)
  if (parts.length <= 1) return sentence

  return parts.map((part, idx) =>
    part.toLowerCase() === clean.toLowerCase() ? (
      <mark
        key={`${part}-${idx}`}
        className="bg-leaf-soft text-brand-900 font-semibold px-1 rounded"
      >
        {part}
      </mark>
    ) : (
      <span key={`${part}-${idx}`}>{part}</span>
    ),
  )
}

function formatDueBadge(nextReview: string | null | undefined, todayDhaka: string): {
  label: string
  isDue: boolean
} {
  if (!nextReview) {
    return { label: 'নির্ধারিত নয়', isDue: false }
  }
  if (nextReview <= todayDhaka) {
    return { label: 'আজ বাকি', isDue: true }
  }
  const parsed = new Date(`${nextReview}T00:00:00+06:00`)
  if (Number.isNaN(parsed.getTime())) {
    return { label: nextReview, isDue: false }
  }
  const formatted = parsed.toLocaleDateString('bn-BD', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Dhaka',
  })
  return { label: `পরবর্তী: ${formatted}`, isDue: false }
}

interface SourceBadgeEntry {
  key: string
  type: WordOriginType
  label: string
}

function buildSourceBadges(item: VaultSavedWordItem): SourceBadgeEntry[] {
  const seen = new Set<string>()
  const badges: SourceBadgeEntry[] = []

  for (const origin of item.origins) {
    const label =
      origin.origin_type === 'newspaper'
        ? origin.publication?.trim() || origin.origin_title.trim()
        : origin.origin_title.trim()
    if (!label) continue
    const dedupeKey = `${origin.origin_type}:${label.toLowerCase()}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    badges.push({
      key: dedupeKey,
      type: origin.origin_type,
      label,
    })
  }

  if (badges.length === 0 && item.source_title?.trim()) {
    badges.push({
      key: `legacy:${item.source_title}`,
      type: item.source_type === 'book' ? 'book' : 'newspaper',
      label: item.source_title.trim(),
    })
  }

  return badges
}

export default function WordVaultCard({
  item,
  todayDhaka,
  contextSentence,
  removing,
  onPlayAudio,
  onSaveNote,
  onRemoveWord,
}: WordVaultCardProps) {
  const [editingNote, setEditingNote] = useState(false)
  const [noteDraft, setNoteDraft] = useState(item.note || '')
  const [savingNote, setSavingNote] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)

  const w = item.word
  if (!w) return null

  const dueInfo = formatDueBadge(item.next_review, todayDhaka)
  const sourceBadges = buildSourceBadges(item)

  const handleSaveNoteSubmit = async () => {
    setSavingNote(true)
    try {
      await onSaveNote(item, noteDraft.trim() || null)
      setEditingNote(false)
    } finally {
      setSavingNote(false)
    }
  }

  return (
    <article className="bg-surface border border-ink/10 rounded-card card-elevated p-4 sm:p-5 space-y-3">
      {/* Top Row: Word, Phonetic, Audio, Safe Unsave */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-serif text-xl font-bold text-ink tracking-tight">
              {w.word}
            </h3>
            <button
              type="button"
              onClick={() => onPlayAudio(w.word)}
              title="উচ্চারণ শুনুন"
              aria-label="উচ্চারণ শুনুন"
              className="p-1.5 rounded-lg bg-brand-50 text-brand hover:bg-brand-100 transition-colors press"
            >
              <Volume2 size={15} />
            </button>
            {w.phonetic && (
              <span className="text-xs text-ink-3">{w.phonetic}</span>
            )}
          </div>

          {/* POS, Box, Due indicator & Origin badges */}
          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
            {w.part_of_speech && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-brand-50 text-brand border border-brand/20">
                {w.part_of_speech}
              </span>
            )}

            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-surface-2 text-ink-2 tabular-nums">
              Box {toBnDigits(item.leitner_box)}
            </span>

            <span
              className={`text-xs font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                dueInfo.isDue
                  ? 'bg-gold-soft text-gold-ink border border-gold/25'
                  : 'bg-surface-2 text-ink-3'
              }`}
            >
              {dueInfo.label}
            </span>

            {sourceBadges.map((badge) => (
              <span
                key={badge.key}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-gold-soft/80 text-gold-ink"
              >
                {badge.type === 'book' ? (
                  <BookOpen size={11} className="shrink-0" />
                ) : (
                  <Newspaper size={11} className="shrink-0" />
                )}
                <span className="max-w-[170px] truncate">{badge.label}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Multi-source safe Remove CTA */}
        <div className="shrink-0">
          {confirmRemove ? (
            <div className="flex items-center gap-1 bg-terra-soft border border-terra/25 rounded-xl p-1">
              <button
                type="button"
                onClick={() => void onRemoveWord(item)}
                disabled={removing}
                className="text-xs font-bold text-white bg-terra hover:opacity-90 px-2.5 py-1 rounded-lg transition-colors press disabled:opacity-60"
              >
                {removing ? '...' : 'নিশ্চিত'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmRemove(false)}
                className="p-1 text-ink-2 hover:text-ink"
                title="বাতিল"
                aria-label="বাতিল"
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmRemove(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-ink-3 hover:text-terra hover:bg-terra-soft transition-colors press"
              title="তালিকা থেকে সরান"
            >
              <Trash2 size={14} />
              <span>সরান</span>
            </button>
          )}
        </div>
      </div>

      {/* Bold Bangla Meaning */}
      <div className="p-3 rounded-2xl bg-brand-50 border border-brand/20">
        <p className="font-bold text-base text-ink leading-relaxed">
          {w.bangla_meaning}
        </p>
      </div>

      {/* Separate Context Sentence ("যে বাক্যে পেয়েছেন") */}
      {contextSentence && (
        <div className="border-l-[3px] border-brand pl-3 py-1 space-y-0.5">
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
            <Quote size={11} />
            <span>যে বাক্যে পেয়েছেন</span>
          </span>
          <p className="font-serif text-sm text-ink-2 italic leading-relaxed">
            &ldquo;{renderHighlightedQuote(contextSentence, w.word)}&rdquo;
          </p>
        </div>
      )}

      {/* Editable Personal Note */}
      {editingNote ? (
        <div className="space-y-2 p-3 rounded-2xl bg-gold-soft/70 border border-gold/25">
          <label className="text-xs font-bold text-gold-ink flex items-center gap-1">
            <StickyNote size={12} />
            <span>ব্যক্তিগত নোট (Personal Note)</span>
          </label>
          <textarea
            rows={2}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder="মনে রাখার জন্য নিজের মতো নোট লিখুন..."
            className="w-full p-2.5 rounded-xl border border-gold/30 bg-surface text-xs text-ink focus:outline-none focus:border-brand"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setNoteDraft(item.note || '')
                setEditingNote(false)
              }}
              className="text-xs font-semibold text-ink-2 hover:text-ink px-3 py-1.5 rounded-lg"
            >
              বাতিল
            </button>
            <button
              type="button"
              onClick={() => void handleSaveNoteSubmit()}
              disabled={savingNote}
              className="text-xs font-bold text-white bg-brand hover:bg-brand-800 px-3 py-1.5 rounded-lg flex items-center gap-1 transition-colors press disabled:opacity-60"
            >
              <Check size={13} />
              <span>{savingNote ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
            </button>
          </div>
        </div>
      ) : item.note ? (
        <div className="p-3 rounded-2xl bg-gold-soft/70 border border-gold/25 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <StickyNote size={14} className="text-gold-ink shrink-0 mt-0.5" />
            <p className="text-xs text-ink leading-relaxed break-words">
              {item.note}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setNoteDraft(item.note || '')
              setEditingNote(true)
            }}
            title="নোট সম্পাদনা করুন"
            aria-label="নোট সম্পাদনা করুন"
            className="p-1 text-gold-ink hover:bg-gold/15 rounded-lg shrink-0"
          >
            <Edit3 size={13} />
          </button>
        </div>
      ) : null}

      {/* Expandable Example & Synonyms */}
      {expanded && (
        <div className="pt-2 border-t border-ink/10 space-y-2.5 animate-fade-in">
          {w.example_en && (
            <div className="space-y-1">
              <p className="text-xs font-bold text-ink-3 uppercase tracking-wider">
                Example:
              </p>
              <p className="font-serif text-sm text-ink-2 italic border-l-2 border-brand pl-3">
                &ldquo;{w.example_en}&rdquo;
              </p>
              {w.example_bn && (
                <p className="text-xs text-ink-3 pl-3">{w.example_bn}</p>
              )}
            </div>
          )}

          {w.synonyms && w.synonyms.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold text-ink-3">Synonyms:</span>
              {w.synonyms.map((s) => (
                <span
                  key={s}
                  className="text-xs px-2 py-0.5 rounded-full bg-surface-2 text-ink-2 font-medium"
                >
                  {s}
                </span>
              ))}
            </div>
          )}

          {w.antonyms && w.antonyms.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold text-ink-3">Antonyms:</span>
              {w.antonyms.map((a) => (
                <span
                  key={a}
                  className="text-xs px-2 py-0.5 rounded-full bg-surface-2 text-ink-3 font-medium"
                >
                  {a}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Bottom Action Footer */}
      <div className="flex items-center justify-between pt-2 border-t border-ink/10 text-xs">
        <div className="flex items-center gap-3">
          {!editingNote && !item.note && (
            <button
              type="button"
              onClick={() => {
                setNoteDraft('')
                setEditingNote(true)
              }}
              className="text-ink-2 hover:text-brand font-semibold flex items-center gap-1 transition-colors press"
            >
              <Edit3 size={12} />
              <span>নোট যোগ করুন</span>
            </button>
          )}
          {item.saved_at && (
            <span className="text-xs text-ink-3">
              সেভ:{' '}
              {new Date(item.saved_at).toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'short',
              })}
            </span>
          )}
        </div>

        {(w.example_en || (w.synonyms && w.synonyms.length > 0)) && (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="text-brand font-bold flex items-center gap-1 hover:underline"
          >
            <span>{expanded ? 'কম দেখুন' : 'উদাহরণ ও সমার্থক'}</span>
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        )}
      </div>
    </article>
  )
}
