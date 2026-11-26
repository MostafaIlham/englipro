import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  Search, Volume2, BookMarked, Trash2, Edit3, Check, X,
  ArrowUpDown, Loader2, LogIn, BookOpen, StickyNote, ChevronDown, ChevronUp
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import type { UserWord, DictionaryWord } from '../../types'
import Logo from '../../components/Logo'

type DifficultyFilter = 'all' | 'basic' | 'bcs' | 'advanced'
type SortOption = 'newest' | 'oldest' | 'az'

interface JoinedUserWord extends Omit<UserWord, 'word'> {
  word: DictionaryWord | null
}

function DifficultyBadge({ difficulty }: { difficulty?: string | null }) {
  if (!difficulty) return null
  if (difficulty === 'basic')    return <span className="badge-easy">Basic</span>
  if (difficulty === 'bcs')      return <span className="badge-bcs">BCS</span>
  if (difficulty === 'advanced') return <span className="badge-advanced">Advanced</span>
  return null
}

export default function MyWords() {
  const { user, loading: authLoading } = useAuth()

  const [words, setWords] = useState<JoinedUserWord[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyFilter>('all')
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
    if (authLoading) return
    if (!user) {
      setLoading(false)
      return
    }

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
          .eq('user_id', user!.id)
          .eq('is_saved', true)
          .order('saved_at', { ascending: false, nullsFirst: false })

        if (error) throw error
        if (data) {
          // Handle Supabase returning object or single-element array for joined relation
          const normalized = data.map((row: any) => ({
            ...row,
            word: Array.isArray(row.word) ? row.word[0] || null : row.word,
          })) as JoinedUserWord[]
          setWords(normalized.filter(w => w.word !== null))
        }
      } catch (err) {
        console.error('Error fetching saved words:', err)
      } finally {
        setLoading(false)
      }
    }

    fetchSavedWords()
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
    setExpandedIds(prev => {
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

      setWords(prev =>
        prev.map(w => (w.id === item.id ? { ...w, note: cleanNote } : w))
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

      setWords(prev => prev.filter(w => w.id !== item.id))
      setConfirmRemoveId(null)
    } catch (err) {
      console.error('Error removing word:', err)
    } finally {
      setRemovingId(null)
    }
  }

  const filteredAndSorted = useMemo(() => {
    const filtered = words.filter(item => {
      if (!item.word) return false

      if (difficultyFilter !== 'all' && item.word.difficulty !== difficultyFilter) {
        return false
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase()
        const matchWord = item.word.word.toLowerCase().includes(q)
        const matchMeaning = item.word.bangla_meaning.toLowerCase().includes(q)
        const matchNote = item.note?.toLowerCase().includes(q)
        if (!matchWord && !matchMeaning && !matchNote) return false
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
  }, [words, difficultyFilter, searchQuery, sortBy])

  // ── Not Logged In State ─────────────────────────────────────────────
  if (!authLoading && !user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-5 space-y-6 animate-fade-in font-ui">
        <header className="flex items-center justify-between pb-2 border-b border-slate-200">
          <Logo className="h-9 w-auto" />
        </header>

        <div className="card-plain text-center py-10 space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-[#0A5C46] flex items-center justify-center mx-auto">
            <BookMarked size={28} />
          </div>
          <h1 className="font-display text-2xl font-black text-[#0B2A22]">
            আমার শব্দভাণ্ডার (My Words)
          </h1>
          <p className="text-sm text-slate-600 max-w-sm mx-auto leading-relaxed">
            আপনার সংরক্ষিত শব্দ, ব্যক্তিগত নোট এবং অনুশীলনের অগ্রগতি দেখতে অনুগ্রহ করে লগইন করুন।
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <Link to="/login" className="btn-primary text-sm py-2.5 px-6">
              <LogIn size={16} />
              <span>লগইন করুন (Sign In)</span>
            </Link>
            <Link to="/articles" className="btn-secondary text-sm py-2.5 px-4">
              <span>পত্রিকা পড়ুন</span>
            </Link>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-5 space-y-5 animate-fade-in font-ui">

      {/* ── Top Header ──────────────────────────────────────────────── */}
      <header className="flex items-center justify-between pb-2 border-b border-slate-200">
        <Logo className="h-9 w-auto" />
        <span className="text-xs font-bold px-3 py-1 rounded-full bg-emerald-50 text-[#0A5C46] border border-emerald-200 flex items-center gap-1.5">
          <BookMarked size={13} />
          <span>{words.length}টি সংরক্ষিত শব্দ</span>
        </span>
      </header>

      {/* ── Page Title ──────────────────────────────────────────────── */}
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-black text-[#0B2A22]">
          আমার শব্দভাণ্ডার (My Words)
        </h1>
        <p className="text-xs text-slate-600 mt-1">
          পড়ার সময় সেভ করা শব্দ, বাংলা অর্থ এবং আপনার ব্যক্তিগত নোট।
        </p>
      </div>

      {/* ── Search, Difficulty Chips & Sort ─────────────────────────── */}
      <div className="space-y-3">
        {/* Search Input */}
        <div className="relative">
          <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="শব্দ, বাংলা অর্থ বা নোট দিয়ে খুঁজুন..."
            className="w-full pl-10 pr-16 py-2.5 rounded-2xl border border-[#E8E3DA] bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0A5C46] shadow-sm"
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 hover:text-slate-700"
            >
              মুছুন
            </button>
          )}
        </div>

        {/* Difficulty Chips (scrollbar hidden) */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
          {(
            [
              { id: 'all',      label: 'সবগুলো' },
              { id: 'basic',    label: 'Basic' },
              { id: 'bcs',      label: 'BCS' },
              { id: 'advanced', label: 'Advanced' },
            ] as { id: DifficultyFilter; label: string }[]
          ).map(chip => {
            const active = difficultyFilter === chip.id
            return (
              <button
                key={chip.id}
                onClick={() => setDifficultyFilter(chip.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-all border ${
                  active
                    ? 'bg-[#0A5C46] text-white border-[#0A5C46] shadow-sm'
                    : 'bg-white text-slate-700 border-[#E8E3DA] hover:border-slate-300'
                }`}
              >
                {chip.label}
              </button>
            )
          })}
        </div>

        {/* Sort & Count Row */}
        <div className="flex items-center justify-between text-xs text-slate-500">
          <div className="flex items-center gap-1.5 font-medium">
            <ArrowUpDown size={13} className="text-[#0A5C46]" />
            <span>সাজান:</span>
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as SortOption)}
              className="bg-white border border-[#E8E3DA] rounded-lg px-2 py-1 text-slate-700 font-semibold focus:outline-none focus:border-[#0A5C46]"
            >
              <option value="newest">নতুন আগে (Newest)</option>
              <option value="oldest">পুরনো আগে (Oldest)</option>
              <option value="az">বর্ণানুক্রমিক (A → Z)</option>
            </select>
          </div>

          <span className="font-semibold text-slate-600">
            {filteredAndSorted.length}টি শব্দ
          </span>
        </div>
      </div>

      {/* ── Content List ────────────────────────────────────────────── */}
      {loading ? (
        <div className="py-16 text-center">
          <Loader2 size={32} className="animate-spin text-[#0A5C46] mx-auto mb-2" />
          <p className="text-xs text-slate-500">আপনার সংরক্ষিত শব্দ লোড হচ্ছে...</p>
        </div>
      ) : words.length === 0 ? (
        <div className="card-plain text-center py-10 space-y-3">
          <BookOpen size={34} className="text-[#0A5C46] mx-auto opacity-80" />
          <h3 className="font-display text-xl font-bold text-[#0B2A22]">
            এখনো কোনো শব্দ সেভ করা হয়নি
          </h3>
          <p className="text-xs text-slate-600 max-w-xs mx-auto leading-relaxed">
            পত্রিকা বা গল্প পড়ার সময় যেকোনো শব্দের ওপর ট্যাপ করে <strong>"Save Word"</strong> বাটনে ক্লিক করলে এখানে জমা হবে।
          </p>
          <div className="pt-2">
            <Link to="/articles" className="btn-primary inline-flex text-xs py-2.5 px-5">
              <span>পাঠাগারে যান ও পড়া শুরু করুন</span>
            </Link>
          </div>
        </div>
      ) : filteredAndSorted.length === 0 ? (
        <div className="card-plain text-center py-10 space-y-3">
          <p className="text-sm font-bold text-[#0B2A22]">কোনো শব্দ খুঁজে পাওয়া যায়নি</p>
          <p className="text-xs text-slate-500">অন্য কীওয়ার্ড বা ফিল্টার দিয়ে চেষ্টা করুন।</p>
          <button
            onClick={() => { setSearchQuery(''); setDifficultyFilter('all') }}
            className="btn-secondary text-xs py-2 px-4 mx-auto"
          >
            ফিল্টার রিসেট করুন
          </button>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredAndSorted.map(item => {
            const w = item.word!
            const isExpanded = expandedIds.has(item.id)
            const isEditingNote = editingNoteId === item.id
            const isConfirmingRemove = confirmRemoveId === item.id

            return (
              <div key={item.id} className="card-plain !p-4 sm:!p-5 space-y-3">
                {/* Top row: Word, phonetic, TTS, badges */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-display text-2xl font-black text-[#0B2A22] tracking-tight">
                        {w.word}
                      </h2>
                      <button
                        onClick={() => playAudio(w.word)}
                        title="উচ্চারণ শুনুন"
                        className="p-1.5 rounded-lg bg-emerald-50 text-[#0A5C46] hover:bg-emerald-100 transition-colors active:scale-95"
                      >
                        <Volume2 size={15} />
                      </button>
                      {w.phonetic && (
                        <span className="text-xs text-slate-500 font-ui">{w.phonetic}</span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                      {w.part_of_speech && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-[#0A5C46] border border-emerald-200">
                          {w.part_of_speech}
                        </span>
                      )}
                      <DifficultyBadge difficulty={w.difficulty} />
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                        Box {item.leitner_box}
                      </span>
                    </div>
                  </div>

                  {/* Delete / Confirm Delete */}
                  <div className="shrink-0">
                    {isConfirmingRemove ? (
                      <div className="flex items-center gap-1 bg-red-50 border border-red-200 rounded-xl p-1">
                        <button
                          onClick={() => handleRemoveWord(item)}
                          disabled={removingId === item.id}
                          className="text-[11px] font-bold text-white bg-red-600 hover:bg-red-700 px-2 py-1 rounded-lg transition-colors"
                        >
                          {removingId === item.id ? '...' : 'মুছুন'}
                        </button>
                        <button
                          onClick={() => setConfirmRemoveId(null)}
                          className="p-1 text-slate-500 hover:text-slate-800"
                          title="বাতিল"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmRemoveId(item.id)}
                        title="তালিকা থেকে সরান"
                        className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Bangla Meaning */}
                <div className="p-3 rounded-2xl bg-[#F0FAF5] border border-[#A7F3D0]">
                  <p className="bn font-bold text-[#0B2A22] !text-[16px]">
                    {w.bangla_meaning}
                  </p>
                </div>

                {/* Personal Note Display or Editor */}
                {isEditingNote ? (
                  <div className="space-y-2 p-3 rounded-2xl bg-amber-50/60 border border-amber-200">
                    <label className="text-[11px] font-bold text-amber-900 flex items-center gap-1">
                      <StickyNote size={12} />
                      <span>ব্যক্তিগত নোট (Personal Note)</span>
                    </label>
                    <textarea
                      rows={2}
                      value={noteDraft}
                      onChange={e => setNoteDraft(e.target.value)}
                      placeholder="মনে রাখার জন্য নিজের মতো নোট লিখুন..."
                      className="w-full p-2.5 rounded-xl border border-amber-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-[#0A5C46]"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => setEditingNoteId(null)}
                        className="text-xs font-semibold text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-lg"
                      >
                        বাতিল
                      </button>
                      <button
                        onClick={() => saveNote(item)}
                        disabled={savingNote}
                        className="text-xs font-bold text-white bg-[#0A5C46] hover:bg-[#084837] px-3 py-1.5 rounded-lg flex items-center gap-1 transition-colors"
                      >
                        <Check size={13} />
                        <span>{savingNote ? 'সেভ হচ্ছে...' : 'সেভ করুন'}</span>
                      </button>
                    </div>
                  </div>
                ) : item.note ? (
                  <div className="p-3 rounded-2xl bg-amber-50/60 border border-amber-200 flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <StickyNote size={14} className="text-amber-700 shrink-0 mt-0.5" />
                      <p className="text-xs text-slate-700 leading-relaxed break-words">
                        {item.note}
                      </p>
                    </div>
                    <button
                      onClick={() => startEditNote(item)}
                      title="নোট সম্পাদনা করুন"
                      className="p-1 text-amber-800 hover:bg-amber-100 rounded-lg shrink-0"
                    >
                      <Edit3 size={13} />
                    </button>
                  </div>
                ) : null}

                {/* Expandable Example & Synonyms */}
                {isExpanded && (
                  <div className="pt-2 border-t border-slate-100 space-y-2.5 animate-fade-in">
                    {w.example_en && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                          Example:
                        </p>
                        <p className="font-body text-sm text-slate-700 italic border-l-2 border-[#0A5C46] pl-3">
                          "{w.example_en}"
                        </p>
                        {w.example_bn && (
                          <p className="bn-sm text-slate-600 pl-3 !text-xs">{w.example_bn}</p>
                        )}
                      </div>
                    )}

                    {w.synonyms && w.synonyms.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-slate-500">Synonyms:</span>
                        {w.synonyms.map(s => (
                          <span
                            key={s}
                            className="text-[11px] px-2 py-0.5 rounded-full bg-slate-50 text-slate-700 border border-slate-200 font-medium"
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                    )}

                    {w.antonyms && w.antonyms.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-slate-500">Antonyms:</span>
                        {w.antonyms.map(a => (
                          <span
                            key={a}
                            className="text-[11px] px-2 py-0.5 rounded-full bg-slate-50 text-slate-600 border border-slate-200 font-medium"
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Bottom Action Footer */}
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                  <div className="flex items-center gap-3">
                    {!isEditingNote && !item.note && (
                      <button
                        onClick={() => startEditNote(item)}
                        className="text-slate-500 hover:text-[#0A5C46] font-semibold flex items-center gap-1 transition-colors"
                      >
                        <Edit3 size={12} />
                        <span>নোট যোগ করুন</span>
                      </button>
                    )}
                    {item.saved_at && (
                      <span className="text-[11px] text-slate-400">
                        সেভ: {new Date(item.saved_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                      </span>
                    )}
                  </div>

                  {(w.example_en || (w.synonyms && w.synonyms.length > 0)) && (
                    <button
                      onClick={() => toggleExpand(item.id)}
                      className="text-[#0A5C46] font-bold flex items-center gap-1 hover:underline"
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
  )
}
