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
import { useDailySummary } from '../hooks/useDailySummary'
import { chunkEnglishSentence, type PhraseEntry } from '../lib/phraseTagger'
import { getWordStability } from '../lib/fsrsScheduler'
import {
  saveWordFromReading,
  unsaveWordFromReading,
  type WordOriginInput,
  type WordOriginType,
} from '../lib/wordRevisionRpc'
import { Skeleton } from './ui/Skeleton'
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
  origin?: WordOriginInput | null
  sourceTitle?: string | null
  sourceType?: string | null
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
      <strong key={i} className="font-semibold text-brand">
        {part}
      </strong>
    ) : (
      <span key={i}>{part}</span>
    )
  )
}

function resolveWordOrigin(
  origin: WordOriginInput | null | undefined,
  sourceType: string | null | undefined,
  sourceTitle: string | null | undefined,
  contextSentence: string | null | undefined,
): WordOriginInput {
  if (origin) {
    return {
      ...origin,
      contextSentence: origin.contextSentence ?? (contextSentence?.trim() || null),
    }
  }
  const normalizedType: WordOriginType =
    sourceType === 'book' ||
    sourceType === 'newspaper' ||
    sourceType === 'journal' ||
    sourceType === 'passage' ||
    sourceType === 'wotd'
      ? sourceType
      : 'newspaper'
  const cleanTitle = sourceTitle?.trim() || 'Reading Practice'
  return {
    originType: normalizedType,
    originId:
      normalizedType === 'wotd'
        ? 'wotd'
        : cleanTitle.toLowerCase().replace(/\s+/g, '-').slice(0, 64) || 'reading',
    originTitle: cleanTitle,
    publication: normalizedType === 'newspaper' ? cleanTitle : null,
    contextSentence: contextSentence?.trim() || null,
  }
}

export default function WordPopup({
  word,
  contextSentence,
  matchedPhrase,
  origin,
  sourceTitle,
  sourceType,
  isOpen,
  onClose,
  onWordSaved,
}: WordPopupProps) {
  const { user } = useAuth()
  const { refresh: refreshSummary } = useDailySummary()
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

      const resolvedOrigin = resolveWordOrigin(
        origin,
        sourceType,
        sourceTitle,
        contextSentence,
      )

      if (isSaved) {
        await unsaveWordFromReading(targetWordId, {
          originType: resolvedOrigin.originType,
          originId: resolvedOrigin.originId,
        })
        setIsSaved(false)
        void refreshSummary()
      } else {
        await saveWordFromReading(
          targetWordId,
          resolvedOrigin,
          note.trim() || null,
        )
        setIsSaved(true)
        onWordSaved?.(lemmaWord, {
          tappedForm: tappedForm || undefined,
          banglaMeaning: wordData.bangla_meaning || undefined,
          synonyms: Array.isArray(wordData.synonyms) ? wordData.synonyms : undefined,
          antonyms: Array.isArray(wordData.antonyms) ? wordData.antonyms : undefined,
        })
        void refreshSummary()
      }
    } catch (err: unknown) {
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
      const resolvedOrigin = resolveWordOrigin(
        origin,
        sourceType,
        sourceTitle,
        contextSentence,
      )
      await saveWordFromReading(ensured.id, resolvedOrigin, null)
      void refreshSummary()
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

  const englishDefText = wordData?.example_bn?.replace(/^English:\s*/i, '').trim() || ''

  return (
    <>
      {/* Scrim */}
      <div
        className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Tactile Bottom Sheet Container */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={wordData?.word || cleanWord || 'Word details'}
        className="fixed inset-x-0 bottom-0 z-50 mx-auto max-w-lg rounded-t-[28px] bg-surface text-ink border-t border-ink/10 shadow-e3 max-h-[70vh] overflow-y-auto overscroll-contain px-5 pt-3 pb-[max(20px,env(safe-area-inset-bottom))] sheet-in transition-transform"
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
        {/* Grab Handle */}
        <div className="w-10 h-1 rounded-full bg-ink/15 mx-auto mb-4 cursor-grab" />

        {loading ? (
          <div className="py-2 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-2">
                <Skeleton className="h-8 w-44" />
                <Skeleton className="h-5 w-24 rounded-full" />
              </div>
              <div className="flex items-center gap-2">
                <Skeleton className="w-11 h-11 rounded-full" />
                <Skeleton className="w-10 h-10 rounded-full" />
              </div>
            </div>
            <Skeleton className="h-7 w-3/4" />
            <Skeleton className="h-14 w-full rounded-card" />
            <Skeleton className="h-12 w-full rounded-full" />
          </div>
        ) : notFound ? (
          <div className="py-4 space-y-4 text-center">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 rounded-full hover:bg-surface-2 text-ink-3 hover:text-ink flex items-center justify-center press"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <div className="w-12 h-12 rounded-2xl bg-gold-soft text-gold-ink flex items-center justify-center mx-auto">
              <Sparkles size={22} />
            </div>
            <h3 className="font-serif text-2xl font-semibold text-ink capitalize">
              {cleanWord}
            </h3>
            <p className="text-sm text-ink-2 max-w-xs mx-auto">
              এই শব্দটি এখনও ডিকশনারিতে পাওয়া যায়নি।
            </p>
            <button
              type="button"
              onClick={() => playAudio()}
              className="mx-auto px-4 py-2 rounded-full bg-brand-50 text-brand text-xs font-semibold inline-flex items-center gap-1.5 press"
            >
              <Volume2 size={15} />
              <span>উচ্চারণ শুনুন</span>
            </button>
          </div>
        ) : wordData ? (
          <div>
            {/* 1. Header Row */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <h3 className="font-serif font-semibold text-[28px] sm:text-[32px] leading-tight text-ink break-words">
                    {tappedForm && tappedForm.toLowerCase() !== wordData.word.toLowerCase()
                      ? tappedForm
                      : wordData.word}
                  </h3>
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
                          className={`px-2.5 py-0.5 rounded-full text-xs font-medium lowercase transition-colors press ${
                            activeSenseIdx === idx
                              ? 'bg-brand text-white'
                              : 'bg-surface-2 text-ink-2 hover:text-ink'
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <span className="bg-surface-2 text-ink-2 text-xs font-medium px-2.5 py-0.5 rounded-full lowercase">
                      {wordData.part_of_speech || 'word'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2 mt-1 flex-wrap text-xs text-ink-3">
                  <span>{wordData.phonetic || `/${wordData.word}/`}</span>
                  {tappedForm && tappedForm.toLowerCase() !== wordData.word.toLowerCase() && (
                    <span>
                      · মূল শব্দ: <strong className="font-semibold text-ink">{wordData.word}</strong>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => playAudio(tappedForm || wordData.word)}
                  title="উচ্চারণ শুনুন"
                  aria-label="উচ্চারণ শুনুন"
                  className="w-11 h-11 rounded-full bg-brand-50 text-brand flex items-center justify-center press shrink-0"
                >
                  <Volume2 size={18} />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-10 h-10 rounded-full hover:bg-surface-2 text-ink-3 hover:text-ink flex items-center justify-center press shrink-0"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            {/* Tagged Phrase Banner ("Word Only" vs "Save Phrase") */}
            {matchedPhrase && (
              <div className="mt-3 p-3.5 rounded-card bg-brand-50 border border-brand/20 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-brand">
                      {matchedPhrase.tag}
                    </span>
                    <p className="font-serif text-base font-semibold text-ink">
                      {matchedPhrase.phrase}
                    </p>
                    <p className="text-xs font-semibold text-brand mt-0.5">
                      {matchedPhrase.bangla}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSavePhrase(matchedPhrase.phrase)}
                    className="px-3.5 py-2 rounded-full bg-brand text-white text-xs font-semibold shrink-0 press"
                  >
                    Save Phrase
                  </button>
                </div>
                <div className="inline-flex bg-surface p-0.5 rounded-full border border-brand/20 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setCaptureMode('phrase')}
                    className={`px-3 py-1 rounded-full transition-colors ${
                      captureMode === 'phrase' ? 'bg-brand text-white' : 'text-ink-2'
                    }`}
                  >
                    Phrase
                  </button>
                  <button
                    type="button"
                    onClick={() => setCaptureMode('word')}
                    className={`px-3 py-1 rounded-full transition-colors ${
                      captureMode === 'word' ? 'bg-brand text-white' : 'text-ink-2'
                    }`}
                  >
                    Word Only
                  </button>
                </div>
              </div>
            )}

            {/* Guess-First 3-Option MCQ Gate */}
            {showGuessGate ? (
              <div className="mt-4 p-4 rounded-card bg-paper border border-ink/10 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-brand">
                    আগে অনুমান করুন (Guess First)
                  </span>
                  <button
                    type="button"
                    onClick={() => setGuessRevealed(true)}
                    className="text-xs font-semibold text-ink-3 hover:text-ink underline"
                  >
                    সরাসরি দেখুন
                  </button>
                </div>

                {contextSentence && (
                  <p className="font-serif text-xs text-ink-2 leading-relaxed bg-surface p-3 rounded-xl border border-ink/10">
                    {renderBoldWordInSentence(contextSentence, tappedForm || wordData.word)}
                  </p>
                )}

                <div className="space-y-2">
                  {guessOptions.map(opt => {
                    const isPicked = pickedGuess === opt
                    const isRight = opt === wordData.bangla_meaning
                    return (
                      <button
                        type="button"
                        key={opt}
                        onClick={() => {
                          setPickedGuess(opt)
                          if (isRight) {
                            setTimeout(() => setGuessRevealed(true), 450)
                          }
                        }}
                        className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-sm font-medium flex items-center justify-between transition-all press ${
                          isPicked && isRight
                            ? 'bg-leaf-soft border-brand text-brand-900'
                            : isPicked && !isRight
                              ? 'bg-terra-soft border-terra text-terra shake'
                              : 'bg-surface border-ink/10 hover:border-brand/40 text-ink'
                        }`}
                      >
                        <span>{opt}</span>
                        {isPicked && isRight && <CheckCircle2 size={16} className="text-brand shrink-0" />}
                        {isPicked && !isRight && <XCircle size={16} className="text-terra shrink-0" />}
                      </button>
                    )
                  })}
                </div>
              </div>
            ) : (
              <>
                {/* 2. Bangla Meaning (Visual Hero) */}
                {shouldBlurBangla ? (
                  <div className="mt-3 p-3.5 rounded-card bg-paper border border-ink/10 space-y-2.5">
                    <p className="text-sm font-medium text-ink-2">
                      {englishDefText || wordData.synonyms?.join(', ')}
                    </p>
                    <button
                      type="button"
                      onClick={() => setRevealBlurredBangla(true)}
                      className="px-3.5 py-1.5 rounded-full bg-surface text-brand text-xs font-semibold border border-brand/20 press"
                    >
                      বাংলা দেখুন (Tap to reveal)
                    </button>
                  </div>
                ) : (
                  <p className="font-sans font-semibold text-xl sm:text-[22px] leading-[1.6] text-brand-900 mt-3">
                    {wordData.bangla_meaning}
                  </p>
                )}

                {/* 3. English Definition (if available) */}
                {!shouldBlurBangla && englishDefText && (
                  <p className="text-sm text-ink-2 leading-relaxed mt-1.5">
                    {englishDefText}
                  </p>
                )}

                {/* 4. Context Sentence (if available) */}
                {(contextSentence || wordData.example_en) && (
                  <div className="mt-4">
                    {sentenceChunks.length > 1 && (
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[11px] font-medium text-ink-3">এই বাক্যে</span>
                        <button
                          type="button"
                          onClick={() => setShowSentenceChunks(v => !v)}
                          className="text-[11px] font-semibold text-brand hover:underline"
                        >
                          {showSentenceChunks ? 'সাধারণ বাক্য' : 'বাক্য ভেঙে দেখুন'}
                        </button>
                      </div>
                    )}
                    {showSentenceChunks && sentenceChunks.length > 1 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {sentenceChunks.map((chunk, idx) => (
                          <span
                            key={idx}
                            className={`px-2.5 py-1 rounded-xl text-xs font-medium text-ink border ${
                              idx % 2 === 0
                                ? 'bg-paper border-ink/10'
                                : 'bg-brand-50 border-brand/20'
                            }`}
                          >
                            {chunk}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <p className="border-l-[3px] border-brand pl-3 py-0.5 font-serif text-[15px] leading-relaxed text-ink-2">
                        {renderBoldWordInSentence(
                          contextSentence || wordData.example_en || '',
                          tappedForm || wordData.word
                        )}
                      </p>
                    )}
                  </div>
                )}

                {/* 5. Synonyms (up to 4 chips) */}
                {wordData.synonyms && wordData.synonyms.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    {wordData.synonyms.slice(0, 4).map(s => (
                      <span
                        key={s}
                        className="bg-surface-2 text-ink-2 text-xs font-medium px-2.5 py-1 rounded-full"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                )}

                {saveError && (
                  <div className="mt-3 p-2.5 rounded-xl bg-terra-soft border border-terra/25 text-xs text-terra">
                    {saveError}
                  </div>
                )}

                {/* 6. Primary Save Action (full-width, bottom) */}
                {user ? (
                  isSaved ? (
                    <div className="mt-5 w-full h-12 rounded-full bg-leaf-soft text-brand-900 border border-brand/20 font-semibold flex items-center justify-center gap-2 text-sm">
                      {saveLoading ? (
                        <Loader2 size={16} className="animate-spin" />
                      ) : (
                        <>
                          <BookmarkCheck size={17} />
                          <span>সেভ হয়েছে ✓</span>
                          <span className="opacity-50">·</span>
                          <button
                            type="button"
                            onClick={handleToggleSave}
                            className="text-xs font-semibold text-brand underline hover:text-brand-900"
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
                      className="mt-5 w-full h-12 rounded-full bg-brand text-white font-semibold shadow-e1 press flex items-center justify-center gap-2 text-sm disabled:opacity-60"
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
                    className="mt-5 w-full h-12 rounded-full bg-brand text-white font-semibold shadow-e1 press flex items-center justify-center text-sm"
                  >
                    সেভ করতে লগইন করুন
                  </Link>
                )}

                {/* Collapsible "আরও অর্থ" / Collocations / Word Family / Personal Note */}
                {(otherSenses.length > 0 ||
                  collocations.length > 0 ||
                  (wordData.antonyms && wordData.antonyms.length > 0) ||
                  wordFamily.length > 0 ||
                  Boolean(user && isSaved)) && (
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() => setShowMoreMeanings(v => !v)}
                      className="w-full py-2 text-xs font-semibold text-ink-2 hover:text-ink inline-flex items-center justify-center gap-1 press"
                    >
                      <span>আরও অর্থ ও বিস্তারিত</span>
                      {showMoreMeanings ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>

                    {showMoreMeanings && (
                      <div className="pt-3 border-t border-ink/10 space-y-3">
                        {wordData.antonyms && wordData.antonyms.length > 0 && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[11px] font-medium text-ink-3 mr-0.5">
                              বিপরীত (Antonyms):
                            </span>
                            {wordData.antonyms.slice(0, 2).map(a => (
                              <span
                                key={a}
                                className="bg-surface-2 text-ink-2 text-xs font-medium px-2.5 py-1 rounded-full"
                              >
                                {a}
                              </span>
                            ))}
                          </div>
                        )}

                        {otherSenses.length > 0 && (
                          <div className="space-y-1.5">
                            <span className="text-[11px] font-medium text-ink-3 block">
                              অন্যান্য অর্থ ({wordData.word}):
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {otherSenses.map((meaning, idx) => (
                                <span
                                  key={idx}
                                  className="text-xs px-2.5 py-1 rounded-full bg-paper border border-ink/10 text-ink font-medium"
                                >
                                  {meaning}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {collocations.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-medium text-ink-3">
                                শব্দের সঙ্গী (Collocation) · ট্যাপ করলে সেভ হবে
                              </span>
                              {savedPhraseToast && (
                                <span className="text-[11px] font-semibold text-brand">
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
                                  className="px-3 py-1 rounded-full bg-paper border border-ink/10 hover:border-brand/40 text-xs font-medium text-ink press"
                                >
                                  {col}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {wordFamily.length > 0 && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-medium text-ink-3">Word family:</span>
                            {wordFamily.map(f => (
                              <span
                                key={f}
                                className="text-xs px-2.5 py-0.5 rounded-full bg-brand-50 text-brand font-medium"
                              >
                                {f}
                              </span>
                            ))}
                          </div>
                        )}

                        {user && isSaved && (
                          <div className="space-y-2">
                            {!showNoteInput && !note ? (
                              <button
                                type="button"
                                onClick={() => setShowNoteInput(true)}
                                className="text-xs font-semibold text-brand inline-flex items-center gap-1 press"
                              >
                                <Plus size={14} />
                                <span>ব্যক্তিগত নোট যুক্ত করুন</span>
                              </button>
                            ) : (
                              <div className="p-3 rounded-xl bg-paper border border-ink/10 space-y-2">
                                <textarea
                                  value={note}
                                  onChange={e => setNote(e.target.value)}
                                  placeholder="যেমন: এই শব্দটি BCS প্রিলিমিনারিতে এসেছিল..."
                                  rows={2}
                                  className="w-full p-2.5 rounded-lg border border-ink/10 text-xs text-ink focus:outline-none focus:border-brand bg-surface"
                                />
                                <button
                                  type="button"
                                  onClick={handleUpdateNote}
                                  className="w-full py-2 rounded-full bg-brand text-white text-xs font-semibold press"
                                >
                                  নোট সেভ করুন
                                </button>
                              </div>
                            )}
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
    </>
  )
}
