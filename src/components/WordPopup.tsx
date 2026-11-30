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
  onWordSaved?: (
    word: string,
    meta?: {
      tappedForm?: string
      banglaMeaning?: string
      synonyms?: string[]
      antonyms?: string[]
    }
  ) => void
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
  lemma: string,
  contextCollocations?: string[] | null
): string[] {
  const result: string[] = []
  if (Array.isArray(contextCollocations)) {
    contextCollocations.forEach(c => {
      const trimmed = typeof c === 'string' ? c.trim() : ''
      if (trimmed && !result.includes(trimmed)) result.push(trimmed)
    })
  }
  const curated = COMMON_COLLOCATION_MAP[lemma.toLowerCase()]
  if (curated) {
    curated.forEach(c => {
      if (!result.includes(c)) result.push(c)
    })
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
  const [tappedForm, setTappedForm] = useState<string>('')
  const [otherSenses, setOtherSenses] = useState<string[]>([])
  const [contextCollocations, setContextCollocations] = useState<string[] | null>(null)
  const [dragY, setDragY] = useState(0)
  const [dragStartY, setDragStartY] = useState<number | null>(null)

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

    async function fetchContextAnalysis(): Promise<any | null> {
      if (!user || !contextSentence) return null
      const cacheKey = `ctx:${cleanWord}:${contextSentence.slice(0, 80)}`
      try {
        const cached = sessionStorage.getItem(cacheKey)
        if (cached) return JSON.parse(cached)
      } catch {
        // ignore storage errors
      }
      try {
        const invokePromise = supabase.functions.invoke('ai-import-article', {
          body: { mode: 'context_word', word: cleanWord, sentence: contextSentence },
        })
        const timeoutPromise = new Promise<null>(resolve => setTimeout(() => resolve(null), 4000))
        const res = await Promise.race([invokePromise, timeoutPromise])
        if (!res) return null
        const { data: ctxData, error: ctxErr } = res as any
        if (!ctxErr && ctxData && (ctxData.bangla_meaning_for_this_sentence || ctxData.bangla_meaning)) {
          try {
            sessionStorage.setItem(cacheKey, JSON.stringify(ctxData))
          } catch {
            // ignore storage errors
          }
          return ctxData
        }
      } catch {
        // non-blocking
      }
      return null
    }

    async function fetchWithTimeout(url: string, ms = 4000): Promise<Response> {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), ms)
      try {
        return await fetch(url, { signal: controller.signal })
      } finally {
        clearTimeout(timer)
      }
    }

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
      setTappedForm(cleanWord)
      setOtherSenses([])
      setContextCollocations(null)
      setDragY(0)
      setDragStartY(null)

      try {
        // Start contextual analysis in the background without blocking fast DB hits
        const ctxPromise = fetchContextAnalysis()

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

        if (data) {
          const baseRow = data as DictionaryWord
          if (isMounted) {
            setTappedForm(cleanWord)
            setWordData({
              ...baseRow,
              synonyms: baseRow.synonyms ? baseRow.synonyms.slice(0, 3) : null,
              antonyms: baseRow.antonyms ? baseRow.antonyms.slice(0, 2) : null,
            })
            setIsFallback(false)

            if (user) {
              const { data: savedRow } = await supabase
                .from('user_words')
                .select('is_saved, note')
                .eq('user_id', user.id)
                .eq('word_id', baseRow.id)
                .maybeSingle()

              if (savedRow && savedRow.is_saved) {
                setIsSaved(true)
                setGuessRevealed(true)
                if (savedRow.note) setNote(savedRow.note)
              }
            }
          }

          // Smoothly upgrade meaning/synonyms/collocations if contextual AI returns
          void ctxPromise.then(ctxData => {
            if (!isMounted || !ctxData) return
            const ctxMeaning = ctxData.bangla_meaning_for_this_sentence || ctxData.bangla_meaning || null
            if (!ctxMeaning) return
            const ctxLemma = ctxData.lemma ? String(ctxData.lemma).trim().toLowerCase() : ''
            const ctxPos = ctxData.pos || ctxData.part_of_speech || null
            const ctxOtherSenses: string[] = Array.isArray(ctxData.bangla_other_senses)
              ? ctxData.bangla_other_senses.filter((s: any) => typeof s === 'string' && s.trim() && s !== ctxMeaning)
              : []
            if (baseRow.bangla_meaning && baseRow.bangla_meaning !== ctxMeaning && !ctxOtherSenses.includes(baseRow.bangla_meaning)) {
              ctxOtherSenses.unshift(baseRow.bangla_meaning)
            }
            const ctxSyns = Array.isArray(ctxData.synonyms) && ctxData.synonyms.length > 0 ? ctxData.synonyms.slice(0, 3) : null
            const ctxAnts = Array.isArray(ctxData.antonyms) && ctxData.antonyms.length > 0 ? ctxData.antonyms.slice(0, 2) : null
            const ctxCols = Array.isArray(ctxData.collocations) && ctxData.collocations.length > 0 ? ctxData.collocations.slice(0, 3) : null

            setTappedForm(ctxData.form || cleanWord)
            setOtherSenses(ctxOtherSenses)
            setContextCollocations(ctxCols)
            setWordData(prev =>
              prev
                ? {
                    ...prev,
                    word: ctxLemma || prev.word,
                    word_root: ctxLemma || prev.word_root || prev.word,
                    part_of_speech: ctxPos || prev.part_of_speech,
                    bangla_meaning: ctxMeaning,
                    synonyms: ctxSyns || prev.synonyms,
                    antonyms: ctxAnts || prev.antonyms,
                    example_en: contextSentence || prev.example_en,
                    example_bn: ctxData.english_definition ? `English: ${ctxData.english_definition}` : prev.example_bn,
                  }
                : prev
            )
          })
          return
        }

        // Not in Supabase dictionary yet -> run contextual AI + external dictionary + translation + Datamuse synonyms in parallel
        const ctxData = await ctxPromise
        const ctxLemma = ctxData?.lemma ? String(ctxData.lemma).trim().toLowerCase() : ''

        if (ctxLemma && ctxLemma !== cleanWord) {
          const { data: lemmaData } = await supabase
            .from('dictionary')
            .select('*')
            .ilike('word', ctxLemma)
            .maybeSingle()
          data = lemmaData
        }

        const ctxMeaning = ctxData?.bangla_meaning_for_this_sentence || ctxData?.bangla_meaning || null
        const ctxPos = ctxData?.pos || ctxData?.part_of_speech || null
        const ctxOtherSenses: string[] = Array.isArray(ctxData?.bangla_other_senses)
          ? ctxData.bangla_other_senses.filter((s: any) => typeof s === 'string' && s.trim() && s !== ctxMeaning)
          : []
        const ctxSyns: string[] | null = Array.isArray(ctxData?.synonyms) && ctxData.synonyms.length > 0
          ? ctxData.synonyms.slice(0, 3)
          : null
        const ctxAnts: string[] | null = Array.isArray(ctxData?.antonyms) && ctxData.antonyms.length > 0
          ? ctxData.antonyms.slice(0, 2)
          : null
        const ctxCols: string[] | null = Array.isArray(ctxData?.collocations) && ctxData.collocations.length > 0
          ? ctxData.collocations.slice(0, 3)
          : null

        if (data) {
          const baseRow = data as DictionaryWord
          const mergedOtherSenses = [...ctxOtherSenses]
          if (ctxMeaning && baseRow.bangla_meaning && baseRow.bangla_meaning !== ctxMeaning) {
            if (!mergedOtherSenses.includes(baseRow.bangla_meaning)) {
              mergedOtherSenses.unshift(baseRow.bangla_meaning)
            }
          }

          const effectiveWord: DictionaryWord = ctxMeaning
            ? {
                ...baseRow,
                word: ctxLemma || baseRow.word,
                word_root: ctxLemma || baseRow.word_root || baseRow.word,
                part_of_speech: ctxPos || baseRow.part_of_speech,
                bangla_meaning: ctxMeaning,
                synonyms: ctxSyns || (baseRow.synonyms ? baseRow.synonyms.slice(0, 3) : null),
                antonyms: ctxAnts || null,
                example_en: contextSentence || baseRow.example_en,
                example_bn: ctxData?.english_definition
                  ? `English: ${ctxData.english_definition}`
                  : baseRow.example_bn,
              }
            : {
                ...baseRow,
                synonyms: baseRow.synonyms ? baseRow.synonyms.slice(0, 3) : null,
                antonyms: baseRow.antonyms ? baseRow.antonyms.slice(0, 2) : null,
              }

          if (isMounted) {
            setTappedForm(ctxData?.form || cleanWord)
            setOtherSenses(mergedOtherSenses)
            setContextCollocations(ctxCols)
            setWordData(effectiveWord)
            setIsFallback(false)

            if (user) {
              const { data: savedRow } = await supabase
                .from('user_words')
                .select('is_saved, note')
                .eq('user_id', user.id)
                .eq('word_id', baseRow.id)
                .maybeSingle()

              if (savedRow && savedRow.is_saved) {
                setIsSaved(true)
                setGuessRevealed(true)
                if (savedRow.note) setNote(savedRow.note)
              }
            }
          }
          return
        }

        // Not in Supabase dictionary yet -> fetch external dictionary + translation + Datamuse synonyms/antonyms
        try {
          const lookupTarget = ctxLemma || cleanWord
          const results = await Promise.allSettled([
            fetchWithTimeout(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(lookupTarget)}`, 4000),
            fetchWithTimeout(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(lookupTarget)}&langpair=en|bn`, 4000),
            !ctxSyns
              ? fetchWithTimeout(`https://api.datamuse.com/words?rel_syn=${encodeURIComponent(lookupTarget)}&max=3`, 2500)
              : Promise.resolve(null),
            !ctxAnts
              ? fetchWithTimeout(`https://api.datamuse.com/words?rel_ant=${encodeURIComponent(lookupTarget)}&max=2`, 2500)
              : Promise.resolve(null),
          ])
          const dictRes = results[0]
          const transRes = results[1]
          const dmSynRes = results[2]
          const dmAntRes = results[3]

          let dmSyns: string[] = []
          if (dmSynRes.status === 'fulfilled' && dmSynRes.value && dmSynRes.value.ok) {
            const arr = await dmSynRes.value.json()
            if (Array.isArray(arr)) {
              dmSyns = arr.map((x: any) => x?.word).filter((w: any) => typeof w === 'string').slice(0, 3)
            }
          }
          let dmAnts: string[] = []
          if (dmAntRes.status === 'fulfilled' && dmAntRes.value && dmAntRes.value.ok) {
            const arr = await dmAntRes.value.json()
            if (Array.isArray(arr)) {
              dmAnts = arr.map((x: any) => x?.word).filter((w: any) => typeof w === 'string').slice(0, 2)
            }
          }

          let entry: any = null
          if (dictRes.status === 'fulfilled' && dictRes.value.ok) {
            const json = await dictRes.value.json()
            entry = Array.isArray(json) ? json[0] : null
          }

          let banglaText: string | null = null
          if (transRes.status === 'fulfilled' && transRes.value.ok) {
            const tJson = await transRes.value.json()
            const translated = tJson?.responseData?.translatedText?.trim()
            if (translated && translated.toLowerCase() !== lookupTarget) {
              banglaText = translated
            }
          }

          const collectedSenses: WordSense[] = []

          if (ctxMeaning) {
            collectedSenses.push({
              label: `প্রসঙ্গ (${ctxPos || 'context'})`,
              partOfSpeech: ctxPos || 'word',
              banglaMeaning: ctxMeaning,
              englishDef: ctxData?.english_definition || '',
              example: contextSentence || null,
              synonyms: ctxSyns,
              antonyms: ctxAnts,
              isContext: true,
            })
          }

          ;(entry?.meanings || []).forEach((m: any) => {
            const def = m?.definitions?.[0]
            if (!def?.definition) return
            const syns = Array.from(
              new Set([...(m.synonyms || []), ...(def.synonyms || [])])
            ).slice(0, 3) as string[]
            const ants = Array.from(
              new Set([...(m.antonyms || []), ...(def.antonyms || [])])
            ).slice(0, 2) as string[]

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
            const lemmaWord = ctxLemma || entry?.word || cleanWord
            const mergedSynonyms =
              (primary.isContext
                ? primary.synonyms
                : primary.synonyms && primary.synonyms.length > 0
                  ? primary.synonyms
                  : collectedSenses.find(s => s.synonyms && s.synonyms.length > 0)?.synonyms) ||
              (dmSyns.length > 0 ? dmSyns : null)
            const mergedAntonyms =
              (primary.isContext
                ? primary.antonyms
                : primary.antonyms && primary.antonyms.length > 0
                  ? primary.antonyms
                  : collectedSenses.find(s => s.antonyms && s.antonyms.length > 0)?.antonyms) ||
              (dmAnts.length > 0 ? dmAnts : null)

            const fallbackWord: DictionaryWord = {
              id: `fallback-${lemmaWord}`,
              word: lemmaWord,
              word_root: lemmaWord,
              phonetic: entry?.phonetic || entry?.phonetics?.find((p: any) => p.text)?.text || null,
              part_of_speech: primary.partOfSpeech,
              difficulty: 'bcs',
              bangla_meaning: primary.banglaMeaning,
              synonyms: mergedSynonyms ? mergedSynonyms.slice(0, 3) : null,
              antonyms: mergedAntonyms ? mergedAntonyms.slice(0, 2) : null,
              example_en: primary.example || null,
              example_bn: primary.englishDef ? `English: ${primary.englishDef}` : null,
              topic: 'general',
              created_at: new Date().toISOString(),
            }
            if (isMounted) {
              setTappedForm(ctxData?.form || cleanWord)
              setOtherSenses(ctxOtherSenses)
              setContextCollocations(ctxCols)
              setSenses(collectedSenses)
              setActiveSenseIdx(0)
              setWordData(fallbackWord)
              setIsFallback(true)
            }

            // Auto-cache lemma into Supabase dictionary so future lookups are instant
            if (user) {
              void (async () => {
                try {
                  const { data: ensuredRows, error: rpcErr } = await supabase.rpc('ensure_dictionary_word', {
                    p_word: fallbackWord.word,
                    p_phonetic: fallbackWord.phonetic,
                    p_part_of_speech: fallbackWord.part_of_speech,
                    p_bangla_meaning: fallbackWord.bangla_meaning,
                    p_synonyms: fallbackWord.synonyms,
                    p_antonyms: fallbackWord.antonyms,
                    p_example_en: fallbackWord.example_en,
                  })
                  const ensured = Array.isArray(ensuredRows) ? ensuredRows[0] : ensuredRows
                  if (!rpcErr && ensured?.id && isMounted) {
                    setWordData(prev =>
                      prev && prev.id === fallbackWord.id ? { ...prev, id: ensured.id } : prev
                    )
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

        if (isMounted) {
          setWordData(null)
          setNotFound(true)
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
    () => (wordData ? buildCollocations(wordData.word_root || wordData.word, contextCollocations) : []),
    [wordData, contextCollocations]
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
      const lemmaWord = wordData.word_root || wordData.word

      if (isFallback || targetWordId.startsWith('fallback-')) {
        const { data: ensuredRows, error: rpcError } = await supabase.rpc('ensure_dictionary_word', {
          p_word: lemmaWord,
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
        const formNote =
          tappedForm && tappedForm.toLowerCase() !== lemmaWord.toLowerCase()
            ? `${tappedForm}${contextSentence ? ` — "${contextSentence}"` : ''}`
            : contextSentence || null
        const effectiveNote = note.trim() || formNote

        const { error } = await supabase
          .from('user_words')
          .upsert(
            {
              user_id: user.id,
              word_id: targetWordId,
              source: 'article',
              is_saved: true,
              note: effectiveNote,
              saved_at: new Date().toISOString(),
              assigned_date: new Date().toISOString().split('T')[0],
              leitner_box: 1,
              next_review: new Date().toISOString().split('T')[0],
            },
            { onConflict: 'user_id,word_id' }
          )
        if (error) throw error
        if (effectiveNote && !note.trim()) setNote(effectiveNote)
        setIsSaved(true)
        onWordSaved?.(lemmaWord, {
          tappedForm: tappedForm || undefined,
          banglaMeaning: wordData.bangla_meaning || undefined,
          synonyms: Array.isArray(wordData.synonyms) ? wordData.synonyms : undefined,
          antonyms: Array.isArray(wordData.antonyms) ? wordData.antonyms : undefined,
        })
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
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#11231D]/45 backdrop-blur-[2px] animate-fade-in"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg bg-white rounded-t-[28px] sm:rounded-[28px] px-5 pt-3 sm:pt-5 pb-6 shadow-2xl border border-b-0 sm:border-b border-[#EAE6DC] z-10 animate-slide-up max-h-[60vh] sm:max-h-[75vh] overflow-y-auto overscroll-contain transition-transform"
        style={dragY > 0 ? { transform: `translateY(${dragY}px)` } : undefined}
        onClick={e => e.stopPropagation()}
        onTouchStart={e => setDragStartY(e.touches[0].clientY)}
        onTouchMove={e => {
          if (dragStartY === null) return
          const delta = e.touches[0].clientY - dragStartY
          if (delta > 0 && e.currentTarget.scrollTop <= 0) {
            setDragY(delta)
          }
        }}
        onTouchEnd={() => {
          if (dragY > 80) {
            onClose()
          }
          setDragY(0)
          setDragStartY(null)
        }}
      >
        {/* Drag handle (mobile bottom sheet only) */}
        <div className="w-11 h-1.5 bg-slate-300 rounded-full mx-auto mb-3 cursor-grab sm:hidden" />

        {/* Close Button: top-right 44x44 touch target on all screens */}
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 w-11 h-11 rounded-full hover:bg-slate-100 active:bg-slate-200 text-slate-600 hover:text-[#11231D] flex items-center justify-center transition-colors z-20"
          aria-label="Close"
        >
          <X size={20} />
        </button>

        {loading ? (
          <div className="py-10 flex flex-col items-center justify-center gap-3 text-slate-600 text-sm">
            <Loader2 size={28} className="animate-spin text-[#08543F]" />
            <span>শব্দের অর্থ খোঁজা হচ্ছে...</span>
          </div>
        ) : notFound ? (
          <div className="py-6 text-center space-y-3 pr-8">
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
          <div className="space-y-3.5">
            {/* ── Header: Word + Inline Speaker + POS Pill + IPA (with right padding for 44x44 X button) ── */}
            <div className="pr-12">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-display text-[26px] font-extrabold text-[#11231D] tracking-tight leading-none">
                  {tappedForm && tappedForm.toLowerCase() !== wordData.word.toLowerCase()
                    ? tappedForm
                    : wordData.word}
                </h3>
                <button
                  type="button"
                  onClick={() => playAudio(tappedForm || wordData.word)}
                  title="উচ্চারণ শুনুন"
                  aria-label="উচ্চারণ শুনুন"
                  className="w-9 h-9 rounded-full bg-[#DCF69A] hover:bg-[#C6F36B] text-[#11231D] flex items-center justify-center shrink-0 transition-transform active:scale-95"
                >
                  <Volume2 size={17} />
                </button>
                {senses.length > 1 ? (
                  <div className="flex items-center gap-1.5 flex-wrap">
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
                            synonyms: s.synonyms ? s.synonyms.slice(0, 3) : null,
                            antonyms: s.antonyms ? s.antonyms.slice(0, 2) : null,
                            example_en: s.example || null,
                            example_bn: s.englishDef ? `English: ${s.englishDef}` : null,
                          })
                        }}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all lowercase ${
                          activeSenseIdx === idx
                            ? 'bg-[#08543F] text-white'
                            : 'bg-[#F5F4EE] text-slate-700 border border-[#EAE6DC] hover:border-[#08543F]'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#08543F] text-white lowercase">
                    {wordData.part_of_speech || 'word'}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                <p className="text-xs text-slate-600 font-medium">
                  {wordData.phonetic || `/${wordData.word}/`}
                </p>
                {tappedForm && tappedForm.toLowerCase() !== wordData.word.toLowerCase() && (
                  <span className="text-xs font-semibold text-slate-600">
                    · মূল শব্দ: <strong className="text-[#11231D]">{wordData.word}</strong>
                  </span>
                )}
              </div>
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
                    className="text-[11px] font-bold text-slate-600 hover:text-[#11231D] underline"
                  >
                    সরাসরি দেখুন
                  </button>
                </div>

                {contextSentence && (
                  <p className="text-xs text-slate-700 leading-relaxed bg-white p-2.5 rounded-xl border border-[#EAE6DC]">
                    {renderBoldWordInSentence(contextSentence, tappedForm || wordData.word)}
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
                <div className="p-3.5 rounded-2xl bg-[#EEF8D6]">
                  <span className="text-[11px] font-bold text-[#355013] block mb-1">
                    {shouldBlurBangla ? 'ইংরেজি সংজ্ঞা (Consolidated · ট্যাপে বাংলা)' : 'এই বাক্যে বাংলা অর্থ'}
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
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-600">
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
                          tappedForm || wordData.word
                        )}
                      </p>
                    )}
                  </div>
                )}

                {/* ── Synonyms & Antonyms (Default Main View) ─────────── */}
                {((wordData.synonyms && wordData.synonyms.length > 0) ||
                  (wordData.antonyms && wordData.antonyms.length > 0)) && (
                  <div className="space-y-1.5 pt-0.5">
                    {wordData.synonyms && wordData.synonyms.length > 0 && (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-slate-600 mr-0.5">
                          সমার্থক (Synonyms):
                        </span>
                        {wordData.synonyms.slice(0, 3).map(s => (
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
                        <span className="text-[11px] font-bold text-slate-600 mr-0.5">
                          বিপরীত (Antonyms):
                        </span>
                        {wordData.antonyms.slice(0, 2).map(a => (
                          <span
                            key={a}
                            className="text-xs px-2.5 py-1 rounded-full bg-[#F5F4EE] border border-[#DEDAD0] text-[#2F3E38] font-semibold"
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* ── Primary Action Row: "সেভ করুন" / "সেভ হয়েছে ✓ · পূর্বাবস্থা" + "আরও অর্থ" ── */}
                {saveError && (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                    {saveError}
                  </div>
                )}

                <div className="flex items-center gap-2.5 pt-1">
                  {user ? (
                    isSaved ? (
                      <div className="flex-1 py-3 px-4 rounded-full bg-[#DCF69A] text-[#11231D] text-sm font-extrabold flex items-center justify-center gap-2">
                        {saveLoading ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <>
                            <BookmarkCheck size={17} />
                            <span>সেভ হয়েছে ✓</span>
                            <span className="text-slate-500">·</span>
                            <button
                              type="button"
                              onClick={handleToggleSave}
                              className="text-xs font-extrabold text-[#08543F] underline hover:text-[#11231D]"
                            >
                              পূর্বাবস্থা
                            </button>
                          </>
                        )}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleToggleSave}
                        disabled={saveLoading}
                        className="flex-1 py-3.5 px-5 rounded-full bg-[#08543F] hover:bg-[#064030] text-white text-sm font-extrabold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                      >
                        {saveLoading ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <>
                            <Bookmark size={17} />
                            <span>সেভ করুন</span>
                          </>
                        )}
                      </button>
                    )
                  ) : (
                    <Link
                      to="/login"
                      onClick={onClose}
                      className="flex-1 py-3.5 px-5 rounded-full bg-[#08543F] text-white text-sm font-extrabold text-center"
                    >
                      সেভ করতে লগইন করুন
                    </Link>
                  )}

                  {(otherSenses.length > 0 ||
                    collocations.length > 0 ||
                    Boolean(wordData.example_bn) ||
                    wordFamily.length > 0 ||
                    Boolean(user && isSaved)) && (
                    <button
                      type="button"
                      onClick={() => setShowMoreMeanings(v => !v)}
                      className="px-4 py-3.5 rounded-full bg-[#F5F4EE] hover:bg-[#EAE6DC] text-[#11231D] text-xs font-extrabold inline-flex items-center gap-1 shrink-0 transition-colors"
                    >
                      <span>আরও অর্থ</span>
                      {showMoreMeanings ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                  )}
                </div>

                {/* ── Collapsible "আরও অর্থ" Section ──────────────────── */}
                {showMoreMeanings && (
                  <div className="pt-3 border-t border-[#F2EFE7] space-y-3 animate-fade-in">
                    {/* Other Bangla senses of the lemma */}
                    {otherSenses.length > 0 && (
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-bold text-slate-600 block">
                          অন্যান্য অর্থ ({wordData.word}):
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {otherSenses.map((meaning, idx) => (
                            <span
                              key={idx}
                              className="bn-sm text-xs px-2.5 py-1 rounded-full bg-[#FAF9F5] border border-[#EAE6DC] text-[#11231D] font-semibold"
                            >
                              {meaning}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Collocations (sentence phrase + real lemma collocations) */}
                    {collocations.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold text-slate-600">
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
