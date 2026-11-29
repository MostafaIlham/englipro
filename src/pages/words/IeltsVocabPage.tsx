import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  GraduationCap,
  Volume2,
  CheckCircle2,
  Bookmark,
  SlidersHorizontal,
  Bell,
  X,
  Loader2,
  ArrowLeft,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import type { DictionaryWord } from '../../types'
import {
  getIeltsDailyTarget,
  setIeltsDailyTarget,
  getIeltsNotifEnabled,
  setIeltsNotifEnabled,
  getIeltsNotifTime,
  setIeltsNotifTime,
  getIeltsLearnedToday,
  toggleIeltsLearnedToday,
} from '../../lib/ieltsSettings'

export default function IeltsVocabPage() {
  const { user } = useAuth()
  const [words, setWords] = useState<DictionaryWord[]>([])
  const [loading, setLoading] = useState(true)
  const [dailyTarget, setDailyTargetState] = useState<number>(() => getIeltsDailyTarget())
  const [notifEnabled, setNotifEnabledState] = useState<boolean>(() => getIeltsNotifEnabled())
  const [notifTime, setNotifTimeState] = useState<string>(() => getIeltsNotifTime())
  const [learnedIds, setLearnedIds] = useState<string[]>(() => getIeltsLearnedToday())
  const [showSettingsSheet, setShowSettingsSheet] = useState(false)
  const [viewFilter, setViewFilter] = useState<'today' | 'all'>('today')
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    async function load() {
      setLoading(true)
      try {
        const { data } = await supabase
          .from('dictionary')
          .select('*')
          .eq('topic', 'ielts')
          .order('created_at', { ascending: false })
          .limit(300)

        if (data) setWords(data as DictionaryWord[])

        if (user) {
          const { data: uw } = await supabase
            .from('user_words')
            .select('word_id')
            .eq('user_id', user.id)
            .eq('is_saved', true)
          if (uw) setSavedIds(new Set(uw.map((r: any) => r.word_id)))
        }
      } catch (err) {
        console.error('Error loading IELTS words:', err)
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [user])

  const displayedWords = useMemo(() => {
    if (viewFilter === 'all') return words
    return words.slice(0, dailyTarget)
  }, [words, viewFilter, dailyTarget])

  const learnedTodayCount = useMemo(
    () => displayedWords.filter(w => learnedIds.includes(w.id)).length,
    [displayedWords, learnedIds]
  )

  const playAudio = (word: string) => {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(word)
      u.lang = 'en-US'
      u.rate = 0.9
      window.speechSynthesis.speak(u)
    }
  }

  const handleToggleSave = async (wordId: string) => {
    if (!user) return
    const isSaved = savedIds.has(wordId)
    if (isSaved) {
      await supabase
        .from('user_words')
        .update({ is_saved: false })
        .eq('user_id', user.id)
        .eq('word_id', wordId)
      setSavedIds(prev => {
        const next = new Set(prev)
        next.delete(wordId)
        return next
      })
    } else {
      await supabase.from('user_words').upsert(
        {
          user_id: user.id,
          word_id: wordId,
          source: 'manual',
          is_saved: true,
          saved_at: new Date().toISOString(),
          assigned_date: new Date().toISOString().split('T')[0],
          leitner_box: 1,
          next_review: new Date().toISOString().split('T')[0],
        },
        { onConflict: 'user_id,word_id' }
      )
      setSavedIds(prev => new Set([...prev, wordId]))
    }
  }

  const handleEnableNotif = async (enabled: boolean) => {
    if (enabled && 'Notification' in window && Notification.permission !== 'granted') {
      const perm = await Notification.requestPermission()
      if (perm !== 'granted') {
        setNotifEnabledState(false)
        setIeltsNotifEnabled(false)
        return
      }
    }
    setNotifEnabledState(enabled)
    setIeltsNotifEnabled(enabled)
  }

  return (
    <div className="max-w-xl mx-auto px-4 pt-4 pb-28 space-y-5 animate-fade-in font-ui">
      {/* Top Bar with Menu/Settings Icon */}
      <div className="flex items-center justify-between">
        <Link
          to="/"
          className="w-10 h-10 rounded-full bg-white border border-[#EAE6DC] flex items-center justify-center text-[#11231D] shadow-sm hover:border-[#08543F]"
        >
          <ArrowLeft size={18} />
        </Link>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSettingsSheet(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-[#EAE6DC] hover:border-[#08543F] text-xs font-extrabold text-[#11231D] shadow-sm"
            title="দৈনিক টার্গেট ও নোটিফিকেশন সেটিংস"
          >
            <SlidersHorizontal size={15} className="text-[#08543F]" />
            <span>টার্গেট ও সময়</span>
          </button>
        </div>
      </div>

      {/* Header Card */}
      <div className="p-5 rounded-[26px] bg-[#08543F] text-white space-y-3 shadow-md">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#C6F36B] text-[#11231D] text-[11px] font-extrabold">
            <GraduationCap size={14} />
            <span>IELTS Vocabulary</span>
          </span>
          {notifEnabled && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#DCF69A]">
              <Bell size={12} />
              <span>রিমাইন্ডার: {notifTime}</span>
            </span>
          )}
        </div>

        <h1 className="font-display text-2xl font-extrabold leading-tight">
          আজকের IELTS টার্গেট: {dailyTarget}টি শব্দ
        </h1>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs text-white/80 font-semibold">
            <span>আজকে শেখা হয়েছে: {learnedTodayCount} / {displayedWords.length}টি</span>
            <span>মোট ব্যাংক: {words.length}টি</span>
          </div>
          <div className="h-2 rounded-full bg-white/20 overflow-hidden">
            <div
              className="h-full bg-[#C6F36B] transition-all duration-300"
              style={{
                width: `${displayedWords.length > 0 ? Math.min(100, Math.round((learnedTodayCount / displayedWords.length) * 100)) : 0}%`,
              }}
            />
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="grid grid-cols-2 gap-2 bg-white p-1.5 rounded-2xl border border-[#EAE6DC] text-xs font-bold">
        <button
          type="button"
          onClick={() => setViewFilter('today')}
          className={`py-2 rounded-xl transition-all ${
            viewFilter === 'today' ? 'bg-[#08543F] text-white' : 'text-slate-600'
          }`}
        >
          আজকের টার্গেট ({Math.min(dailyTarget, words.length)})
        </button>
        <button
          type="button"
          onClick={() => setViewFilter('all')}
          className={`py-2 rounded-xl transition-all ${
            viewFilter === 'all' ? 'bg-[#08543F] text-white' : 'text-slate-600'
          }`}
        >
          সব IELTS শব্দ ({words.length})
        </button>
      </div>

      {/* Word Cards */}
      {loading ? (
        <div className="py-16 text-center">
          <Loader2 size={28} className="animate-spin text-[#08543F] mx-auto" />
        </div>
      ) : displayedWords.length === 0 ? (
        <div className="p-8 rounded-3xl bg-white border border-[#EAE6DC] text-center space-y-2">
          <GraduationCap size={28} className="text-[#08543F] mx-auto" />
          <p className="text-sm font-bold text-[#11231D]">এখনও কোনো IELTS শব্দ যুক্ত করা হয়নি</p>
          <p className="text-xs text-slate-600">
            Admin Panel &gt; IELTS ট্যাব থেকে PDF আপলোড করে শব্দ যুক্ত করুন।
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {displayedWords.map(w => {
            const isLearned = learnedIds.includes(w.id)
            const isSaved = savedIds.has(w.id)
            return (
              <div
                key={w.id}
                className={`p-4 rounded-3xl border transition-all space-y-2.5 ${
                  isLearned
                    ? 'bg-[#E8F5EE]/60 border-[#BEE3CE]'
                    : 'bg-white border-[#EAE6DC] shadow-sm'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-display text-xl font-extrabold text-[#11231D]">
                        {w.word}
                      </h3>
                      <button
                        type="button"
                        onClick={() => playAudio(w.word)}
                        className="w-8 h-8 rounded-full bg-[#DCF69A] text-[#11231D] flex items-center justify-center"
                        aria-label="Pronounce"
                      >
                        <Volume2 size={15} />
                      </button>
                      {w.part_of_speech && (
                        <span className="px-2 py-0.5 rounded-full bg-[#08543F] text-white text-[10px] font-bold">
                          {w.part_of_speech}
                        </span>
                      )}
                    </div>
                    {w.phonetic && <p className="text-xs text-slate-600 mt-0.5">{w.phonetic}</p>}
                  </div>

                  <div className="flex items-center gap-1.5">
                    {user && (
                      <button
                        type="button"
                        onClick={() => handleToggleSave(w.id)}
                        className={`p-2 rounded-full border ${
                          isSaved
                            ? 'bg-[#DCF69A] border-[#C6F36B] text-[#11231D]'
                            : 'bg-[#FAF9F5] border-[#EAE6DC] text-slate-600'
                        }`}
                        title="সেভ করুন"
                      >
                        <Bookmark size={15} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setLearnedIds(toggleIeltsLearnedToday(w.id))}
                      className={`px-3 py-1.5 rounded-full text-xs font-extrabold inline-flex items-center gap-1 ${
                        isLearned
                          ? 'bg-[#08543F] text-white'
                          : 'bg-[#F5F4EE] text-[#11231D] hover:bg-[#DCF69A]'
                      }`}
                    >
                      <CheckCircle2 size={14} />
                      <span>{isLearned ? 'শেখা হয়েছে' : 'শিখলাম'}</span>
                    </button>
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-[#EEF8D6]">
                  <p className="bn text-base font-extrabold text-[#11231D]">{w.bangla_meaning}</p>
                </div>

                {(w.synonyms?.length || w.antonyms?.length) ? (
                  <div className="space-y-1 text-xs">
                    {w.synonyms && w.synonyms.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-600">Synonyms:</span>
                        {w.synonyms.slice(0, 3).map(s => (
                          <span
                            key={s}
                            className="px-2.5 py-0.5 rounded-full bg-[#E8F5EE] text-[#08543F] font-semibold"
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                    )}
                    {w.antonyms && w.antonyms.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-600">Antonyms:</span>
                        {w.antonyms.slice(0, 2).map(a => (
                          <span
                            key={a}
                            className="px-2.5 py-0.5 rounded-full bg-[#F5F4EE] border border-[#EAE6DC] text-[#2F3E38] font-semibold"
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : null}

                {w.example_en && (
                  <div className="text-xs text-slate-700 space-y-0.5 pt-1 border-t border-[#F2EFE7]">
                    <p className="font-serif italic">{w.example_en}</p>
                    {w.example_bn && <p className="bn-sm text-slate-600">{w.example_bn}</p>}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Daily Target & Notification Time Menu Sheet */}
      {showSettingsSheet && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#11231D]/45 backdrop-blur-[2px] animate-fade-in"
          onClick={() => setShowSettingsSheet(false)}
        >
          <div
            className="w-full max-w-md bg-white rounded-t-[28px] sm:rounded-[28px] p-5 shadow-2xl border border-[#EAE6DC] space-y-4 animate-slide-up"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-[#EAE6DC]">
              <h3 className="font-display text-base font-extrabold text-[#11231D]">
                IELTS দৈনিক টার্গেট ও রিমাইন্ডার
              </h3>
              <button
                type="button"
                onClick={() => setShowSettingsSheet(false)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-600"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-600 block">
                প্রতিদিনের শব্দের টার্গেট (Daily Target)
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {[5, 10, 15, 20, 30].map(n => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setDailyTargetState(n)
                      setIeltsDailyTarget(n)
                    }}
                    className={`py-2 rounded-xl text-xs font-extrabold border transition-all ${
                      dailyTarget === n
                        ? 'bg-[#08543F] text-white border-[#08543F]'
                        : 'bg-[#FAF9F5] text-[#11231D] border-[#EAE6DC]'
                    }`}
                  >
                    {n}টি
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#FAF9F5] border border-[#EAE6DC] space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-extrabold text-[#11231D]">দৈনিক নোটিফিকেশন</p>
                  <p className="text-[11px] text-slate-500">নির্দিষ্ট সময়ে রিমাইন্ডার পাবেন</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleEnableNotif(!notifEnabled)}
                  className={`w-12 h-7 rounded-full p-1 transition-colors ${
                    notifEnabled ? 'bg-[#08543F]' : 'bg-slate-300'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      notifEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-600 block">নোটিফিকেশনের সময়</label>
                <input
                  type="time"
                  value={notifTime}
                  onChange={e => {
                    setNotifTimeState(e.target.value)
                    setIeltsNotifTime(e.target.value)
                  }}
                  className="w-full p-2.5 rounded-xl border border-[#EAE6DC] bg-white text-sm font-bold text-[#11231D]"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowSettingsSheet(false)}
              className="btn-primary w-full rounded-full py-3 text-sm"
            >
              ঠিক আছে
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
