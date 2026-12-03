import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  Search,
  Volume2,
  BookMarked,
  Trash2,
  Edit3,
  Check,
  X,
  ArrowUpDown,
  Loader2,
  LogIn,
  BookOpen,
  Newspaper,
  StickyNote,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  CheckSquare,
  Quote,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useDailySummary } from '../../hooks/useDailySummary'
import type { UserWord, DictionaryWord } from '../../types'
import Logo from '../../components/Logo'

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d)
}

type DifficultyFilter = 'all' | 'basic' | 'bcs' | 'advanced'
type SortOption = 'newest' | 'oldest' | 'az'

interface RawJoinedUserWord extends Omit<UserWord, 'word'> {
  word: DictionaryWord | DictionaryWord[] | null
}

interface JoinedUserWord extends Omit<UserWord, 'word'> {
  word: DictionaryWord | null
}

function DifficultyBadge({ difficulty }: { difficulty?: string | null }) {
  if (!difficulty) return null
  if (difficulty === 'basic') return <span className="badge-easy">Basic</span>
  if (difficulty === 'bcs') return <span className="badge-bcs">BCS</span>
  if (difficulty === 'advanced') return <span className="badge-advanced">Advanced</span>
  return null
}

export default function MyWords() {
  const { user, loading: authLoading } = useAuth()
  const { dueReviewsCount, loading: summaryLoading } = useDailySummary()

  const [words, setWords] = useState<JoinedUserWord[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyFilter>('all')
  const [sourceFilter, setSourceFilter] = useState<string>('all')
  const [sortBy, setSortBy] = useState<SortOption>('newest')

  // Inline note editing state
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [noteDraft, setNoteDraft] = useState('')
  const [savingNote, setSavingNote] = useState(false)

  // Expanded details state (for example sentences & synonyms)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())

  // Inline remove confirmation state
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null)
  const [removingId, setRemovingId] = useState<string | null>(null)

  useEffect(() => {
    if (authLoading || !user) return
    const targetUserId = user.id

    async function fetchSavedWords() {
      setLoading(true)
      try {
        const { data, error } = await supabase
          .from('user_words')
          .select(`
            id,
            user_id,
            word_id,
            source,
            source_title,
            source_type,
            context_sentence,
            is_saved,
            note,
            saved_at,
            assigned_date,
            is_seen,
            leitner_box,
            next_review,
            last_reviewed,
            created_at,
            word:dictionary(*)
          `)
          .eq('user_id', targetUserId)
          .eq('is_saved', true)
          .order('saved_at', { ascending: false, nullsFirst: false })

        if (error) throw error
        if (data) {
          const normalized: JoinedUserWord[] = (data as RawJoinedUserWord[]).map((row) => ({
            ...row,
            word: Array.isArray(row.word) ? row.word[0] || null : row.word,
          }))
          setWords(normalized.filter((w) => w.word !== null))
        }
      } catch (err) {
        console.error('Error fetching saved words:', err)
      } finally {
        setLoading(false)
      }
    }

    void fetchSavedWords()
  }, [user, authLoading])

  const playAudio = (text: string) => {
    if ('speechSynthesis' in window && text) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'en-US'
      utterance.rate = 0.9
      window.speechSynthesis.speak(utterance)
    }
  }

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const startEditNote = (item: JoinedUserWord) => {
    setEditingNoteId(item.id)
    setNoteDraft(item.note || '')
  }

  const saveNote = async (item: JoinedUserWord) => {
    if (!user) return
    setSavingNote(true)
    try {
      const cleanNote = noteDraft.trim() || null
      const { error } = await supabase
        .from('user_words')
        .update({ note: cleanNote })
        .eq('id', item.id)
        .eq('user_id', user.id)

      if (error) throw error

      setWords((prev) =>
        prev.map((w) => (w.id === item.id ? { ...w, note: cleanNote } : w)),
      )
      setEditingNoteId(null)
    } catch (err) {
      console.error('Error saving note:', err)
    } finally {
      setSavingNote(false)
    }
  }

  const handleRemoveWord = async (item: JoinedUserWord) => {
    if (!user) return
    setRemovingId(item.id)
    try {
      const { error } = await supabase
        .from('user_words')
        .update({ is_saved: false })
        .eq('id', item.id)
        .eq('user_id', user.id)

      if (error) throw error

      setWords((prev) => prev.filter((w) => w.id !== item.id))
      setConfirmRemoveId(null)
    } catch (err) {
      console.error('Error removing word:', err)
    } finally {
      setRemovingId(null)
    }
  }

  const sourceOptions = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of words) {
      const title = item.source_title?.trim()
      if (!title) continue
      counts.set(title, (counts.get(title) ?? 0) + 1)
    }
    return Array.from(counts.entries()).map(([title, count]) => ({ title, count }))
  }, [words])

  const filteredAndSorted = useMemo(() => {
    const activeSourceFilter =
      sourceFilter === 'all' || sourceOptions.some((o) => o.title === sourceFilter)
        ? sourceFilter
        : 'all'

    const filtered = words.filter((item) => {
      if (!item.word) return false

      if (difficultyFilter !== 'all' && item.word.difficulty !== difficultyFilter) {
        return false
      }

      if (
        activeSourceFilter !== 'all' &&
        (item.source_title?.trim() || '') !== activeSourceFilter
      ) {
        return false
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchWord = item.word.word.toLowerCase().includes(q)
        const matchMeaning = item.word.bangla_meaning.toLowerCase().includes(q)
        const matchNote = item.note?.toLowerCase().includes(q)
        const matchSource = item.source_title?.toLowerCase().includes(q)
        const matchContext = item.context_sentence?.toLowerCase().includes(q)
        if (
          !matchWord &&
          !matchMeaning &&
          !matchNote &&
          !matchSource &&
          !matchContext
        ) {
          return false
        }
      }

      return true
    })

    return [...filtered].sort((a, b) => {
      if (sortBy === 'az') {
        return (a.word?.word || '').localeCompare(b.word?.word || '')
      }
      const dateA = new Date(a.saved_at || a.created_at).getTime()
      const dateB = new Date(b.saved_at || b.created_at).getTime()
      return sortBy === 'oldest' ? dateA - dateB : dateB - dateA
    })
  }, [words, difficultyFilter, sourceFilter, sourceOptions, searchQuery, sortBy])

  // ── Not Logged In State ─────────────────────────────────────────────
  if (!authLoading && !user) {
    return (
      <div className="min-h-screen bg-paper">
        <div className="max-w-xl mx-auto px-4 py-5 space-y-6 animate-fade-in">
          <header className="md:hidden flex items-center justify-between pb-3 border-b border-ink/10">
            <Logo className="h-9 w-auto" />
          </header>

          <div className="bg-surface border border-ink/10 rounded-card card-elevated text-center py-10 px-5 space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-brand-50 border border-brand/20 text-brand flex items-center justify-center mx-auto">
              <BookMarked size={28} />
            </div>
            <h1 className="font-serif text-2xl font-bold text-ink">
              আমার শব্দভাণ্ডার (My Words)
            </h1>
            <p className="text-sm text-ink-2 max-w-sm mx-auto leading-relaxed">
              আপনার সংরক্ষিত শব্দ, ব্যক্তিগত নোট এবং অনুশীলনের অগ্রগতি দেখতে অনুগ্রহ করে লগইন করুন।
            </p>
            <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
              <Link to="/login" className="btn-primary text-sm py-2.5 px-6">
                <LogIn size={16} />
                <span>লগইন করুন (Sign In)</span>
              </Link>
              <Link to="/articles" className="btn-secondary text-sm py-2.5 px-4">
                <span>পত্রিকা ও বই পড়ুন</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-paper">
      <div className="max-w-xl mx-auto px-4 pt-5 pb-28 space-y-5 animate-fade-in">
        {/* ── Top Header ──────────────────────────────────────────────── */}
        <header className="md:hidden flex items-center justify-between pb-3 border-b border-ink/10">
          <Logo className="h-9 w-auto" />
          <span className="text-xs font-bold px-3 py-1 rounded-full bg-brand-50 text-brand border border-brand/20 flex items-center gap-1.5 tabular-nums">
            <BookMarked size={13} />
            <span>{words.length}টি সংরক্ষিত শব্দ</span>
          </span>
        </header>

        {/* ── Page Title + Ecosystem Quick Navigation Bar ─────────────── */}
        <div className="space-y-3">
          <div>
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-ink tracking-tight">
              আমার শব্দভাণ্ডার (My Words)
            </h1>
            <p className="text-xs text-ink-2 mt-1">
              বই, পত্রিকা ও পাঠাগার থেকে সেভ করা শব্দ সরাসরি রিভিশনে যুক্ত হয়।
            </p>
          </div>

          <nav
            aria-label="শব্দভাণ্ডার বিভাগ"
            className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none"
          >
            <span className="px-3.5 py-1.5 rounded-full text-xs font-bold bg-brand text-white shadow-e1 shrink-0">
              সংরক্ষিত
            </span>
            <Link
              to="/daily-words"
              className="press px-3.5 py-1.5 rounded-full text-xs font-semibold bg-surface border border-ink/10 text-ink-2 hover:border-brand/40 hover:text-brand shrink-0"
            >
              দৈনিক শব্দ
            </Link>
            <Link
              to="/ielts?view=all"
              className="press px-3.5 py-1.5 rounded-full text-xs font-semibold bg-surface border border-ink/10 text-ink-2 hover:border-brand/40 hover:text-brand shrink-0"
            >
              IELTS A–Z
            </Link>
            <Link
              to="/barrons-800?view=all"
              className="press px-3.5 py-1.5 rounded-full text-xs font-semibold bg-surface border border-ink/10 text-ink-2 hover:border-brand/40 hover:text-brand shrink-0"
            >
              Barron&apos;s 800
            </Link>
          </nav>
        </div>

        {/* ── Prominent 1-Tap Revision Status Card ────────────────────── */}
        {!summaryLoading && user && (
          sourceFilter !== 'all' ? (
            <div className="bg-brand-50 border border-brand/20 rounded-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-ink">
                  &ldquo;{sourceFilter}&rdquo; থেকে শব্দ রিভিশন ({toBnDigits(filteredAndSorted.length)}টি)
                </p>
                <p className="text-xs text-ink-2 mt-0.5">
                  এই উৎসের শব্দগুলো ফ্ল্যাশকার্ডে ঝালিয়ে নিন
                </p>
              </div>
              <Link
                to={`/daily-words?tab=review&source=${encodeURIComponent(sourceFilter)}`}
                className="press shrink-0 bg-brand text-white rounded-full px-4 py-2 text-xs font-bold text-center shadow-e1"
              >
                এই উৎসের রিভিশন করুন →
              </Link>
            </div>
          ) : dueReviewsCount > 0 ? (
            <div className="bg-gold-soft border border-gold/30 rounded-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-bold text-gold-ink">
                  আজ {toBnDigits(dueReviewsCount)}টি শব্দ রিভিশন বাকি
                </p>
                <p className="text-xs text-gold-ink/85 mt-0.5">
                  বই, পত্রিকা ও দৈনিক সেট থেকে জমে থাকা সব শব্দ একসাথে ফ্ল্যাশকার্ডে ঝালিয়ে নিন
                </p>
              </div>
              <Link
                to="/daily-words?tab=review"
                className="press shrink-0 bg-brand text-white rounded-full px-4 py-2 text-xs font-bold text-center shadow-e1"
              >
                রিভিশন শুরু করুন →
              </Link>
            </div>
          ) : (
            <div className="bg-leaf-soft/70 border border-brand/15 rounded-card px-4 py-3 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-brand-900">
                আজকের সব রিভিশন সম্পন্ন ✓
              </span>
              <Link
                to="/daily-words"
                className="text-xs font-bold text-brand hover:underline shrink-0"
              >
                দৈনিক সেট দেখুন →
              </Link>
            </div>
          )
        )}

        {/* ── Action Bar (Revision & Quiz Links) ─────────────────────── */}
        {!loading && user && filteredAndSorted.length > 0 && (
          <div className="grid grid-cols-2 gap-2.5">
            <Link
              to="/daily-words?tab=review"
              className="press py-2.5 px-3.5 rounded-xl bg-brand text-white text-xs font-bold shadow-e1 flex items-center justify-center gap-1.5"
            >
              <RotateCcw size={14} />
              <span>রিভিশন শুরু করুন</span>
            </Link>
            <Link
              to="/quiz"
              className="press py-2.5 px-3.5 rounded-xl bg-leaf-soft border border-brand/25 text-brand-900 text-xs font-bold shadow-e1 flex items-center justify-center gap-1.5"
            >
              <CheckSquare size={14} />
              <span>সংরক্ষিত শব্দে কুইজ</span>
            </Link>
          </div>
        )}

        {/* ── Search, Difficulty, Source Chips & Sort ────────────────── */}
        <div className="space-y-3">
          {/* Search Input */}
          <div className="relative">
            <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="শব্দ, বাংলা অর্থ, উৎস বা নোট দিয়ে খুঁজুন..."
              className="w-full pl-10 pr-16 py-2.5 rounded-2xl border border-ink/15 bg-surface text-sm text-ink placeholder:text-ink-3 focus:outline-none focus:border-brand shadow-e1"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-ink-3 hover:text-ink"
              >
                মুছুন
              </button>
            )}
          </div>

          {/* Difficulty Chips */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
            {(
              [
                { id: 'all', label: 'সবগুলো' },
                { id: 'basic', label: 'Basic' },
                { id: 'bcs', label: 'BCS' },
                { id: 'advanced', label: 'Advanced' },
              ] as { id: DifficultyFilter; label: string }[]
            ).map((chip) => {
              const active = difficultyFilter === chip.id
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setDifficultyFilter(chip.id)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-all border press ${
                    active
                      ? 'bg-brand text-white border-brand shadow-e1'
                      : 'bg-surface text-ink-2 border-ink/15 hover:border-brand/40'
                  }`}
                >
                  {chip.label}
                </button>
              )
            })}
          </div>

          {/* Dynamic Source Filter Chips (Books, Newspapers, Future Content) */}
          {sourceOptions.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-ink-3 block">
                উৎস অনুযায়ী (Source)
              </span>
              <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                <button
                  type="button"
                  onClick={() => setSourceFilter('all')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-all border press ${
                    sourceFilter === 'all'
                      ? 'bg-brand text-white border-brand shadow-e1'
                      : 'bg-surface text-ink-2 border-ink/15 hover:border-brand/40'
                  }`}
                >
                  সব উৎস ({words.length})
                </button>
                {sourceOptions.map((opt) => {
                  const active = sourceFilter === opt.title
                  return (
                    <button
                      key={opt.title}
                      type="button"
                      onClick={() => setSourceFilter(opt.title)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-all border press ${
                        active
                          ? 'bg-brand text-white border-brand shadow-e1'
                          : 'bg-surface text-ink-2 border-ink/15 hover:border-brand/40'
                      }`}
                    >
                      {opt.title} ({opt.count})
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Sort & Count Row */}
          <div className="flex items-center justify-between text-xs text-ink-3">
            <div className="flex items-center gap-1.5 font-medium">
              <ArrowUpDown size={13} className="text-brand" />
              <span>সাজান:</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="bg-surface border border-ink/15 rounded-lg px-2 py-1 text-xs text-ink font-semibold focus:outline-none focus:border-brand"
              >
                <option value="newest">নতুন আগে (Newest)</option>
                <option value="oldest">পুরনো আগে (Oldest)</option>
                <option value="az">বর্ণানুক্রমিক (A → Z)</option>
              </select>
            </div>

            <span className="font-semibold text-ink-2 tabular-nums">
              {filteredAndSorted.length}টি শব্দ
            </span>
          </div>
        </div>

        {/* ── Content List ────────────────────────────────────────────── */}
        {loading ? (
          <div className="py-16 text-center">
            <Loader2 size={32} className="animate-spin text-brand mx-auto mb-2" />
            <p className="text-xs text-ink-3">আপনার সংরক্ষিত শব্দ লোড হচ্ছে...</p>
          </div>
        ) : words.length === 0 ? (
          <div className="bg-surface border border-ink/10 rounded-card card-elevated text-center py-10 px-5 space-y-3">
            <BookOpen size={34} className="text-brand mx-auto opacity-80" />
            <h2 className="font-serif text-xl font-bold text-ink">
              এখনো কোনো শব্দ সেভ করা হয়নি
            </h2>
            <p className="text-xs text-ink-2 max-w-xs mx-auto leading-relaxed">
              বই, পত্রিকা বা গল্প পড়ার সময় যেকোনো শব্দের ওপর ট্যাপ করে{' '}
              <strong>&quot;Save Word&quot;</strong> বাটনে ক্লিক করলে এখানে জমা হবে।
            </p>
            <div className="pt-2">
              <Link to="/articles" className="btn-primary inline-flex text-xs py-2.5 px-5">
                <span>পাঠাগারে যান ও পড়া শুরু করুন</span>
              </Link>
            </div>
          </div>
        ) : filteredAndSorted.length === 0 ? (
          <div className="bg-surface border border-ink/10 rounded-card card-elevated text-center py-10 px-5 space-y-3">
            <p className="text-sm font-bold text-ink">কোনো শব্দ খুঁজে পাওয়া যায়নি</p>
            <p className="text-xs text-ink-3">অন্য কীওয়ার্ড বা ফিল্টার দিয়ে চেষ্টা করুন।</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('')
                setDifficultyFilter('all')
                setSourceFilter('all')
              }}
              className="btn-secondary text-xs py-2 px-4 mx-auto"
            >
              ফিল্টার রিসেট করুন
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            {filteredAndSorted.map((item) => {
              const w = item.word!
              const isExpanded = expandedIds.has(item.id)
              const isEditingNote = editingNoteId === item.id
              const isConfirmingRemove = confirmRemoveId === item.id

              return (
                <div
                  key={item.id}
                  className="bg-surface border border-ink/10 rounded-card card-elevated p-4 sm:p-5 space-y-3"
                >
                  {/* Top row: Word, phonetic, TTS, badges */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="font-serif text-2xl font-bold text-ink tracking-tight">
                          {w.word}
                        </h2>
                        <button
                          type="button"
                          onClick={() => playAudio(w.word)}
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

                      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                        {w.part_of_speech && (
                          <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-brand-50 text-brand border border-brand/20">
                            {w.part_of_speech}
                          </span>
                        )}
                        <DifficultyBadge difficulty={w.difficulty} />
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-surface-2 text-ink-2 tabular-nums">
                          Box {item.leitner_box}
                        </span>
                        {item.source_title && (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-gold-soft text-gold-ink">
                            {item.source_type === 'book' ? (
                              <BookOpen size={11} />
                            ) : (
                              <Newspaper size={11} />
                            )}
                            <span className="max-w-[180px] truncate">{item.source_title}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Delete / Confirm Delete */}
                    <div className="shrink-0">
                      {isConfirmingRemove ? (
                        <div className="flex items-center gap-1 bg-terra-soft border border-terra/25 rounded-xl p-1">
                          <button
                            type="button"
                            onClick={() => void handleRemoveWord(item)}
                            disabled={removingId === item.id}
                            className="text-xs font-bold text-white bg-terra hover:opacity-90 px-2.5 py-1 rounded-lg transition-colors"
                          >
                            {removingId === item.id ? '...' : 'মুছুন'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveId(null)}
                            className="p-1 text-ink-2 hover:text-ink"
                            title="বাতিল"
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveId(item.id)}
                          title="তালিকা থেকে সরান"
                          className="p-2 rounded-xl text-ink-3 hover:text-terra hover:bg-terra-soft transition-colors"
                        >
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Bangla Meaning */}
                  <div className="p-3 rounded-2xl bg-brand-50 border border-brand/20">
                    <p className="font-semibold text-base text-ink leading-relaxed">
                      {w.bangla_meaning}
                    </p>
                  </div>

                  {/* Context Sentence ("যে বাক্যে পেয়েছেন") — strictly separate from Personal Note */}
                  {item.context_sentence && (
                    <div className="border-l-[3px] border-brand pl-3 py-1 space-y-0.5">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
                        <Quote size={11} />
                        <span>যে বাক্যে পেয়েছেন</span>
                      </span>
                      <p className="font-serif text-sm text-ink-2 italic leading-relaxed">
                        &ldquo;{item.context_sentence}&rdquo;
                      </p>
                    </div>
                  )}

                  {/* Personal Note Display or Editor */}
                  {isEditingNote ? (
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
                          onClick={() => setEditingNoteId(null)}
                          className="text-xs font-semibold text-ink-2 hover:text-ink px-3 py-1.5 rounded-lg"
                        >
                          বাতিল
                        </button>
                        <button
                          type="button"
                          onClick={() => void saveNote(item)}
                          disabled={savingNote}
                          className="text-xs font-bold text-white bg-brand hover:bg-brand-800 px-3 py-1.5 rounded-lg flex items-center gap-1 transition-colors"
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
                        onClick={() => startEditNote(item)}
                        title="নোট সম্পাদনা করুন"
                        className="p-1 text-gold-ink hover:bg-gold/15 rounded-lg shrink-0"
                      >
                        <Edit3 size={13} />
                      </button>
                    </div>
                  ) : null}

                  {/* Expandable Example & Synonyms */}
                  {isExpanded && (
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
                      {!isEditingNote && !item.note && (
                        <button
                          type="button"
                          onClick={() => startEditNote(item)}
                          className="text-ink-2 hover:text-brand font-semibold flex items-center gap-1 transition-colors"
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
                        onClick={() => toggleExpand(item.id)}
                        className="text-brand font-bold flex items-center gap-1 hover:underline"
                      >
                        <span>{isExpanded ? 'কম দেখুন' : 'উদাহরণ ও সমার্থক'}</span>
                        {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
