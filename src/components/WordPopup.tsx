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
import { type PhraseEntry, detectDynamicPhrasalVerb } from '../lib/phraseTagger'
import {
  CONTRACTION_ENTRIES,
  getLemmaCandidates,
  isLikelyEnglishTransliteration,
  isValidBanglaMeaning,
  isValidMachineBanglaMeaning,
  normalizeWordToken,
  shouldSkipLookupToken,
} from '../lib/lemmatize'
import { getWordStability } from '../lib/fsrsScheduler'
import { lookupContentGlossary } from '../lib/contentGlossary'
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
  /** 'article:<id>' or 'chapter:<id>' — enables the precomputed context glossary lookup */
  contentKey?: string | null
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

interface MyMemoryMatchItem {
  segment?: unknown
  translation?: unknown
  match?: unknown
}

interface MyMemoryResponsePayload {
  responseStatus?: unknown
  quotaFinished?: unknown
  responseData?: {
    translatedText?: unknown
  } | null
  matches?: unknown
}

interface ServerlessTranslatePayload {
  word?: string
  word_root?: string
  part_of_speech?: string | null
  bangla_meaning?: string | null
  synonyms?: string[] | null
  antonyms?: string[] | null
  example_en?: string | null
}

const MYMEMORY_CONTACT_EMAIL = 'translate@englipro.app'

function extractMyMemoryBangla(
  payload: MyMemoryResponsePayload | null | undefined,
  queryWord: string,
  lookupTarget: string,
): string | null {
  if (!payload || payload.quotaFinished === true) return null
  const translated =
    typeof payload.responseData?.translatedText === 'string'
      ? payload.responseData.translatedText.trim()
      : ''
  const topValid =
    payload.responseStatus === 200 &&
    !/MYMEMORY WARNING/i.test(translated) &&
    isValidMachineBanglaMeaning(translated, lookupTarget)
  const topTranslit = topValid && isLikelyEnglishTransliteration(translated, lookupTarget)

  if (topValid && !topTranslit) {
    return translated
  }
  if (Array.isArray(payload.matches)) {
    const normalizedQuery = queryWord.trim().toLowerCase()
    for (const raw of payload.matches as MyMemoryMatchItem[]) {
      const seg = typeof raw?.segment === 'string' ? raw.segment.trim().toLowerCase() : ''
      const trans = typeof raw?.translation === 'string' ? raw.translation.trim() : ''
      const score = Number(raw?.match ?? 0)
      if (
        seg === normalizedQuery &&
        score >= 0.75 &&
        !/MYMEMORY WARNING/i.test(trans) &&
        isValidMachineBanglaMeaning(trans, lookupTarget) &&
        !isLikelyEnglishTransliteration(trans, lookupTarget)
      ) {
        return trans
      }
    }
  }
  return topValid ? translated : null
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
  contentKey,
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
  const [revealBlurredBangla, setRevealBlurredBangla] = useState(false)
  const [captureMode, setCaptureMode] = useState<'word' | 'phrase'>('phrase')
  const [tappedForm, setTappedForm] = useState<string>('')
  const [otherSenses, setOtherSenses] = useState<string[]>([])
  const [contextCollocations, setContextCollocations] = useState<string[] | null>(null)
  const [contextUpgraded, setContextUpgraded] = useState(false)
  const [contextLoading, setContextLoading] = useState(false)
  const [contextError, setContextError] = useState<string | null>(null)
  const [dynamicPhrase, setDynamicPhrase] = useState<(PhraseEntry & { requiresVerb?: boolean }) | null>(null)
  const [dragY, setDragY] = useState(0)
  const [dragStartY, setDragStartY] = useState<number | null>(null)

  const effectivePhrase =
    matchedPhrase ||
    (dynamicPhrase &&
    (!dynamicPhrase.requiresVerb || wordData?.part_of_speech?.toLowerCase().includes('verb'))
      ? dynamicPhrase
      : null)

  // Save state
  const [isSaved, setIsSaved] = useState(false)
  const [saveLoading, setSaveLoading] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [showNoteInput, setShowNoteInput] = useState(false)

  const cleanWord = word ? normalizeWordToken(word) : ''
  const guessFirstEnabled =
    typeof window !== 'undefined' && localStorage.getItem('englipro_guess_first') !== 'false'

  const fetchContextAnalysis = async (timeoutMs = 5500): Promise<any | null> => {
    if (!user || !contextSentence || !cleanWord) return null
    const cacheKey = `ctx:${cleanWord}:${contextSentence.slice(0, 180)}`
    try {
      const cached = sessionStorage.getItem(cacheKey)
      if (cached) return JSON.parse(cached)
    } catch {
      // ignore storage errors
    }
    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const accessToken = sessionData.session?.access_token
      if (accessToken) {
        const ctxController = new AbortController()
        const ctxTimer = setTimeout(() => ctxController.abort(), timeoutMs)
        try {
          const apiRes = await fetch('/api/translate', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify({ word: cleanWord, sentence: contextSentence }),
            signal: ctxController.signal,
          })
          const ct = apiRes.headers.get('content-type') || ''
          if (apiRes.ok && ct.includes('application/json')) {
            const ctxData = (await apiRes.json()) as Record<string, unknown>
            const candidateBangla =
              (typeof ctxData?.bangla_meaning_for_this_sentence === 'string' &&
                ctxData.bangla_meaning_for_this_sentence) ||
              (typeof ctxData?.bangla_meaning === 'string' && ctxData.bangla_meaning) ||
              null
            if (isValidBanglaMeaning(candidateBangla, cleanWord)) {
              try {
                sessionStorage.setItem(cacheKey, JSON.stringify(ctxData))
              } catch {
                // ignore storage errors
              }
              return ctxData
            }
          }
        } catch {
          // Fall through to Supabase Edge Function backup
        } finally {
          clearTimeout(ctxTimer)
        }
      }

      const invokePromise = supabase.functions.invoke('ai-import-article', {
        body: { mode: 'context_word', word: cleanWord, sentence: contextSentence },
      })
      const timeoutPromise = new Promise<null>(resolve => setTimeout(() => resolve(null), timeoutMs))
      const res = await Promise.race([invokePromise, timeoutPromise])
      if (!res) return null
      const { data: ctxData, error: ctxErr } = res as any
      const candidateBangla = ctxData?.bangla_meaning_for_this_sentence || ctxData?.bangla_meaning
      if (!ctxErr && ctxData && isValidBanglaMeaning(candidateBangla, cleanWord)) {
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

  const applyContextDataToWord = (ctxData: any, baseRow?: DictionaryWord | null) => {
    if (!ctxData) return
    const ctxMeaning = ctxData.bangla_meaning_for_this_sentence || ctxData.bangla_meaning || null
    if (!isValidBanglaMeaning(ctxMeaning, cleanWord)) return
    const ctxLemma = ctxData.lemma ? String(ctxData.lemma).trim().toLowerCase() : ''
    const ctxPos = ctxData.pos || ctxData.part_of_speech || null
    const ctxOtherSenses: string[] = Array.isArray(ctxData.bangla_other_senses)
      ? ctxData.bangla_other_senses.filter(
          (s: any) => typeof s === 'string' && isValidBanglaMeaning(s, cleanWord) && s !== ctxMeaning,
        )
      : []
    const existingMeaning = baseRow?.bangla_meaning || wordData?.bangla_meaning
    if (
      existingMeaning &&
      isValidBanglaMeaning(existingMeaning, cleanWord) &&
      existingMeaning !== ctxMeaning &&
      !ctxOtherSenses.includes(existingMeaning)
    ) {
      ctxOtherSenses.unshift(existingMeaning)
    }
    const ctxSyns =
      Array.isArray(ctxData.synonyms) && ctxData.synonyms.length > 0
        ? ctxData.synonyms.slice(0, 4)
        : null
    const ctxAnts =
      Array.isArray(ctxData.antonyms) && ctxData.antonyms.length > 0
        ? ctxData.antonyms.slice(0, 4)
        : null
    const ctxCols =
      Array.isArray(ctxData.collocations) && ctxData.collocations.length > 0
        ? ctxData.collocations.slice(0, 3)
        : null

    setTappedForm(ctxData.form || cleanWord)
    setOtherSenses(ctxOtherSenses)
    setContextCollocations(ctxCols)
    setContextUpgraded(true)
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
            example_bn: ctxData.english_definition
              ? `English: ${ctxData.english_definition}`
              : prev.example_bn,
          }
        : prev,
    )
  }

  const handleAnalyzeContext = async () => {
    if (!user || !contextSentence || !wordData || contextLoading) return
    setContextError(null)
    setContextLoading(true)
    try {
      const ctxData = await fetchContextAnalysis(10000)
      if (ctxData) {
        applyContextDataToWord(ctxData, wordData)
      } else {
        setContextError('AI এই মুহূর্তে সাড়া দেয়নি—আবার চেষ্টা করুন।')
      }
    } finally {
      setContextLoading(false)
    }
  }

  useEffect(() => {
    if (!isOpen) return
    if (!cleanWord || shouldSkipLookupToken(word)) {
      setWordData(null)
      setSenses([])
      setOtherSenses([])
      setNotFound(true)
      setLoading(false)
      return
    }

    let isMounted = true
    setContextError(null)
    const localCacheKey = `englipro_dict_v1_${cleanWord}`

    async function fetchWithTimeout(url: string, ms = 4000): Promise<Response> {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), ms)
      try {
        return await fetch(url, { signal: controller.signal })
      } finally {
        clearTimeout(timer)
      }
    }

    const writeLocalCache = (row: DictionaryWord) => {
      if (!isValidBanglaMeaning(row.bangla_meaning, row.word)) return
      try {
        localStorage.setItem(
          localCacheKey,
          JSON.stringify({ row, cachedAt: Date.now() }),
        )
      } catch {
        // ignore quota errors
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
      setRevealBlurredBangla(false)
      setDynamicPhrase(null)
      setCaptureMode(matchedPhrase ? 'phrase' : 'word')
      setTappedForm(cleanWord)
      setOtherSenses([])
      setContextCollocations(null)
      setContextUpgraded(false)
      setContextLoading(false)
      setDragY(0)
      setDragStartY(null)

      if (shouldSkipLookupToken(word)) {
        if (isMounted) {
          setWordData(null)
          setNotFound(true)
          setLoading(false)
        }
        return
      }

      // Non-blocking dynamic phrasal verb lookup if PHRASE_LEXICON did not tag it
      // (skipped once the context glossary supplies an authoritative phrase)
      let phraseLocked = false
      const dynPhraseText = !matchedPhrase
        ? detectDynamicPhrasalVerb(cleanWord, contextSentence)
        : null
      if (dynPhraseText) {
        void (async () => {
          try {
            const phraseRes = await fetchWithTimeout(
              `https://api.mymemory.translated.net/get?q=${encodeURIComponent(dynPhraseText)}&langpair=en|bn&de=${encodeURIComponent(MYMEMORY_CONTACT_EMAIL)}`,
              3500,
            )
            if (!phraseRes.ok || !isMounted || phraseLocked) return
            const phraseJson = (await phraseRes.json()) as MyMemoryResponsePayload
            const phraseBangla = extractMyMemoryBangla(phraseJson, dynPhraseText, dynPhraseText)
            if (
              phraseBangla &&
              !isLikelyEnglishTransliteration(phraseBangla, dynPhraseText) &&
              isMounted &&
              !phraseLocked
            ) {
              setDynamicPhrase({
                phrase: dynPhraseText,
                tag: 'Phrasal Verb',
                bangla: phraseBangla,
                requiresVerb: true,
              })
            }
          } catch {
            // Non-blocking phrasal enrichment
          }
        })()
      }

      const contraction = CONTRACTION_ENTRIES[cleanWord]
      if (contraction) {
        if (isMounted) {
          setTappedForm(cleanWord)
          setWordData({
            id: `fallback-${cleanWord}`,
            word: contraction.expanded,
            word_root: contraction.expanded,
            phonetic: null,
            part_of_speech: contraction.pos,
            difficulty: 'bcs',
            bangla_meaning: contraction.bangla,
            synonyms: null,
            antonyms: null,
            example_en: null,
            example_bn: `English: Contraction of "${contraction.expanded}"`,
            topic: 'general',
            created_at: new Date().toISOString(),
          })
          setIsFallback(true)
          setLoading(false)
        }
        return
      }

      try {
        // -1. Precomputed context glossary for this article/chapter (meaning IN THIS sentence)
        if (contentKey) {
          try {
            const glossCandidates = getLemmaCandidates(cleanWord)
              .filter(c => /^[a-z][a-z'-]*$/.test(c))
              .slice(0, 6)
            const [gloss, dictLookup] = await Promise.all([
              lookupContentGlossary(contentKey, cleanWord, contextSentence),
              glossCandidates.length > 0
                ? supabase
                    .from('dictionary')
                    .select('*')
                    .or(
                      `word.in.(${glossCandidates.join(',')}),word_root.in.(${glossCandidates.join(',')})`,
                    )
                    .limit(8)
                : Promise.resolve({ data: null }),
            ])

            if (gloss && isValidBanglaMeaning(gloss.bangla_meaning, cleanWord)) {
              const lemma = (gloss.lemma || cleanWord).toLowerCase()
              const dictRows = ((dictLookup as { data: unknown }).data ?? []) as DictionaryWord[]
              const baseRow =
                dictRows.find(r => r.word.toLowerCase() === lemma) ??
                dictRows.find(r => r.word.toLowerCase() === cleanWord) ??
                null
              const englishDef = gloss.english_definition?.trim() || ''

              const glossSyns =
                gloss.synonyms && gloss.synonyms.length > 0
                  ? gloss.synonyms.slice(0, 3)
                  : baseRow?.synonyms
                    ? baseRow.synonyms.slice(0, 4)
                    : null
              const glossAnts =
                gloss.antonyms && gloss.antonyms.length > 0
                  ? gloss.antonyms.slice(0, 2)
                  : baseRow?.antonyms
                    ? baseRow.antonyms.slice(0, 4)
                    : null

              const glossWord: DictionaryWord = baseRow
                ? {
                    ...baseRow,
                    word: lemma,
                    word_root: lemma,
                    part_of_speech: gloss.part_of_speech || baseRow.part_of_speech,
                    bangla_meaning: gloss.bangla_meaning,
                    synonyms: glossSyns,
                    antonyms: glossAnts,
                    example_bn: englishDef ? `English: ${englishDef}` : baseRow.example_bn,
                  }
                : {
                    id: `fallback-${lemma}`,
                    word: lemma,
                    word_root: lemma,
                    phonetic: null,
                    part_of_speech: gloss.part_of_speech || 'word',
                    difficulty: 'bcs',
                    bangla_meaning: gloss.bangla_meaning,
                    synonyms: glossSyns,
                    antonyms: glossAnts,
                    example_en: null,
                    example_bn: englishDef ? `English: ${englishDef}` : null,
                    topic: 'general',
                    created_at: new Date().toISOString(),
                  }

              if (isMounted) {
                setTappedForm(cleanWord)
                setWordData(glossWord)
                setIsFallback(!baseRow)
                setContextUpgraded(true)
                const altSenses: string[] = []
                for (const cand of [gloss.general_bangla, baseRow?.bangla_meaning]) {
                  if (
                    cand &&
                    cand.trim() !== gloss.bangla_meaning.trim() &&
                    isValidBanglaMeaning(cand, lemma) &&
                    !altSenses.includes(cand.trim())
                  ) {
                    altSenses.push(cand.trim())
                  }
                }
                if (altSenses.length > 0) {
                  setOtherSenses(altSenses)
                }
                if (!matchedPhrase && gloss.phrase && gloss.phrase_bangla) {
                  phraseLocked = true
                  setDynamicPhrase({
                    phrase: gloss.phrase,
                    tag: gloss.phrase.split(' ').length >= 2 && gloss.part_of_speech === 'verb'
                      ? 'Phrasal Verb'
                      : 'Collocation',
                    bangla: gloss.phrase_bangla,
                  })
                }

                if (user && baseRow) {
                  const { data: savedRows } = await supabase
                    .from('user_words')
                    .select('is_saved, note')
                    .eq('user_id', user.id)
                    .eq('word_id', baseRow.id)
                    .limit(1)
                  const savedRow = savedRows?.[0]
                  if (savedRow?.is_saved && isMounted) {
                    setIsSaved(true)
                    setGuessRevealed(true)
                    if (savedRow.note) setNote(savedRow.note)
                  }
                }
              }
              return
            }
          } catch {
            // Glossary unavailable (e.g. table not migrated yet) — continue with the normal lookup chain
          }
        }

        // 0. Check browser localStorage cache first (0 network calls on repeat taps)
        try {
          const rawCached = localStorage.getItem(localCacheKey)
          if (rawCached) {
            const parsed = JSON.parse(rawCached) as { row?: DictionaryWord; cachedAt?: number }
            const isFresh = parsed?.cachedAt && Date.now() - parsed.cachedAt < 7 * 24 * 60 * 60 * 1000
            if (
              isFresh &&
              parsed.row?.id &&
              !parsed.row.id.startsWith('fallback-') &&
              isValidBanglaMeaning(parsed.row.bangla_meaning, parsed.row.word)
            ) {
              const cachedRow = parsed.row
              if (isMounted) {
                setTappedForm(cleanWord)
                setWordData({
                  ...cachedRow,
                  synonyms: cachedRow.synonyms ? cachedRow.synonyms.slice(0, 4) : null,
                  antonyms: cachedRow.antonyms ? cachedRow.antonyms.slice(0, 4) : null,
                })
                setIsFallback(false)
                setLoading(false)
                if (user) {
                  const { data: savedRow } = await supabase
                    .from('user_words')
                    .select('is_saved, note')
                    .eq('user_id', user.id)
                    .eq('word_id', cachedRow.id)
                    .limit(1)
                  const savedItem = Array.isArray(savedRow) ? savedRow[0] : savedRow
                  if (savedItem?.is_saved) {
                    setIsSaved(true)
                    setGuessRevealed(true)
                    if (savedItem.note) setNote(savedItem.note)
                  }
                }
              }
              return
            }
          }
        } catch {
          // ignore corrupted local cache
        }

        // 1. Single-roundtrip Supabase dictionary lookup (exact word, word_root, and local lemma candidates)
        const lemmaCandidates = getLemmaCandidates(cleanWord)
        const safeCandidates = lemmaCandidates
          .filter(c => /^[a-z][a-z'-]*$/.test(c))
          .slice(0, 8)
        let data: DictionaryWord | null = null
        if (safeCandidates.length > 0) {
          const { data: dictRows } = await supabase
            .from('dictionary')
            .select('*')
            .or(
              `word.in.(${safeCandidates.join(',')}),word_root.in.(${safeCandidates.join(',')})`,
            )
            .limit(12)
          const rows = (dictRows ?? []) as DictionaryWord[]
          if (rows.length > 0) {
            data =
              rows.find(r => r.word.toLowerCase() === cleanWord) ??
              rows.find(r => r.word_root?.toLowerCase() === cleanWord) ??
              lemmaCandidates
                .map(cand => rows.find(r => r.word.toLowerCase() === cand))
                .find((r): r is DictionaryWord => Boolean(r)) ??
              rows[0]
          }
        } else {
          const { data: exactRows } = await supabase
            .from('dictionary')
            .select('*')
            .ilike('word', cleanWord)
            .limit(1)
          data = (exactRows?.[0] as DictionaryWord | undefined) ?? null
        }

        if (data) {
          const baseRow = data
          writeLocalCache(baseRow)
          if (isMounted) {
            setTappedForm(cleanWord)
            setWordData({
              ...baseRow,
              synonyms: baseRow.synonyms ? baseRow.synonyms.slice(0, 4) : null,
              antonyms: baseRow.antonyms ? baseRow.antonyms.slice(0, 4) : null,
            })
            setIsFallback(false)

            if (user) {
              const { data: savedRows } = await supabase
                .from('user_words')
                .select('is_saved, note')
                .eq('user_id', user.id)
                .eq('word_id', baseRow.id)
                .limit(1)
              const savedRow = savedRows?.[0]

              if (savedRow && savedRow.is_saved) {
                setIsSaved(true)
                setGuessRevealed(true)
                if (savedRow.note) setNote(savedRow.note)
              }
            }
          }
          // Enrich missing synonyms/antonyms from free Datamuse API without using AI quota
          if (!baseRow.synonyms?.length || !baseRow.antonyms?.length) {
            const target = baseRow.word_root || baseRow.word
            void Promise.allSettled([
              !baseRow.synonyms?.length
                ? fetchWithTimeout(`https://api.datamuse.com/words?rel_syn=${encodeURIComponent(target)}&max=4`, 2500)
                : Promise.resolve(null),
              !baseRow.antonyms?.length
                ? fetchWithTimeout(`https://api.datamuse.com/words?rel_ant=${encodeURIComponent(target)}&max=4`, 2500)
                : Promise.resolve(null),
            ]).then(async ([synRes, antRes]) => {
              if (!isMounted) return
              let fetchedSyns: string[] | null = null
              let fetchedAnts: string[] | null = null
              if (synRes.status === 'fulfilled' && synRes.value && synRes.value.ok) {
                const arr = await synRes.value.json()
                if (Array.isArray(arr)) {
                  const list = arr.map((x: any) => x?.word).filter((w: any) => typeof w === 'string').slice(0, 4)
                  if (list.length > 0) fetchedSyns = list
                }
              }
              if (antRes.status === 'fulfilled' && antRes.value && antRes.value.ok) {
                const arr = await antRes.value.json()
                if (Array.isArray(arr)) {
                  const list = arr.map((x: any) => x?.word).filter((w: any) => typeof w === 'string').slice(0, 4)
                  if (list.length > 0) fetchedAnts = list
                }
              }
              if (fetchedSyns || fetchedAnts) {
                setWordData(prev =>
                  prev
                    ? {
                        ...prev,
                        synonyms: prev.synonyms?.length ? prev.synonyms : fetchedSyns,
                        antonyms: prev.antonyms?.length ? prev.antonyms : fetchedAnts,
                      }
                    : prev,
                )
              }
            })
          }
          // Skip automatic Gemini call on DB hit to preserve free-tier quota at scale;
          // user can tap "এই বাক্যে অর্থ (AI)" on demand if needed.
          return
        }

        // 2. Not in Supabase dictionary yet -> run contextual AI + external APIs truly in parallel
        const [ctxSettled, dictRes, transRes, dmSynRes, dmAntRes] = await Promise.allSettled([
          fetchContextAnalysis(),
          fetchWithTimeout(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`, 4000),
          fetchWithTimeout(
            `https://api.mymemory.translated.net/get?q=${encodeURIComponent(cleanWord)}&langpair=en|bn&de=${encodeURIComponent(MYMEMORY_CONTACT_EMAIL)}`,
            4000,
          ),
          fetchWithTimeout(`https://api.datamuse.com/words?rel_syn=${encodeURIComponent(cleanWord)}&max=4`, 2500),
          fetchWithTimeout(`https://api.datamuse.com/words?rel_ant=${encodeURIComponent(cleanWord)}&max=4`, 2500),
        ])

        const ctxData = ctxSettled.status === 'fulfilled' ? ctxSettled.value : null
        const ctxLemma = ctxData?.lemma ? String(ctxData.lemma).trim().toLowerCase() : ''

        if (ctxLemma && !safeCandidates.includes(ctxLemma)) {
          const { data: lemmaRows } = await supabase
            .from('dictionary')
            .select('*')
            .ilike('word', ctxLemma)
            .limit(1)
          data = (lemmaRows?.[0] as DictionaryWord | undefined) ?? null
        }

        const rawCtxMeaning = ctxData?.bangla_meaning_for_this_sentence || ctxData?.bangla_meaning || null
        const ctxMeaning = isValidBanglaMeaning(rawCtxMeaning, cleanWord) ? rawCtxMeaning : null
        const ctxPos = ctxData?.pos || ctxData?.part_of_speech || null
        const ctxOtherSenses: string[] = Array.isArray(ctxData?.bangla_other_senses)
          ? ctxData.bangla_other_senses.filter(
              (s: any) => typeof s === 'string' && isValidBanglaMeaning(s, cleanWord) && s !== ctxMeaning,
            )
          : []
        const ctxSyns: string[] | null =
          Array.isArray(ctxData?.synonyms) && ctxData.synonyms.length > 0
            ? ctxData.synonyms.slice(0, 4)
            : null
        const ctxAnts: string[] | null =
          Array.isArray(ctxData?.antonyms) && ctxData.antonyms.length > 0
            ? ctxData.antonyms.slice(0, 4)
            : null
        const ctxCols: string[] | null =
          Array.isArray(ctxData?.collocations) && ctxData.collocations.length > 0
            ? ctxData.collocations.slice(0, 3)
            : null

        if (data) {
          const baseRow = data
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
                synonyms: ctxSyns || (baseRow.synonyms ? baseRow.synonyms.slice(0, 4) : null),
                antonyms: ctxAnts || (baseRow.antonyms ? baseRow.antonyms.slice(0, 4) : null),
                example_bn: ctxData?.english_definition
                  ? `English: ${ctxData.english_definition}`
                  : baseRow.example_bn,
              }
            : {
                ...baseRow,
                synonyms: baseRow.synonyms ? baseRow.synonyms.slice(0, 4) : null,
                antonyms: baseRow.antonyms ? baseRow.antonyms.slice(0, 4) : null,
              }

          if (isMounted) {
            setTappedForm(ctxData?.form || cleanWord)
            setOtherSenses(mergedOtherSenses)
            setContextCollocations(ctxCols)
            if (ctxMeaning) setContextUpgraded(true)
            setWordData(effectiveWord)
            setIsFallback(false)

            if (user) {
              const { data: savedRows } = await supabase
                .from('user_words')
                .select('is_saved, note')
                .eq('user_id', user.id)
                .eq('word_id', baseRow.id)
                .limit(1)
              const savedRow = savedRows?.[0]

              if (savedRow && savedRow.is_saved) {
                setIsSaved(true)
                setGuessRevealed(true)
                if (savedRow.note) setNote(savedRow.note)
              }
            }
          }
          return
        }

        // 3. Process external fallback results (already fetched in parallel above)
        try {
          const lookupTarget = ctxLemma || cleanWord

          let dmSyns: string[] = []
          if (!ctxSyns && dmSynRes.status === 'fulfilled' && dmSynRes.value && dmSynRes.value.ok) {
            const arr = await dmSynRes.value.json()
            if (Array.isArray(arr)) {
              dmSyns = arr.map((x: any) => x?.word).filter((w: any) => typeof w === 'string').slice(0, 4)
            }
          }
          let dmAnts: string[] = []
          if (!ctxAnts && dmAntRes.status === 'fulfilled' && dmAntRes.value && dmAntRes.value.ok) {
            const arr = await dmAntRes.value.json()
            if (Array.isArray(arr)) {
              dmAnts = arr.map((x: any) => x?.word).filter((w: any) => typeof w === 'string').slice(0, 4)
            }
          }

          let entry: any = null
          if (dictRes.status === 'fulfilled' && dictRes.value.ok) {
            const json = await dictRes.value.json()
            entry = Array.isArray(json) ? json[0] : null
          } else if (lemmaCandidates[1]) {
            try {
              const fallbackDictRes = await fetchWithTimeout(
                `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(lemmaCandidates[1])}`,
                3000,
              )
              if (fallbackDictRes.ok) {
                const json = await fallbackDictRes.json()
                entry = Array.isArray(json) ? json[0] : null
              }
            } catch {
              // ignore secondary DictionaryAPI error
            }
          }

          // Strict translation parsing across MyMemory top result, exact-segment matches,
          // transliteration upgrade, serverless /api/translate fallback, and lemma candidates
          let banglaText: string | null = null
          let translitFallback: string | null = null
          let serverPayload: ServerlessTranslatePayload | null = null

          if (transRes.status === 'fulfilled' && transRes.value.ok) {
            const tJson = (await transRes.value.json()) as MyMemoryResponsePayload
            const extracted = extractMyMemoryBangla(tJson, cleanWord, lookupTarget)
            if (extracted) {
              if (isLikelyEnglishTransliteration(extracted, lookupTarget)) {
                translitFallback = extracted
              } else {
                banglaText = extracted
              }
            }
          }

          if (!banglaText && !ctxMeaning) {
            // Secondary 1: Serverless fallback (uses server IP, MyMemory + optional Gemini Flash + CDN cache)
            try {
              const apiParams = new URLSearchParams({
                word: lookupTarget,
                candidates: safeCandidates.slice(0, 4).join(','),
              })
              const apiRes = await fetchWithTimeout(`/api/translate?${apiParams.toString()}`, 4500)
              const contentType = apiRes.headers.get('content-type') || ''
              if (apiRes.ok && contentType.includes('application/json')) {
                const payload = (await apiRes.json()) as ServerlessTranslatePayload
                if (
                  typeof payload?.bangla_meaning === 'string' &&
                  isValidMachineBanglaMeaning(payload.bangla_meaning, lookupTarget)
                ) {
                  const candidateText = payload.bangla_meaning.trim()
                  if (isLikelyEnglishTransliteration(candidateText, lookupTarget)) {
                    if (!translitFallback) translitFallback = candidateText
                  } else {
                    banglaText = candidateText
                    serverPayload = payload
                    if (dmSyns.length === 0 && Array.isArray(payload.synonyms)) {
                      dmSyns = payload.synonyms.filter(s => typeof s === 'string').slice(0, 4)
                    }
                    if (dmAnts.length === 0 && Array.isArray(payload.antonyms)) {
                      dmAnts = payload.antonyms.filter(s => typeof s === 'string').slice(0, 4)
                    }
                  }
                }
              }
            } catch {
              // Fall through to client-side lemma retry when /api/translate is unavailable (e.g. local Vite dev)
            }
          }

          if (!banglaText && !ctxMeaning) {
            // Secondary 2: Client-side alternate lemma retry (e.g. traversed -> traverse, pitifully -> pitiful)
            const altCandidates = Array.from(
              new Set(
                [lookupTarget, ...lemmaCandidates].filter(
                  c => c && c !== cleanWord && /^[a-z][a-z'-]*$/.test(c),
                ),
              ),
            ).slice(0, 2)
            for (const altWord of altCandidates) {
              try {
                const altRes = await fetchWithTimeout(
                  `https://api.mymemory.translated.net/get?q=${encodeURIComponent(altWord)}&langpair=en|bn&de=${encodeURIComponent(MYMEMORY_CONTACT_EMAIL)}`,
                  3500,
                )
                if (altRes.ok) {
                  const altJson = (await altRes.json()) as MyMemoryResponsePayload
                  const altBangla = extractMyMemoryBangla(altJson, altWord, lookupTarget)
                  if (altBangla) {
                    if (!isLikelyEnglishTransliteration(altBangla, lookupTarget)) {
                      banglaText = altBangla
                      break
                    }
                    if (!translitFallback) translitFallback = altBangla
                  }
                }
              } catch {
                // ignore secondary lemma fetch error
              }
            }
          }

          if (!banglaText && translitFallback) {
            banglaText = translitFallback
          }

          const collectedSenses: WordSense[] = []

          if (ctxMeaning) {
            collectedSenses.push({
              label: `প্রসঙ্গ (${ctxPos || 'context'})`,
              partOfSpeech: ctxPos || 'word',
              banglaMeaning: ctxMeaning,
              englishDef: ctxData?.english_definition || '',
              example: null,
              synonyms: ctxSyns,
              antonyms: ctxAnts,
              isContext: true,
            })
          }

          const seenPos = new Set<string>()
          ;(entry?.meanings || []).forEach((m: any) => {
            const def = m?.definitions?.[0]
            if (!def?.definition) return
            const posKey = String(m.partOfSpeech || 'word').trim().toLowerCase()
            if (seenPos.has(posKey)) return
            seenPos.add(posKey)
            const syns = Array.from(
              new Set([...(m.synonyms || []), ...(def.synonyms || [])])
            ).slice(0, 4) as string[]
            const ants = Array.from(
              new Set([...(m.antonyms || []), ...(def.antonyms || [])])
            ).slice(0, 4) as string[]

            collectedSenses.push({
              label: m.partOfSpeech || 'meaning',
              partOfSpeech: m.partOfSpeech || 'word',
              banglaMeaning: banglaText || '',
              englishDef: def.definition,
              example: def.example || null,
              synonyms: syns.length > 0 ? syns : null,
              antonyms: ants.length > 0 ? ants : null,
            })
          })

          if (collectedSenses.length === 0 && banglaText) {
            const fallbackPos = serverPayload?.part_of_speech || 'word'
            collectedSenses.push({
              label: fallbackPos,
              partOfSpeech: fallbackPos,
              banglaMeaning: banglaText,
              englishDef: '',
              example: serverPayload?.example_en || null,
            })
          }

          if (collectedSenses.length > 0) {
            const primary = collectedSenses[0]
            const lemmaWord = ctxLemma || serverPayload?.word_root || entry?.word || lookupTarget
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
            const realDictionaryExample =
              primary.example ||
              collectedSenses.find(s => Boolean(s.example))?.example ||
              serverPayload?.example_en ||
              null

            const fallbackWord: DictionaryWord = {
              id: `fallback-${lemmaWord}`,
              word: lemmaWord,
              word_root: lemmaWord,
              phonetic: entry?.phonetic || entry?.phonetics?.find((p: any) => p.text)?.text || null,
              part_of_speech: primary.partOfSpeech,
              difficulty: 'bcs',
              bangla_meaning: primary.banglaMeaning,
              synonyms: mergedSynonyms ? mergedSynonyms.slice(0, 4) : null,
              antonyms: mergedAntonyms ? mergedAntonyms.slice(0, 4) : null,
              example_en: realDictionaryExample,
              example_bn: primary.englishDef ? `English: ${primary.englishDef}` : null,
              topic: 'general',
              created_at: new Date().toISOString(),
            }
            if (isMounted) {
              setTappedForm(ctxData?.form || cleanWord)
              setOtherSenses(ctxOtherSenses)
              setContextCollocations(ctxCols)
              if (ctxMeaning) setContextUpgraded(true)
              setSenses(collectedSenses)
              setActiveSenseIdx(0)
              setWordData(fallbackWord)
              setIsFallback(true)
            }

            // Only cache into shared dictionary if bangla_meaning is verified Bengali text
            if (user && isValidBanglaMeaning(fallbackWord.bangla_meaning, fallbackWord.word)) {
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
                    const ensuredWord = ensured as DictionaryWord
                    writeLocalCache(ensuredWord)
                    setWordData(prev =>
                      prev && prev.id === fallbackWord.id ? { ...prev, id: ensuredWord.id } : prev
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
        if (!isValidBanglaMeaning(wordData.bangla_meaning, lemmaWord)) {
          throw new Error('Missing valid Bangla meaning')
        }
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
        p_part_of_speech: effectivePhrase?.tag === 'Phrasal Verb' ? 'phrasal verb' : 'phrase',
        p_bangla_meaning:
          effectivePhrase?.bangla ||
          `${wordData?.bangla_meaning || ''} (Collocation)`.trim(),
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

  const wordStability = useMemo(
    () => (wordData?.id ? getWordStability(wordData.id) : 0),
    [wordData?.id]
  )

  if (!isOpen) return null

  const hasValidBangla = Boolean(
    wordData && isValidBanglaMeaning(wordData.bangla_meaning, wordData.word),
  )

  const shouldBlurBangla =
    hasValidBangla &&
    wordStability >= 14 &&
    !revealBlurredBangla &&
    Boolean(wordData?.example_bn || (wordData?.synonyms && wordData.synonyms.length > 0))

  const showGuessGate =
    guessFirstEnabled && !guessRevealed && !isSaved && hasValidBangla

  const englishDefText = wordData?.example_bn?.replace(/^English:\s*/i, '').trim() || ''
  const rawExample = wordData?.example_en?.trim() || ''
  const trimmedCtx = contextSentence?.trim() || ''
  const isSameAsArticleSentence =
    Boolean(trimmedCtx) &&
    (rawExample === trimmedCtx ||
      (trimmedCtx.length >= 30 && rawExample.startsWith(trimmedCtx.slice(0, 30))))
  const relevantExample = rawExample && !isSameAsArticleSentence ? rawExample : ''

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

                {(() => {
                  const isInflectedForm =
                    Boolean(tappedForm) && tappedForm.toLowerCase() !== wordData.word.toLowerCase()
                  const showPhonetic = Boolean(wordData.phonetic) && !isInflectedForm
                  if (!showPhonetic && !isInflectedForm) return null
                  return (
                    <div className="flex items-center gap-2 mt-1 flex-wrap text-xs text-ink-3">
                      {showPhonetic && <span>{wordData.phonetic}</span>}
                      {isInflectedForm && (
                        <span>
                          মূল শব্দ:{' '}
                          <strong className="font-semibold text-ink">{wordData.word}</strong>
                        </span>
                      )}
                    </div>
                  )
                })()}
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
            {effectivePhrase && (
              <div className="mt-3 p-3.5 rounded-card bg-brand-50 border border-brand/20 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-brand">
                      {effectivePhrase.tag}
                    </span>
                    <p className="font-serif text-base font-semibold text-ink">
                      {effectivePhrase.phrase}
                    </p>
                    <p className="text-xs font-semibold text-brand mt-0.5">
                      {effectivePhrase.bangla}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSavePhrase(effectivePhrase.phrase)}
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
                {/* 2. Bangla Meaning (Visual Hero) + On-demand Context AI */}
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
                  <div className="mt-3 flex items-start justify-between gap-2 flex-wrap">
                    {hasValidBangla ? (
                      <div className="min-w-0 flex-1">
                        {contextUpgraded &&
                          otherSenses.length > 0 &&
                          otherSenses[0] !== wordData.bangla_meaning && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 mb-1 rounded-full bg-brand-50 text-brand text-[11px] font-semibold border border-brand/15">
                              <Sparkles size={10} />
                              <span>এই বাক্যে অর্থ</span>
                            </span>
                          )}
                        <p className="font-sans font-semibold text-xl sm:text-[22px] leading-[1.6] text-brand-900">
                          {wordData.bangla_meaning}
                        </p>
                        {contextUpgraded &&
                          otherSenses.length > 0 &&
                          otherSenses[0] !== wordData.bangla_meaning && (
                            <p className="mt-1 text-xs text-ink-3 font-medium">
                              <span className="text-ink-2 font-semibold">মূল / সাধারণ অর্থ:</span>{' '}
                              {otherSenses[0]}
                            </p>
                          )}
                      </div>
                    ) : (
                      <p className="text-sm font-medium text-ink-3">
                        বাংলা অর্থ পাওয়া যায়নি (নিচে ইংরেজি সংজ্ঞা দেখুন)
                      </p>
                    )}

                    {user && contextSentence && !contextUpgraded && (
                      <button
                        type="button"
                        onClick={() => void handleAnalyzeContext()}
                        disabled={contextLoading}
                        className="px-3 py-1 rounded-full bg-brand-50 hover:bg-brand/10 border border-brand/20 text-brand text-xs font-semibold inline-flex items-center gap-1.5 press disabled:opacity-60 shrink-0"
                      >
                        {contextLoading ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Sparkles size={12} />
                        )}
                        <span>এই বাক্যে অর্থ (AI)</span>
                      </button>
                    )}
                  </div>
                )}

                {contextError && (
                  <p className="mt-1.5 text-xs font-medium text-amber-700">
                    {contextError}
                  </p>
                )}

                {/* 3. Synonyms & Antonyms (1st in card right after Bangla meaning) */}
                {((wordData.synonyms && wordData.synonyms.length > 0) ||
                  (wordData.antonyms && wordData.antonyms.length > 0)) && (
                  <div className="mt-3 space-y-2">
                    {wordData.synonyms && wordData.synonyms.length > 0 && (
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className="text-xs font-semibold text-ink-3 mr-0.5">
                          সমার্থক:
                        </span>
                        {wordData.synonyms.slice(0, 4).map(s => (
                          <span
                            key={s}
                            className="bg-brand-50 text-brand-900 border border-brand/15 text-xs font-medium px-2.5 py-0.5 rounded-full"
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                    )}
                    {wordData.antonyms && wordData.antonyms.length > 0 && (
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span className="text-xs font-semibold text-ink-3 mr-0.5">
                          বিপরীত:
                        </span>
                        {wordData.antonyms.slice(0, 4).map(a => (
                          <span
                            key={a}
                            className="bg-terra-soft text-terra border border-terra/20 text-xs font-medium px-2.5 py-0.5 rounded-full"
                          >
                            {a}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 4. English Definition (if available) */}
                {!shouldBlurBangla && englishDefText && (
                  <p className="text-sm text-ink-2 leading-relaxed mt-2.5">
                    {englishDefText}
                  </p>
                )}

                {/* 5. Relevant Dictionary Example (never repeats the article sentence) */}
                {relevantExample && (
                  <div className="mt-3.5 space-y-1">
                    <span className="text-xs font-medium text-ink-3 block">উদাহরণ</span>
                    <p className="border-l-[3px] border-brand pl-3 py-0.5 font-serif text-[15px] leading-relaxed text-ink-2">
                      {renderBoldWordInSentence(relevantExample, wordData.word)}
                    </p>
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
                          <span>+ ভল্টে সেভ করুন</span>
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
