import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { X, Volume2, Bookmark, BookmarkCheck, Loader2, Sparkles, Plus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import type { DictionaryWord } from '../types'

interface WordSense {
  label: string
  partOfSpeech: string
  banglaMeaning: string
  englishDef: string
  example?: string | null
  synonyms?: string[] | null
  antonyms?: string[] | null
  isContext?: boolean
}

interface WordPopupProps {
  word: string | null
  contextSentence?: string | null
  isOpen: boolean
  onClose: () => void
  onWordSaved?: (word: string) => void
}

export default function WordPopup({ word, contextSentence, isOpen, onClose, onWordSaved }: WordPopupProps) {
  const { user } = useAuth()
  const [wordData, setWordData] = useState<DictionaryWord | null>(null)
  const [senses, setSenses] = useState<WordSense[]>([])
  const [activeSenseIdx, setActiveSenseIdx] = useState(0)
  const [isFallback, setIsFallback] = useState(false)
  const [loading, setLoading] = useState(false)
  const [notFound, setNotFound] = useState(false)
  
  // Save state
  const [isSaved, setIsSaved] = useState(false)
  const [saveLoading, setSaveLoading] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [showNoteInput, setShowNoteInput] = useState(false)

  // Clean the clicked word (strip punctuation like commas, periods, quotes)
  const cleanWord = word?.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '').toLowerCase() || ''

  useEffect(() => {
    if (!isOpen || !cleanWord) return

    let isMounted = true

    async function fetchDefinition() {
      setLoading(true)
      setNotFound(false)
      setIsFallback(false)
      setSenses([])
      setActiveSenseIdx(0)
      setIsSaved(false)
      setSaveError(null)
      setNote('')
      setShowNoteInput(false)

      try {
        // 1. Direct word match in Supabase dictionary
        let { data } = await supabase
          .from('dictionary')
          .select('*')
          .ilike('word', cleanWord)
          .maybeSingle()

        // 2. If not found directly, try word_root (e.g. 'mitigate' for 'mitigated')
        if (!data) {
          const { data: rootData } = await supabase
            .from('dictionary')
            .select('*')
            .ilike('word_root', cleanWord)
            .maybeSingle()
          data = rootData
        }

        // 3. Fallback to Free Dictionary API + Context-Aware AI / Bangla Translation
        if (!data) {
          try {
            const requests: Promise<any>[] = [
              fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`),
              fetch(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(cleanWord)}&langpair=en|bn`),
            ]
            if (user && contextSentence) {
              requests.push(
                supabase.functions.invoke('ai-import-article', {
                  body: { mode: 'context_word', word: cleanWord, sentence: contextSentence },
                })
              )
            }

            const results = await Promise.allSettled(requests)
            const dictRes = results[0]
            const transRes = results[1]
            const ctxRes = results[2]

            let entry: any = null
            if (dictRes.status === 'fulfilled' && dictRes.value.ok) {
              const json = await dictRes.value.json()
              entry = Array.isArray(json) ? json[0] : null
            }

            let banglaText: string | null = null
            if (transRes.status === 'fulfilled' && transRes.value.ok) {
              const tJson = await transRes.value.json()
              const translated = tJson?.responseData?.translatedText?.trim()
              if (translated && translated.toLowerCase() !== cleanWord) {
                banglaText = translated
              }
            }

            // Build list of all parts of speech / senses from dictionaryapi.dev
            const collectedSenses: WordSense[] = []

            if (ctxRes && ctxRes.status === 'fulfilled') {
              const { data: ctxData, error: ctxErr } = ctxRes.value || {}
              if (!ctxErr && ctxData?.bangla_meaning) {
                collectedSenses.push({
                  label: `✨ প্রসঙ্গ (${ctxData.part_of_speech || 'context'})`,
                  partOfSpeech: ctxData.part_of_speech || 'word',
                  banglaMeaning: ctxData.bangla_meaning,
                  englishDef: ctxData.english_definition || '',
                  example: contextSentence || null,
                  synonyms: Array.isArray(ctxData.synonyms) ? ctxData.synonyms.slice(0, 5) : null,
                  antonyms: Array.isArray(ctxData.antonyms) ? ctxData.antonyms.slice(0, 5) : null,
                  isContext: true,
                })
              }
            }

            ;(entry?.meanings || []).forEach((m: any) => {
              const def = m?.definitions?.[0]
              if (!def?.definition) return
              const syns = Array.from(
                new Set([...(m.synonyms || []), ...(def.synonyms || [])])
              ).slice(0, 5) as string[]
              const ants = Array.from(
                new Set([...(m.antonyms || []), ...(def.antonyms || [])])
              ).slice(0, 5) as string[]

              collectedSenses.push({
                label: m.partOfSpeech || 'meaning',
                partOfSpeech: m.partOfSpeech || 'word',
                banglaMeaning: banglaText || def.definition,
                englishDef: def.definition,
                example: def.example || def.definition,
                synonyms: syns.length > 0 ? syns : null,
                antonyms: ants.length > 0 ? ants : null,
              })
            })

            if (collectedSenses.length === 0 && banglaText) {
              collectedSenses.push({
                label: 'word',
                partOfSpeech: 'word',
                banglaMeaning: banglaText,
                englishDef: '',
                example: contextSentence || null,
              })
            }

            if (collectedSenses.length > 0) {
              const primary = collectedSenses[0]
              const fallbackWord: DictionaryWord = {
                id: `fallback-${cleanWord}`,
                word: entry?.word || cleanWord,
                word_root: cleanWord,
                phonetic: entry?.phonetic || entry?.phonetics?.find((p: any) => p.text)?.text || null,
                part_of_speech: primary.partOfSpeech,
                difficulty: 'bcs',
                bangla_meaning: primary.banglaMeaning,
                synonyms: primary.synonyms || null,
                antonyms: primary.antonyms || null,
                example_en: primary.example || null,
                example_bn: primary.englishDef ? `English: ${primary.englishDef}` : null,
                topic: 'general',
                created_at: new Date().toISOString(),
              }
              if (isMounted) {
                setSenses(collectedSenses)
                setActiveSenseIdx(0)
                setWordData(fallbackWord)
                setIsFallback(true)
              }
              return
            }
          } catch (apiErr) {
            console.warn('Fallback dictionary API error:', apiErr)
          }
        }

        if (isMounted) {
          if (data) {
            setWordData(data as DictionaryWord)
            setIsFallback(false)

            // Check if user already saved this word
            if (user) {
              const { data: savedRow } = await supabase
                .from('user_words')
                .select('is_saved, note')
                .eq('user_id', user.id)
                .eq('word_id', data.id)
                .maybeSingle()
              
              if (savedRow && savedRow.is_saved) {
                setIsSaved(true)
                if (savedRow.note) setNote(savedRow.note)
              }
            }
          } else {
            setWordData(null)
            setNotFound(true)
          }
        }
      } catch (err) {
        console.error('Error fetching word definition:', err)
        if (isMounted) setNotFound(true)
      } finally {
        if (isMounted) setLoading(false)
      }
    }

    fetchDefinition()

    return () => {
      isMounted = false
    }
  }, [isOpen, cleanWord, user])

  const playAudio = () => {
    if ('speechSynthesis' in window && cleanWord) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(cleanWord)
      utterance.lang = 'en-US'
      utterance.rate = 0.9
      window.speechSynthesis.speak(utterance)
    }
  }

  const handleToggleSave = async () => {
    if (!user || !wordData) return

    setSaveLoading(true)
    setSaveError(null)
    try {
      let targetWordId = wordData.id

      // If this word came from external fallback API, ensure it exists in Supabase dictionary first
      if (isFallback || targetWordId.startsWith('fallback-')) {
        const { data: ensuredRows, error: rpcError } = await supabase.rpc('ensure_dictionary_word', {
          p_word: wordData.word,
          p_phonetic: wordData.phonetic,
          p_part_of_speech: wordData.part_of_speech,
          p_bangla_meaning: wordData.bangla_meaning,
          p_synonyms: wordData.synonyms,
          p_antonyms: wordData.antonyms,
          p_example_en: wordData.example_en,
        })

        if (rpcError) throw rpcError
        const ensured = Array.isArray(ensuredRows) ? ensuredRows[0] : ensuredRows
        if (!ensured?.id) {
          throw new Error('Could not register word in dictionary')
        }
        targetWordId = ensured.id
        setWordData(ensured as DictionaryWord)
        setIsFallback(false)
      }

      if (isSaved) {
        // Unsave
        const { error } = await supabase
          .from('user_words')
          .update({ is_saved: false })
          .eq('user_id', user.id)
          .eq('word_id', targetWordId)
        if (error) throw error
        setIsSaved(false)
      } else {
        // Save word with upsert
        const { error } = await supabase
          .from('user_words')
          .upsert({
            user_id: user.id,
            word_id: targetWordId,
            source: 'article',
            is_saved: true,
            note: note || null,
            saved_at: new Date().toISOString(),
            assigned_date: new Date().toISOString().split('T')[0],
            leitner_box: 1,
            next_review: new Date().toISOString().split('T')[0],
          }, { onConflict: 'user_id,word_id' })
        if (error) throw error
        setIsSaved(true)
        onWordSaved?.(wordData.word)
      }
    } catch (err: any) {
      console.error('Error saving word:', err)
      setSaveError('শব্দটি সেভ করা যায়নি। অনুগ্রহ করে Supabase-এ 006 migration রান করা আছে কিনা যাচাই করুন।')
    } finally {
      setSaveLoading(false)
    }
  }

  const handleUpdateNote = async () => {
    if (!user || !wordData || !isSaved) return
    try {
      await supabase
        .from('user_words')
        .update({ note: note.trim() || null })
        .eq('user_id', user.id)
        .eq('word_id', wordData.id)
      setShowNoteInput(false)
    } catch (err) {
      console.error('Error updating note:', err)
    }
  }

  if (!isOpen) return null

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/40 backdrop-blur-sm animate-fade-in">
      {/* Backdrop overlay */}
      <div className="fixed inset-0" onClick={onClose} />

      {/* Sheet / Modal Card */}
      <div 
        className="relative w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl border border-slate-200 z-10 animate-slide-up max-h-[85vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        {/* Drag handle pill for mobile */}
        <div className="w-12 h-1.5 bg-slate-200 rounded-full mx-auto mb-4 sm:hidden" />

        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute right-4 top-4 p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition-colors"
          aria-label="Close"
        >
          <X size={19} />
        </button>

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500 font-ui text-sm">
            <Loader2 size={28} className="animate-spin text-[#0A5C46]" />
            <span>শব্দের অর্থ খোঁজা হচ্ছে...</span>
          </div>
        ) : notFound ? (
          <div className="py-8 text-center space-y-3 font-ui">
            <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
              <Sparkles size={24} />
            </div>
            <h3 className="font-display text-2xl font-bold text-[#0B2A22] capitalize">
              {cleanWord}
            </h3>
            <p className="text-sm text-slate-600 max-w-xs mx-auto">
              এই শব্দটি এখনও আমাদের ডিকশনারিতে যুক্ত হয়নি। অ্যাডমিন আর্টিকেল প্রকাশের সময় স্বয়ংক্রিয়ভাবে নতুন শব্দ যুক্ত করতে পারবেন।
            </p>
            <button
              onClick={playAudio}
              className="btn-secondary mx-auto mt-2 text-xs py-2 px-3"
            >
              <Volume2 size={16} />
              <span>উচ্চারণ শুনুন (Pronounce)</span>
            </button>
          </div>
        ) : wordData ? (
          <div className="space-y-4">
            {/* Header: Word & Audio */}
            <div className="flex items-start justify-between pr-8">
              <div>
                <div className="flex items-center gap-2.5">
                  <h3 className="font-display text-3xl font-black text-[#0B2A22] tracking-tight capitalize">
                    {wordData.word}
                  </h3>
                  <button
                    onClick={playAudio}
                    title="উচ্চারণ শুনুন"
                    className="p-1.5 rounded-xl bg-emerald-50 text-[#0A5C46] border border-emerald-200 hover:bg-emerald-100 transition-all active:scale-95"
                  >
                    <Volume2 size={17} />
                  </button>
                </div>
                <p className="text-xs text-slate-500 font-ui mt-0.5">
                  {wordData.phonetic || '/pronunciation/'}
                </p>
              </div>

              {/* Part of speech & difficulty */}
              <div className="flex flex-col items-end gap-1">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#0A5C46] text-white font-ui capitalize">
                  {wordData.part_of_speech || 'noun'}
                </span>
                <span className="text-[10px] uppercase font-bold text-slate-400 font-ui">
                  {wordData.difficulty}
                </span>
              </div>
            </div>

            {/* Context Sentence Pill & Sense Switcher (when multiple parts of speech exist) */}
            {contextSentence && (
              <p className="text-[11px] text-slate-500 italic bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 line-clamp-2">
                "{contextSentence}"
              </p>
            )}

            {senses.length > 1 && (
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                {senses.map((s, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setActiveSenseIdx(idx)
                      if (wordData) {
                        setWordData({
                          ...wordData,
                          part_of_speech: s.partOfSpeech,
                          bangla_meaning: s.banglaMeaning,
                          synonyms: s.synonyms || null,
                          antonyms: s.antonyms || null,
                          example_en: s.example || null,
                          example_bn: s.englishDef ? `English: ${s.englishDef}` : null,
                        })
                      }
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border shrink-0 transition-all capitalize ${
                      activeSenseIdx === idx
                        ? 'bg-[#0A5C46] text-white border-[#0A5C46]'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-[#0A5C46]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            )}

            {/* Meaning Box */}
            <div className="p-4 rounded-2xl bg-[#F0FAF5] border border-[#A7F3D0]">
              <span className="text-[11px] font-bold text-[#0A5C46] uppercase tracking-wider font-ui block mb-0.5">
                {senses[activeSenseIdx]?.isContext
                  ? 'বাক্য অনুযায়ী সঠিক অর্থ (Context-Aware)'
                  : isFallback
                  ? 'অর্থ ও সংজ্ঞা (Dictionary)'
                  : 'বাংলা অর্থ (Bangla Meaning)'}
              </span>
              <p
                className={`${
                  /[\u0980-\u09FF]/.test(wordData.bangla_meaning) ? 'bn text-xl' : 'font-body text-base'
                } font-bold text-[#0B2A22]`}
              >
                {wordData.bangla_meaning}
              </p>
            </div>

            {/* Example sentence */}
            {wordData.example_en && (
              <div className="space-y-1">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider font-ui">
                  Example (বাক্যে প্রয়োগ):
                </span>
                <p className="font-body text-[15.5px] text-slate-700 leading-relaxed italic border-l-3 border-[#0A5C46] pl-3">
                  "{wordData.example_en}"
                </p>
                {wordData.example_bn && (
                  <p className="bn-sm text-slate-600 pl-3 mt-1">
                    {wordData.example_bn}
                  </p>
                )}
              </div>
            )}

            {/* Synonyms & Antonyms */}
            <div className="space-y-2 pt-1 border-t border-slate-100">
              {wordData.synonyms && wordData.synonyms.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-bold text-slate-500 font-ui">Synonyms:</span>
                  {wordData.synonyms.map(s => (
                    <span key={s} className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-medium font-ui">
                      {s}
                    </span>
                  ))}
                </div>
              )}

              {wordData.antonyms && wordData.antonyms.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-bold text-slate-500 font-ui">Antonyms:</span>
                  {wordData.antonyms.map(a => (
                    <span key={a} className="text-xs px-2.5 py-0.5 rounded-full bg-red-50 text-red-700 font-medium font-ui">
                      {a}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* User Note & Save Actions */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              {saveError && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-ui">
                  {saveError}
                </div>
              )}
              {user ? (
                <>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleToggleSave}
                      disabled={saveLoading}
                      className={`flex-1 py-2.5 px-4 rounded-xl font-ui text-sm font-semibold flex items-center justify-center gap-2 transition-all active:scale-98 ${
                        isSaved 
                          ? 'bg-emerald-100 text-[#0A5C46] border border-[#A7F3D0]' 
                          : 'bg-[#0A5C46] text-white hover:bg-[#084837]'
                      }`}
                    >
                      {saveLoading ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : isSaved ? (
                        <>
                          <BookmarkCheck size={18} />
                          <span>সংরক্ষিত হয়েছে (Saved)</span>
                        </>
                      ) : (
                        <>
                          <Bookmark size={18} />
                          <span>শব্দটি সংরক্ষণ করুন (Save Word)</span>
                        </>
                      )}
                    </button>

                    {isSaved && !showNoteInput && (
                      <button
                        onClick={() => setShowNoteInput(true)}
                        className="py-2.5 px-3 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 font-ui text-xs font-semibold flex items-center gap-1 shadow-sm"
                      >
                        <Plus size={15} />
                        <span>{note ? 'নোট এডিট' : 'নোট যুক্ত'}</span>
                      </button>
                    )}
                  </div>

                  {/* Optional Note Input Box */}
                  {(showNoteInput || (isSaved && note)) && (
                    <div className="mt-2 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-600 font-ui">
                          আপনার ব্যক্তিগত নোট (Personal Note)
                        </span>
                        {showNoteInput && (
                          <button 
                            onClick={() => setShowNoteInput(false)}
                            className="text-[11px] text-slate-400 hover:text-slate-600 font-ui"
                          >
                            বাতিল
                          </button>
                        )}
                      </div>
                      <textarea
                        value={note}
                        onChange={e => setNote(e.target.value)}
                        placeholder="যেমন: এই শব্দটি বিসিএস ৪২তম প্রিলিমিনারিতে এসেছিল..."
                        rows={2}
                        className="w-full p-2.5 rounded-lg border border-slate-200 text-xs font-ui text-slate-800 focus:outline-none focus:border-[#0A5C46] bg-white"
                      />
                      <button
                        onClick={handleUpdateNote}
                        className="btn-primary text-xs py-1.5 px-3 w-full"
                      >
                        নোট সংরক্ষণ করুন (Save Note)
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-center font-ui text-xs text-slate-600">
                  শব্দ সংরক্ষণ করতে এবং প্র্যাকটিস লিস্টে রাখতে{' '}
                  <Link to="/login" onClick={onClose} className="text-[#0A5C46] font-bold underline">
                    লগইন করুন
                  </Link>।
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  )
}
