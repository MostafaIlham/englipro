import { useState, useEffect, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  X,
  Volume2,
  Bookmark,
  BookmarkCheck,
  Loader2,
  Sparkles,
  Plus,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  XCircle,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { chunkEnglishSentence, type PhraseEntry } from '../lib/phraseTagger'
import { getWordStability } from '../lib/fsrsScheduler'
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
  matchedPhrase?: PhraseEntry | null
  isOpen: boolean
  onClose: () => void
  onWordSaved?: (word: string) => void
}

const DISTRACTOR_MEANINGS = [
  'নিরবচ্ছিন্ন; অবিরাম',
  'অস্থায়ী; ক্ষণস্থায়ী',
  'সংশয়পূর্ণ; অনিশ্চিত',
  'প্রশংসনীয়; চমৎকার',
  'জটিল; দুর্ভেদ্য',
  'সম্মতি দেওয়া; মেনে নেওয়া',
  'প্রতিরোধ করা; বাধা দেওয়া',
  'সুস্পষ্ট; পরিষ্কার',
  'অপ্রয়োজনীয়; বাড়তি',
  'সতর্ক; সাবধানী',
  'তাৎক্ষণিক; দ্রুত',
  'সম্ভাব্য; অনুমেয়',
]

const COMMON_COLLOCATION_MAP: Record<string, string[]> = {
  decision: ['make a decision', 'reach a decision'],
  devastating: ['devastating impact', 'devastating effect'],
  punishing: ['punishing winter', 'punishing schedule'],
  depend: ['depend on'],
  interested: ['interested in'],
  aware: ['aware of'],
  impact: ['profound impact', 'have an impact'],
  challenge: ['face a challenge', 'overcome a challenge'],
  effort: ['make an effort', 'concerted effort'],
  progress: ['make progress', 'steady progress'],
  attention: ['pay attention', 'draw attention'],
  role: ['play a role', 'vital role'],
}

function buildCollocations(
  word: string,
  pos?: string | null,
  contextSentence?: string | null
): string[] {
  const w = word.toLowerCase()
  const result: string[] = []

  // Extract 2-word partner from the actual context sentence
  if (contextSentence) {
    const tokens = contextSentence.match(/[a-zA-Z'-]+/g) || []
    const idx = tokens.findIndex(t => t.toLowerCase() === w)
    if (idx !== -1) {
      if (idx + 1 < tokens.length && tokens[idx + 1].length > 2) {
        result.push(`${tokens[idx].toLowerCase()} ${tokens[idx + 1].toLowerCase()}`)
      } else if (idx - 1 >= 0 && tokens[idx - 1].length > 2) {
        result.push(`${tokens[idx - 1].toLowerCase()} ${tokens[idx].toLowerCase()}`)
      }
    }
  }

  // Add curated common partners
  const curated = COMMON_COLLOCATION_MAP[w]
  if (curated) {
    curated.forEach(c => {
      if (!result.includes(c)) result.push(c)
    })
  } else if (pos === 'adjective') {
    if (!result.some(r => r.includes('effect'))) result.push(`${w} effect`)
    if (!result.some(r => r.includes('impact'))) result.push(`${w} impact`)
  } else if (pos === 'noun') {
    result.push(`significant ${w}`)
  } else if (pos === 'verb') {
    result.push(`${w} effectively`)
  }

  return result.slice(0, 3)
}

function buildWordFamily(word: string, root?: string | null): string[] {
  const w = word.toLowerCase()
  const r = (root || w).toLowerCase()
  const fam = new Set<string>()
  if (r && r !== w) fam.add(r)
  if (w.endsWith('ing') && w.length > 5) fam.add(w.slice(0, -3))
  if (w.endsWith('ed') && w.length > 4) fam.add(w.slice(0, -2))
  if (w.endsWith('tion') && w.length > 6) {
    fam.add(w.slice(0, -4) + 'e')
    fam.add(w.slice(0, -4) + 'ive')
  }
  if (w.endsWith('ly') && w.length > 4) fam.add(w.slice(0, -2))
  fam.delete(w)
  return Array.from(fam).slice(0, 3)
}

function renderBoldWordInSentence(sentence: string, target: string) {
  const regex = new RegExp(`(\\b${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b)`, 'gi')
  const parts = sentence.split(regex)
  return parts.map((part, i) =>
    part.toLowerCase() === target.toLowerCase() ? (
      <strong key={i} className="font-extrabold text-[#11231D]">
        {part}
      </strong>
    ) : (
      <span key={i}>{part}</span>
    )
  )
}

export default function WordPopup({
  word,
  contextSentence,
  matchedPhrase,
  isOpen,
  onClose,
  onWordSaved,
}: WordPopupProps) {
  const { user } = useAuth()
  const [wordData, setWordData] = useState<DictionaryWord | null>(null)
  const [senses, setSenses] = useState<WordSense[]>([])
  const [activeSenseIdx, setActiveSenseIdx] = useState(0)
  const [isFallback, setIsFallback] = useState(false)
  const [loading, setLoading] = useState(false)
  const [notFound, setNotFound] = useState(false)

  // UI toggles
  const [showMoreMeanings, setShowMoreMeanings] = useState(false)
  const [guessRevealed, setGuessRevealed] = useState(false)
  const [pickedGuess, setPickedGuess] = useState<string | null>(null)
  const [savedPhraseToast, setSavedPhraseToast] = useState<string | null>(null)
  const [showSentenceChunks, setShowSentenceChunks] = useState(false)
  const [revealBlurredBangla, setRevealBlurredBangla] = useState(false)
  const [captureMode, setCaptureMode] = useState<'word' | 'phrase'>('phrase')

  // Save state
  const [isSaved, setIsSaved] = useState(false)
  const [saveLoading, setSaveLoading] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [showNoteInput, setShowNoteInput] = useState(false)

  const cleanWord = word?.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '').toLowerCase() || ''
  const guessFirstEnabled =
    typeof window !== 'undefined' && localStorage.getItem('englipro_guess_first') !== 'false'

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
      setShowMoreMeanings(false)
      setGuessRevealed(false)
      setPickedGuess(null)
      setSavedPhraseToast(null)
      setShowSentenceChunks(false)
      setRevealBlurredBangla(false)
      setCaptureMode(matchedPhrase ? 'phrase' : 'word')

      try {
        let { data } = await supabase
          .from('dictionary')
          .select('*')
          .ilike('word', cleanWord)
          .maybeSingle()

        if (!data) {
          const { data: rootData } = await supabase
            .from('dictionary')
            .select('*')
            .ilike('word_root', cleanWord)
            .maybeSingle()
          data = rootData
        }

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

            const collectedSenses: WordSense[] = []

            if (ctxRes && ctxRes.status === 'fulfilled') {
              const { data: ctxData, error: ctxErr } = ctxRes.value || {}
              if (!ctxErr && ctxData?.bangla_meaning) {
                collectedSenses.push({
                  label: `প্রসঙ্গ (${ctxData.part_of_speech || 'context'})`,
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
              const mergedSynonyms =
                primary.synonyms && primary.synonyms.length > 0
                  ? primary.synonyms
                  : collectedSenses.find(s => s.synonyms && s.synonyms.length > 0)?.synonyms || null
              const mergedAntonyms =
                primary.antonyms && primary.antonyms.length > 0
                  ? primary.antonyms
                  : collectedSenses.find(s => s.antonyms && s.antonyms.length > 0)?.antonyms || null

              const fallbackWord: DictionaryWord = {
                id: `fallback-${cleanWord}`,
                word: entry?.word || cleanWord,
                word_root: cleanWord,
                phonetic: entry?.phonetic || entry?.phonetics?.find((p: any) => p.text)?.text || null,
                part_of_speech: primary.partOfSpeech,
                difficulty: 'bcs',
                bangla_meaning: primary.banglaMeaning,
                synonyms: mergedSynonyms,
                antonyms: mergedAntonyms,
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

              // Auto-cache into Supabase dictionary so future lookups by any user are instant & free
              if (user) {
                void (async () => {
                  try {
                    const { data: ensuredId, error: rpcErr } = await supabase.rpc('ensure_dictionary_word', {
                      p_word: fallbackWord.word,
                      p_phonetic: fallbackWord.phonetic,
                      p_part_of_speech: fallbackWord.part_of_speech,
                      p_bangla_meaning: fallbackWord.bangla_meaning,
                      p_synonyms: fallbackWord.synonyms,
                      p_antonyms: fallbackWord.antonyms,
                      p_example_en: fallbackWord.example_en,
                    })
                    if (!rpcErr && ensuredId && isMounted) {
                      setWordData(prev => (prev && prev.id === fallbackWord.id ? { ...prev, id: ensuredId } : prev))
                      setIsFallback(false)
                    }
                  } catch {
                    // Non-blocking cache write; ignore errors
                  }
                })()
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

            if (user) {
              const { data: savedRow } = await supabase
                .from('user_words')
                .select('is_saved, note')
                .eq('user_id', user.id)
                .eq('word_id', data.id)
                .maybeSingle()

              if (savedRow && savedRow.is_saved) {
                setIsSaved(true)
                setGuessRevealed(true)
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
  }, [isOpen, cleanWord, user, contextSentence])

  const guessOptions = useMemo(() => {
    if (!wordData?.bangla_meaning) return []
    const correct = wordData.bangla_meaning
    const pool = DISTRACTOR_MEANINGS.filter(d => d !== correct)
    // Deterministic slice based on word length + char codes
    const seed = cleanWord.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0)
    const d1 = pool[seed % pool.length]
    const d2 = pool[(seed + 5) % pool.length]
    const arr = [correct, d1, d2]
    // Rotate order deterministically
    const rot = seed % 3
    return [...arr.slice(rot), ...arr.slice(0, rot)]
  }, [wordData?.bangla_meaning, cleanWord])

  const collocations = useMemo(
    () => (wordData ? buildCollocations(wordData.word, wordData.part_of_speech, contextSentence) : []),
    [wordData, contextSentence]
  )

  const wordFamily = useMemo(
    () => (wordData ? buildWordFamily(wordData.word, wordData.word_root) : []),
    [wordData]
  )

  const playAudio = (textToSpeak?: string) => {
    const t = textToSpeak || cleanWord
    if ('speechSynthesis' in window && t) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(t)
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
        const { error } = await supabase
          .from('user_words')
          .update({ is_saved: false })
          .eq('user_id', user.id)
          .eq('word_id', targetWordId)
        if (error) throw error
        setIsSaved(false)
      } else {
        const { error } = await supabase
          .from('user_words')
          .upsert(
            {
              user_id: user.id,
              word_id: targetWordId,
              source: 'article',
              is_saved: true,
              note: note || null,
              saved_at: new Date().toISOString(),
              assigned_date: new Date().toISOString().split('T')[0],
              leitner_box: 1,
              next_review: new Date().toISOString().split('T')[0],
            },
            { onConflict: 'user_id,word_id' }
          )
        if (error) throw error
        setIsSaved(true)
        onWordSaved?.(wordData.word)
      }
    } catch (err: any) {
      console.error('Error saving word:', err)
      setSaveError('শব্দটি সেভ করা যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।')
    } finally {
      setSaveLoading(false)
    }
  }

  const handleSavePhrase = async (phrase: string) => {
    playAudio(phrase)
    if (!user) return
    try {
      const { data: ensuredRows, error: rpcError } = await supabase.rpc('ensure_dictionary_word', {
        p_word: phrase,
        p_phonetic: null,
        p_part_of_speech: 'phrase',
        p_bangla_meaning: `${wordData?.bangla_meaning || ''} (Collocation)`.trim(),
        p_synonyms: null,
        p_antonyms: null,
        p_example_en: contextSentence || null,
      })
      if (rpcError) return
      const ensured = Array.isArray(ensuredRows) ? ensuredRows[0] : ensuredRows
      if (!ensured?.id) return
      await supabase.from('user_words').upsert(
        {
          user_id: user.id,
          word_id: ensured.id,
          source: 'article',
          is_saved: true,
          saved_at: new Date().toISOString(),
          assigned_date: new Date().toISOString().split('T')[0],
          leitner_box: 1,
          next_review: new Date().toISOString().split('T')[0],
        },
        { onConflict: 'user_id,word_id' }
      )
      setSavedPhraseToast(`"${phrase}" সেভ হয়েছে!`)
      setTimeout(() => setSavedPhraseToast(null), 2200)
    } catch {
      // silent fallback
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

  const sentenceChunks = useMemo(
    () => (contextSentence ? chunkEnglishSentence(contextSentence) : []),
    [contextSentence]
  )

  const wordStability = useMemo(
    () => (wordData?.id ? getWordStability(wordData.id) : 0),
    [wordData?.id]
  )

  if (!isOpen) return null

  const shouldBlurBangla =
    wordStability >= 14 &&
    !revealBlurredBangla &&
    Boolean(wordData?.example_bn || (wordData?.synonyms && wordData.synonyms.length > 0))

  const showGuessGate =
    guessFirstEnabled && !guessRevealed && !isSaved && wordData && /[\u0980-\u09FF]/.test(wordData.bangla_meaning)

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#11231D]/45 backdrop-blur-[2px] animate-fade-in">
      <div className="fixed inset-0" onClick={onClose} />

      <div
        className="relative w-full max-w-lg bg-white rounded-t-[32px] sm:rounded-[32px] p-6 shadow-2xl border border-[#EAE6DC] z-10 animate-slide-up max-h-[86vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}
      >
        {/* Drag handle */}
        <div className="w-11 h-1.5 bg-slate-200 rounded-full mx-auto mb-5 sm:hidden" />

        {/* Close Button (desktop/tablet) */}
        <button
          onClick={onClose}
          className="hidden sm:flex absolute right-5 top-5 p-2 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-700 transition-colors"
          aria-label="Close"
        >
          <X size={18} />
        </button>

        {loading ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-slate-500 text-sm">
            <Loader2 size={28} className="animate-spin text-[#08543F]" />
            <span>শব্দের অর্থ খোঁজা হচ্ছে...</span>
          </div>
        ) : notFound ? (
          <div className="py-8 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-[#FFF5D6] text-[#92580A] flex items-center justify-center mx-auto">
              <Sparkles size={22} />
            </div>
            <h3 className="font-display text-2xl font-extrabold text-[#11231D] capitalize">
              {cleanWord}
            </h3>
            <p className="text-sm text-slate-600 max-w-xs mx-auto">
              এই শব্দটি এখনও ডিকশনারিতে পাওয়া যায়নি।
            </p>
            <button
              onClick={() => playAudio()}
              className="mx-auto px-4 py-2 rounded-full bg-[#DCF69A] text-[#11231D] text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Volume2 size={15} />
              <span>উচ্চারণ শুনুন</span>
            </button>
          </div>
        ) : wordData ? (
          <div className="space-y-4">
            {/* ── Header: Word + POS Pill + Phonetic + Lime Speaker ───── */}
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="font-display text-[28px] font-extrabold text-[#11231D] tracking-tight leading-none">
                    {wordData.word}
                  </h3>
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#08543F] text-white lowercase">
                    {wordData.part_of_speech || 'word'}
                  </span>
                </div>
                <p className="text-xs text-slate-400 mt-1.5 font-medium">
                  {wordData.phonetic || `/${wordData.word}/`}
                </p>
              </div>

              <button
                onClick={() => playAudio()}
                title="উচ্চারণ শুনুন"
                className="w-11 h-11 rounded-full bg-[#DCF69A] hover:bg-[#C6F36B] text-[#11231D] flex items-center justify-center shrink-0 transition-transform active:scale-95"
              >
                <Volume2 size={20} />
              </button>
            </div>

            {/* ── Tagged Phrase Banner ("Word Only" vs "Save Phrase") ── */}
            {matchedPhrase && (
              <div className="p-3.5 rounded-2xl bg-[#E8F5EE] border border-[#BEE3CE] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#08543F]">
                      {matchedPhrase.tag}
                    </span>
                    <p className="font-display text-base font-extrabold text-[#11231D]">
                      {matchedPhrase.phrase}
                    </p>
                    <p className="bn-sm text-xs font-bold text-[#08543F] mt-0.5">
                      {matchedPhrase.bangla}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSavePhrase(matchedPhrase.phrase)}
                    className="px-3.5 py-2 rounded-full bg-[#08543F] text-white text-xs font-extrabold shrink-0 hover:bg-[#064030] transition-colors"
                  >
                    Save Phrase
                  </button>
                </div>
                <div className="inline-flex bg-white p-0.5 rounded-full border border-[#BEE3CE] text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setCaptureMode('phrase')}
                    className={`px-3 py-1 rounded-full transition-colors ${
                      captureMode === 'phrase' ? 'bg-[#08543F] text-white' : 'text-slate-600'
                    }`}
                  >
                    Phrase
                  </button>
                  <button
                    type="button"
                    onClick={() => setCaptureMode('word')}
                    className={`px-3 py-1 rounded-full transition-colors ${
                      captureMode === 'word' ? 'bg-[#08543F] text-white' : 'text-slate-600'
                    }`}
                  >
                    Word Only
                  </button>
                </div>
              </div>
            )}

            {/* ── Guess-First 3-Option MCQ Gate ───────────────────────── */}
            {showGuessGate ? (
              <div className="p-4 rounded-2xl bg-[#FAF9F5] border border-[#EAE6DC] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#08543F]">
                    আগে অনুমান করুন (Guess First)
                  </span>
                  <button
                    onClick={() => setGuessRevealed(true)}
                    className="text-[11px] font-bold text-slate-500 hover:text-[#11231D] underline"
                  >
                    সরাসরি দেখুন
                  </button>
                </div>

                {contextSentence && (
                  <p className="text-xs text-slate-600 leading-relaxed bg-white p-2.5 rounded-xl border border-[#EAE6DC]">
                    {renderBoldWordInSentence(contextSentence, wordData.word)}
                  </p>
                )}

                <div className="space-y-2">
                  {guessOptions.map(opt => {
                    const isPicked = pickedGuess === opt
                    const isRight = opt === wordData.bangla_meaning
                    return (
                      <button
                        key={opt}
                        onClick={() => {
                          setPickedGuess(opt)
                          if (isRight) {
                            setTimeout(() => setGuessRevealed(true), 450)
                          }
                        }}
                        className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-sm font-bold flex items-center justify-between transition-all ${
                          isPicked && isRight
                            ? 'bg-[#E8F5EE] border-[#08543F] text-[#08543F]'
                            : isPicked && !isRight
                              ? 'bg-red-50 border-red-300 text-red-700'
                              : 'bg-white border-[#EAE6DC] hover:border-[#08543F] text-[#11231D]'
                        }`}
                      >
                        <span className="bn-sm">{opt}</span>
                        {isPicked && isRight && <CheckCircle2 size={16} className="text-[#08543F]" />}
                        {isPicked && !isRight && <XCircle size={16} className="text-red-500" />}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : (
              <>
                {/* ── Soft Lime Bangla Meaning Card (Adaptive Blur at high stability) ── */}
                <div className="p-4 rounded-2xl bg-[#EEF8D6]">
                  <span className="text-[11px] font-bold text-[#4A6B1D] block mb-1">
                    {shouldBlurBangla ? 'ইংরেজি সংজ্ঞা (Consolidated · ট্যাপে বাংলা)' : 'বাংলা অর্থ'}
                  </span>
                  {shouldBlurBangla ? (
                    <div className="space-y-2.5">
                      <p className="text-sm font-bold text-[#11231D]">
                        {wordData.example_bn || wordData.synonyms?.join(', ')}
                      </p>
                      <button
                        type="button"
                        onClick={() => setRevealBlurredBangla(true)}
                        className="px-3.5 py-1.5 rounded-full bg-white/80 text-[#08543F] text-xs font-extrabold border border-[#C6F36B]"
                      >
                        বাংলা দেখুন (Tap to reveal)
                      </button>
                    </div>
                  ) : (
                    <p
                      className={`${
                        /[\u0980-\u09FF]/.test(wordData.bangla_meaning)
                          ? 'bn text-xl'
                          : 'font-serif text-base'
                      } font-extrabold text-[#11231D] leading-snug`}
                    >
                      {wordData.bangla_meaning}
                    </p>
                  )}
                </div>

                {/* ── Context Sentence ("এই বাক্যে") + Break Down Sentence ── */}
                {(contextSentence || wordData.example_en) && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-400">
                        এই বাক্যে
                      </span>
                      {sentenceChunks.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setShowSentenceChunks(v => !v)}
                          className="text-[11px] font-bold text-[#08543F] hover:underline"
                        >
                          {showSentenceChunks ? 'সাধারণ বাক্য' : 'বাক্য ভেঙে দেখুন'}
                        </button>
                      )}
                    </div>
                    {showSentenceChunks && sentenceChunks.length > 1 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {sentenceChunks.map((chunk, idx) => (
                          <span
                            key={idx}
                            className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[#11231D] border ${
                              idx % 2 === 0
                                ? 'bg-[#FAF9F5] border-[#EAE6DC]'
                                : 'bg-[#E8F5EE]/60 border-[#BEE3CE]'
                            }`}
                          >
                            {chunk}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[14px] text-slate-700 leading-relaxed">
                        {renderBoldWordInSentence(
                          contextSentence || wordData.example_en || '',
                          wordData.word
                        )}
                      </p>
                    )}
                  </div>
                )}

                {/* ── Common Partners (Collocation) + Phrase Save ─────── */}
                {collocations.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-400">
                        শব্দের সঙ্গী (Collocation) · ট্যাপ করলে সেভ হবে
                      </span>
                      {savedPhraseToast && (
                        <span className="text-[11px] font-bold text-[#08543F]">
                          {savedPhraseToast}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {collocations.map(col => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => handleSavePhrase(col)}
                          className="px-3 py-1.5 rounded-full bg-white border border-[#EAE6DC] hover:border-[#08543F] hover:bg-[#FAF9F5] text-xs font-semibold text-[#11231D] transition-all active:scale-95"
                        >
                          {col}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* ── Synonyms & Antonyms (Always Visible on Main Sheet) ── */}
                {((wordData.synonyms && wordData.synonyms.length > 0) ||
                  (wordData.antonyms && wordData.antonyms.length > 0)) && (
                  <div className="space-y-2 pt-0.5">
                    {wordData.synonyms && wordData.synonyms.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-slate-400 mr-0.5">
                          সমার্থক (Synonyms):
                        </span>
                        {wordData.synonyms.slice(0, 6).map(s => (
                          <span
                            key={s}
                            className="text-xs px-2.5 py-1 rounded-full bg-[#E8F5EE]/70 border border-[#BEE3CE] text-[#08543F] font-semibold"
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                    )}

                    {wordData.antonyms && wordData.antonyms.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-slate-400 mr-0.5">
                          বিপরীত (Antonyms):
                        </span>
                        {wordData.antonyms.slice(0, 6).map(a => (
                          <span
                            key={a}
                            className="text-xs px-2.5 py-1 rounded-full bg-red-50 border border-red-100 text-red-700 font-semibold"
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* ── Primary Action Row: "সেভ করুন" + "আরও অর্থ" ─────── */}
                {saveError && (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                    {saveError}
                  </div>
                )}

                <div className="flex items-center gap-2.5 pt-1">
                  {user ? (
                    <button
                      onClick={handleToggleSave}
                      disabled={saveLoading}
                      className={`flex-1 py-3.5 px-5 rounded-full text-sm font-extrabold flex items-center justify-center gap-2 transition-all active:scale-[0.98] ${
                        isSaved
                          ? 'bg-[#DCF69A] text-[#11231D]'
                          : 'bg-[#08543F] hover:bg-[#064030] text-white'
                      }`}
                    >
                      {saveLoading ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : isSaved ? (
                        <>
                          <BookmarkCheck size={17} />
                          <span>সংরক্ষিত</span>
                        </>
                      ) : (
                        <>
                          <Bookmark size={17} />
                          <span>সেভ করুন</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <Link
                      to="/login"
                      onClick={onClose}
                      className="flex-1 py-3.5 px-5 rounded-full bg-[#08543F] text-white text-sm font-extrabold text-center"
                    >
                      সেভ করতে লগইন করুন
                    </Link>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowMoreMeanings(v => !v)}
                    className="px-4 py-3.5 rounded-full bg-[#F5F4EE] hover:bg-[#EAE6DC] text-[#11231D] text-xs font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors"
                  >
                    <span>আরও অর্থ</span>
                    {showMoreMeanings ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                </div>

                {/* ── Collapsible "আরও অর্থ" Section ──────────────────── */}
                {showMoreMeanings && (
                  <div className="pt-3 border-t border-[#F2EFE7] space-y-3 animate-fade-in">
                    {/* Sense switcher */}
                    {senses.length > 1 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                        {senses.map((s, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setActiveSenseIdx(idx)
                              setWordData({
                                ...wordData,
                                part_of_speech: s.partOfSpeech,
                                bangla_meaning: s.banglaMeaning,
                                synonyms: s.synonyms || null,
                                antonyms: s.antonyms || null,
                                example_en: s.example || null,
                                example_bn: s.englishDef ? `English: ${s.englishDef}` : null,
                              })
                            }}
                            className={`px-3 py-1 rounded-full text-[11px] font-bold border shrink-0 transition-all capitalize ${
                              activeSenseIdx === idx
                                ? 'bg-[#08543F] text-white border-[#08543F]'
                                : 'bg-white text-slate-600 border-[#EAE6DC]'
                            }`}
                          >
                            {s.label}
                          </button>
                        ))}
                      </div>
                    )}

                    {wordData.example_bn && (
                      <p className="text-xs text-slate-600 bg-[#FAF9F5] p-3 rounded-xl border border-[#EAE6DC]">
                        {wordData.example_bn}
                      </p>
                    )}

                    {/* Word Family */}
                    {wordFamily.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold text-slate-500">Word family:</span>
                        {wordFamily.map(f => (
                          <span
                            key={f}
                            className="text-xs px-2.5 py-0.5 rounded-full bg-[#E8F5EE] text-[#08543F] font-semibold"
                          >
                            {f}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Personal Note */}
                    {user && isSaved && (
                      <div className="space-y-2">
                        {!showNoteInput && !note ? (
                          <button
                            onClick={() => setShowNoteInput(true)}
                            className="text-xs font-bold text-[#08543F] inline-flex items-center gap-1"
                          >
                            <Plus size={14} />
                            <span>ব্যক্তিগত নোট যুক্ত করুন</span>
                          </button>
                        ) : (
                          <div className="p-3 rounded-xl bg-[#FAF9F5] border border-[#EAE6DC] space-y-2">
                            <textarea
                              value={note}
                              onChange={e => setNote(e.target.value)}
                              placeholder="যেমন: এই শব্দটি BCS প্রিলিমিনারিতে এসেছিল..."
                              rows={2}
                              className="w-full p-2.5 rounded-lg border border-[#EAE6DC] text-xs text-slate-800 focus:outline-none focus:border-[#08543F] bg-white"
                            />
                            <button
                              onClick={handleUpdateNote}
                              className="w-full py-2 rounded-full bg-[#08543F] text-white text-xs font-bold"
                            >
                              নোট সেভ করুন
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}
