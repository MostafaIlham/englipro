import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  ArrowUpDown,
  BookMarked,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Loader2,
  LogIn,
  Newspaper,
  RotateCcw,
  Search,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useDailySummary } from '../../hooks/useDailySummary'
import { getDhakaTodayISO } from '../../lib/dhakaDate'
import {
  fetchWordOriginSummary,
  unsaveWordFromReading,
  type WordOriginSummaryRow,
} from '../../lib/wordRevisionRpc'
import type { DictionaryWord, UserWord } from '../../types'
import Logo from '../../components/Logo'
import WordVaultCard, {
  type VaultSavedWordItem,
  type WordOriginEntry,
} from '../../components/vocab/WordVaultCard'

type OriginCategoryTab = 'all' | 'book' | 'newspaper'
type SortOption = 'newest' | 'az' | 'box1'

interface KeysetCursor {
  savedAt: string | null
  wordId: string
}

interface RawJoinedUserWord extends Omit<UserWord, 'word'> {
  word: DictionaryWord | DictionaryWord[] | null
}

const PAGE_SIZE = 25
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d)
}

function getNewspaperGroupKey(origin: {
  origin_id: string
  publication: string | null
}): string {
  const pub = origin.publication?.trim()
  return pub || origin.origin_id
}

function compareKeysetDesc(
  a: { saved_at?: string | null; word_id: string },
  b: { saved_at?: string | null; word_id: string },
): number {
  const aTime = a.saved_at ? new Date(a.saved_at).getTime() : -1
  const bTime = b.saved_at ? new Date(b.saved_at).getTime() : -1
  if (aTime !== bTime) return bTime - aTime
  return b.word_id.localeCompare(a.word_id)
}

function pickContextSentence(
  item: VaultSavedWordItem,
  level1: OriginCategoryTab,
  selectedOriginId: string,
): string | null {
  if (level1 === 'book') {
    const matched =
      selectedOriginId !== 'all'
        ? item.origins.find(
            (o) =>
              o.origin_type === 'book' &&
              o.origin_id === selectedOriginId &&
              o.context_sentence?.trim(),
          )
        : item.origins.find(
            (o) => o.origin_type === 'book' && o.context_sentence?.trim(),
          )
    if (matched?.context_sentence?.trim()) {
      return matched.context_sentence.trim()
    }
  } else if (level1 === 'newspaper') {
    const matched =
      selectedOriginId !== 'all'
        ? item.origins.find(
            (o) =>
              o.origin_type === 'newspaper' &&
              getNewspaperGroupKey(o) === selectedOriginId &&
              o.context_sentence?.trim(),
          )
        : item.origins.find(
            (o) => o.origin_type === 'newspaper' && o.context_sentence?.trim(),
          )
    if (matched?.context_sentence?.trim()) {
      return matched.context_sentence.trim()
    }
  }

  const latestOriginCtx = item.origins.find((o) => o.context_sentence?.trim())
  if (latestOriginCtx?.context_sentence?.trim()) {
    return latestOriginCtx.context_sentence.trim()
  }

  return item.context_sentence?.trim() || null
}

const USER_WORD_SELECT = `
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
`

export default function MyWords() {
  const { user, loading: authLoading } = useAuth()
  const {
    dueReviewsCount,
    todaysPlanCount,
    loading: summaryLoading,
    refresh: refreshSummary,
  } = useDailySummary()

  const todayDhaka = useMemo(() => getDhakaTodayISO(), [])

  // Summary counts & 3-level source state
  const [originSummary, setOriginSummary] = useState<WordOriginSummaryRow[]>([])
  const [totalSavedCount, setTotalSavedCount] = useState<number>(0)
  const [level1, setLevel1] = useState<OriginCategoryTab>('all')
  const [selectedBookId, setSelectedBookId] = useState<string>('all')
  const [selectedPubKey, setSelectedPubKey] = useState<string>('all')
  const [bookPickerQuery, setBookPickerQuery] = useState('')

  // Word list + keyset pagination state
  const [words, setWords] = useState<VaultSavedWordItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [cursor, setCursor] = useState<KeysetCursor | null>(null)
  const [removingWordId, setRemovingWordId] = useState<string | null>(null)

  // Search (debounced) & Sort
  const [searchInput, setSearchInput] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [sortBy, setSortBy] = useState<SortOption>('newest')

  const fetchNonceRef = useRef(0)

  useEffect(() => {
    const id = setTimeout(() => {
      setDebouncedSearch(searchInput.trim())
    }, 240)
    return () => clearTimeout(id)
  }, [searchInput])

  // Load 3-level origin summary & exact saved word count
  const loadOriginAndTotalSummary = useCallback(async (targetUserId: string) => {
    try {
      const [summaryRows, countRes] = await Promise.all([
        fetchWordOriginSummary(),
        supabase
          .from('user_words')
          .select('id', { count: 'exact', head: true })
          .eq('user_id', targetUserId)
          .eq('is_saved', true),
      ])
      setOriginSummary(summaryRows)
      setTotalSavedCount(countRes.count ?? 0)
    } catch (err) {
      console.error('Error loading word origin summary:', err)
    }
  }, [])

  useEffect(() => {
    if (authLoading) return
    if (!user) {
      setOriginSummary([])
      setTotalSavedCount(0)
      setWords([])
      setLoading(false)
      return
    }
    void loadOriginAndTotalSummary(user.id)
  }, [user, authLoading, loadOriginAndTotalSummary])

  // Derived L1 / L2 lists
  const bookOrigins = useMemo(
    () => originSummary.filter((row) => row.origin_type === 'book'),
    [originSummary],
  )

  const newspaperOrigins = useMemo(
    () => originSummary.filter((row) => row.origin_type === 'newspaper'),
    [originSummary],
  )

  const bookTabTotal = useMemo(
    () => bookOrigins.reduce((acc, r) => acc + r.total_count, 0),
    [bookOrigins],
  )

  const newspaperTabTotal = useMemo(
    () => newspaperOrigins.reduce((acc, r) => acc + r.total_count, 0),
    [newspaperOrigins],
  )

  const bookTabDue = useMemo(
    () => bookOrigins.reduce((acc, r) => acc + r.due_count, 0),
    [bookOrigins],
  )

  const newspaperTabDue = useMemo(
    () => newspaperOrigins.reduce((acc, r) => acc + r.due_count, 0),
    [newspaperOrigins],
  )

  const filteredBookPickerOptions = useMemo(() => {
    const q = bookPickerQuery.trim().toLowerCase()
    if (!q) return bookOrigins
    return bookOrigins.filter((b) =>
      b.origin_title.toLowerCase().includes(q),
    )
  }, [bookOrigins, bookPickerQuery])

  const selectedBookRow = useMemo(
    () =>
      selectedBookId === 'all'
        ? null
        : bookOrigins.find((b) => b.origin_id === selectedBookId) ?? null,
    [bookOrigins, selectedBookId],
  )

  const selectedNewspaperRow = useMemo(
    () =>
      selectedPubKey === 'all'
        ? null
        : newspaperOrigins.find((n) => n.origin_id === selectedPubKey) ?? null,
    [newspaperOrigins, selectedPubKey],
  )

  // Resolve matching word_ids for active L1/L2 & server search
  const resolveMatchingWordIds = useCallback(
    async (targetUserId: string): Promise<string[] | null> => {
      let allowedWordIds: Set<string> | null = null

      if (level1 === 'book') {
        let query = supabase
          .from('user_word_origins')
          .select('word_id')
          .eq('user_id', targetUserId)
          .eq('origin_type', 'book')
        if (selectedBookId !== 'all') {
          query = query.eq('origin_id', selectedBookId)
        }
        const { data, error } = await query
        if (error) throw error
        allowedWordIds = new Set(
          (data ?? []).map((r: { word_id: string }) => r.word_id),
        )
        if (allowedWordIds.size === 0) return []
      } else if (level1 === 'newspaper') {
        const { data, error } = await supabase
          .from('user_word_origins')
          .select('word_id, origin_id, publication')
          .eq('user_id', targetUserId)
          .eq('origin_type', 'newspaper')
        if (error) throw error
        const rows = (data ?? []) as Array<{
          word_id: string
          origin_id: string
          publication: string | null
        }>
        const filtered =
          selectedPubKey === 'all'
            ? rows
            : rows.filter((r) => getNewspaperGroupKey(r) === selectedPubKey)
        allowedWordIds = new Set(filtered.map((r) => r.word_id))
        if (allowedWordIds.size === 0) return []
      }

      if (debouncedSearch) {
        const pattern = `%${debouncedSearch}%`
        const [dictRes, originSearchRes, noteSearchRes] = await Promise.all([
          supabase
            .from('dictionary')
            .select('id')
            .or(`word.ilike.${pattern},bangla_meaning.ilike.${pattern}`)
            .limit(150),
          supabase
            .from('user_word_origins')
            .select('word_id')
            .eq('user_id', targetUserId)
            .or(
              `origin_title.ilike.${pattern},publication.ilike.${pattern},context_sentence.ilike.${pattern}`,
            )
            .limit(150),
          supabase
            .from('user_words')
            .select('word_id')
            .eq('user_id', targetUserId)
            .eq('is_saved', true)
            .ilike('note', pattern)
            .limit(150),
        ])

        const searchIds = new Set<string>()
        for (const row of (dictRes.data ?? []) as Array<{ id: string }>) {
          searchIds.add(row.id)
        }
        for (const row of (originSearchRes.data ?? []) as Array<{
          word_id: string
        }>) {
          searchIds.add(row.word_id)
        }
        for (const row of (noteSearchRes.data ?? []) as Array<{
          word_id: string
        }>) {
          searchIds.add(row.word_id)
        }

        if (allowedWordIds) {
          return Array.from(allowedWordIds).filter((id) => searchIds.has(id))
        }
        return Array.from(searchIds)
      }

      return allowedWordIds ? Array.from(allowedWordIds) : null
    },
    [level1, selectedBookId, selectedPubKey, debouncedSearch],
  )

  const fetchWordsPage = useCallback(
    async (
      targetUserId: string,
      pageCursor: KeysetCursor | null,
      reset: boolean,
    ) => {
      const reqNonce = ++fetchNonceRef.current
      if (reset) setLoading(true)
      else setLoadingMore(true)

      try {
        const matchingIds = await resolveMatchingWordIds(targetUserId)
        if (reqNonce !== fetchNonceRef.current) return

        if (matchingIds !== null && matchingIds.length === 0) {
          if (reset) setWords([])
          setHasMore(false)
          setCursor(null)
          return
        }

        const runSingleQuery = async (subsetIds: string[] | null) => {
          let query = supabase
            .from('user_words')
            .select(USER_WORD_SELECT)
            .eq('user_id', targetUserId)
            .eq('is_saved', true)

          if (subsetIds) {
            query = query.in('word_id', subsetIds)
          }

          if (pageCursor) {
            if (pageCursor.savedAt) {
              query = query.or(
                `saved_at.lt.${pageCursor.savedAt},and(saved_at.eq.${pageCursor.savedAt},word_id.lt.${pageCursor.wordId}),saved_at.is.null`,
              )
            } else {
              query = query
                .is('saved_at', null)
                .lt('word_id', pageCursor.wordId)
            }
          }

          query = query
            .order('saved_at', { ascending: false, nullsFirst: false })
            .order('word_id', { ascending: false })
            .limit(PAGE_SIZE + 1)

          const { data, error } = await query
          if (error) throw error
          return (data ?? []) as RawJoinedUserWord[]
        }

        let rawRows: RawJoinedUserWord[] = []
        if (matchingIds === null || matchingIds.length <= 150) {
          rawRows = await runSingleQuery(matchingIds)
        } else {
          const chunks: string[][] = []
          for (let i = 0; i < matchingIds.length; i += 150) {
            chunks.push(matchingIds.slice(i, i + 150))
          }
          const chunkResults = await Promise.all(
            chunks.map((chunk) => runSingleQuery(chunk)),
          )
          rawRows = chunkResults.flat().sort(compareKeysetDesc)
        }

        if (reqNonce !== fetchNonceRef.current) return

        const pageHasMore = rawRows.length > PAGE_SIZE
        const slicedRows = rawRows.slice(0, PAGE_SIZE)

        const pageWordIds = slicedRows.map((r) => r.word_id)
        const originsByWordId = new Map<string, WordOriginEntry[]>()

        if (pageWordIds.length > 0) {
          const { data: originRows, error: originErr } = await supabase
            .from('user_word_origins')
            .select(
              'id, word_id, origin_type, origin_id, origin_title, publication, context_sentence, created_at',
            )
            .eq('user_id', targetUserId)
            .in('word_id', pageWordIds)
            .order('created_at', { ascending: false })

          if (originErr) throw originErr

          for (const row of (originRows ?? []) as WordOriginEntry[]) {
            const list = originsByWordId.get(row.word_id) ?? []
            list.push(row)
            originsByWordId.set(row.word_id, list)
          }
        }

        if (reqNonce !== fetchNonceRef.current) return

        const normalized: VaultSavedWordItem[] = slicedRows
          .map((row) => ({
            ...row,
            word: Array.isArray(row.word) ? row.word[0] || null : row.word,
            origins: originsByWordId.get(row.word_id) ?? [],
          }))
          .filter((item) => item.word !== null)

        const lastRow = slicedRows[slicedRows.length - 1]
        const nextCursor: KeysetCursor | null =
          pageHasMore && lastRow
            ? {
                savedAt: lastRow.saved_at ?? null,
                wordId: lastRow.word_id,
              }
            : null

        setHasMore(pageHasMore)
        setCursor(nextCursor)
        setWords((prev) => (reset ? normalized : [...prev, ...normalized]))
      } catch (err) {
        console.error('Error fetching saved words:', err)
      } finally {
        if (reqNonce === fetchNonceRef.current) {
          setLoading(false)
          setLoadingMore(false)
        }
      }
    },
    [resolveMatchingWordIds],
  )

  useEffect(() => {
    if (authLoading || !user) return
    void fetchWordsPage(user.id, null, true)
  }, [user, authLoading, fetchWordsPage])

  const displayedWords = useMemo(() => {
    if (sortBy === 'newest') return words
    return [...words].sort((a, b) => {
      if (sortBy === 'az') {
        return (a.word?.word || '').localeCompare(b.word?.word || '')
      }
      if (sortBy === 'box1') {
        if (a.leitner_box !== b.leitner_box) {
          return a.leitner_box - b.leitner_box
        }
        const aDue = a.next_review && a.next_review <= todayDhaka ? 0 : 1
        const bDue = b.next_review && b.next_review <= todayDhaka ? 0 : 1
        if (aDue !== bDue) return aDue - bDue
      }
      return compareKeysetDesc(a, b)
    })
  }, [words, sortBy, todayDhaka])

  const playAudio = useCallback((text: string) => {
    if ('speechSynthesis' in window && text) {
      window.speechSynthesis.cancel()
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.lang = 'en-US'
      utterance.rate = 0.9
      window.speechSynthesis.speak(utterance)
    }
  }, [])

  const handleSaveNote = useCallback(
    async (item: VaultSavedWordItem, cleanNote: string | null) => {
      if (!user) return
      const { error } = await supabase
        .from('user_words')
        .update({ note: cleanNote })
        .eq('id', item.id)
        .eq('user_id', user.id)

      if (error) throw error

      setWords((prev) =>
        prev.map((w) => (w.id === item.id ? { ...w, note: cleanNote } : w)),
      )
    },
    [user],
  )

  const handleRemoveWord = useCallback(
    async (item: VaultSavedWordItem) => {
      if (!user) return
      setRemovingWordId(item.word_id)
      try {
        if (level1 === 'book' && selectedBookId !== 'all') {
          await unsaveWordFromReading(item.word_id, {
            originType: 'book',
            originId: selectedBookId,
          })
        } else if (level1 === 'newspaper' && selectedPubKey !== 'all') {
          const matchedOrigins = item.origins.filter(
            (o) =>
              o.origin_type === 'newspaper' &&
              getNewspaperGroupKey(o) === selectedPubKey,
          )
          if (matchedOrigins.length > 0) {
            for (const orig of matchedOrigins) {
              await unsaveWordFromReading(item.word_id, {
                originType: orig.origin_type,
                originId: orig.origin_id,
              })
            }
          } else {
            await unsaveWordFromReading(item.word_id, {
              originType: 'newspaper',
              originId: selectedPubKey,
            })
          }
        } else if (level1 === 'book' || level1 === 'newspaper') {
          const catOrigins = item.origins.filter(
            (o) => o.origin_type === level1,
          )
          if (catOrigins.length > 0) {
            for (const orig of catOrigins) {
              await unsaveWordFromReading(item.word_id, {
                originType: orig.origin_type,
                originId: orig.origin_id,
              })
            }
          } else {
            await unsaveWordFromReading(item.word_id)
          }
        } else {
          await unsaveWordFromReading(item.word_id)
        }

        // Optimistic list & origin summary update
        setWords((prev) => prev.filter((w) => w.word_id !== item.word_id))
        const wasDue =
          item.is_seen &&
          Boolean(item.next_review && item.next_review <= todayDhaka)

        setOriginSummary((prev) =>
          prev
            .map((row) => {
              const matchesBook =
                level1 === 'book' &&
                row.origin_type === 'book' &&
                (selectedBookId === 'all' || row.origin_id === selectedBookId)
              const matchesPaper =
                level1 === 'newspaper' &&
                row.origin_type === 'newspaper' &&
                (selectedPubKey === 'all' || row.origin_id === selectedPubKey)
              const matchesAll = level1 === 'all'

              if (!matchesBook && !matchesPaper && !matchesAll) return row

              const removedInItem = item.origins.some((o) =>
                o.origin_type === 'newspaper'
                  ? row.origin_type === 'newspaper' &&
                    getNewspaperGroupKey(o) === row.origin_id
                  : o.origin_type === row.origin_type &&
                    o.origin_id === row.origin_id,
              )
              if (!removedInItem) return row

              return {
                ...row,
                total_count: Math.max(0, row.total_count - 1),
                due_count: wasDue
                  ? Math.max(0, row.due_count - 1)
                  : row.due_count,
              }
            })
            .filter((row) => row.total_count > 0),
        )

        await Promise.all([
          refreshSummary(),
          loadOriginAndTotalSummary(user.id),
        ])
      } catch (err) {
        console.error('Error unsaving word:', err)
      } finally {
        setRemovingWordId(null)
      }
    },
    [
      user,
      level1,
      selectedBookId,
      selectedPubKey,
      todayDhaka,
      refreshSummary,
      loadOriginAndTotalSummary,
    ],
  )

  const handleSelectCategory = (nextCat: OriginCategoryTab) => {
    setLevel1(nextCat)
    if (nextCat !== 'book') {
      setSelectedBookId('all')
      setBookPickerQuery('')
    }
    if (nextCat !== 'newspaper') {
      setSelectedPubKey('all')
    }
  }

  // Compute scoped Revision URL & metrics for active L1/L2
  const scopedInfo = useMemo(() => {
    if (level1 === 'book') {
      if (selectedBookRow) {
        return {
          label: selectedBookRow.origin_title,
          dueCount: selectedBookRow.due_count,
          href: `/revision?scope=book&id=${encodeURIComponent(selectedBookRow.origin_id)}`,
        }
      }
      return {
        label: 'সব বই',
        dueCount: bookTabDue,
        href: '/revision?scope=book',
      }
    }

    if (level1 === 'newspaper') {
      if (selectedNewspaperRow) {
        const pubParam = selectedNewspaperRow.publication
          ? `&pub=${encodeURIComponent(selectedNewspaperRow.publication)}`
          : `&id=${encodeURIComponent(selectedNewspaperRow.origin_id)}`
        return {
          label: selectedNewspaperRow.origin_title,
          dueCount: selectedNewspaperRow.due_count,
          href: `/revision?scope=newspaper${pubParam}`,
        }
      }
      return {
        label: 'সব পত্রিকা',
        dueCount: newspaperTabDue,
        href: '/revision?scope=newspaper',
      }
    }

    return null
  }, [
    level1,
    selectedBookRow,
    bookTabDue,
    selectedNewspaperRow,
    newspaperTabDue,
  ])

  // ── Not Logged In State ───────────────────────────────────────────────
  if (!authLoading && !user) {
    return (
      <div className="min-h-screen bg-paper">
        <div className="max-w-xl mx-auto px-4 py-5 space-y-6 animate-fade-in">
          <header className="md:hidden flex items-center justify-between pb-3 border-b border-ink/10">
            <Logo className="h-9 w-auto" />
            <Link
              to="/articles?category=story&shelf=vocab"
              className="text-xs font-bold text-brand hover:underline inline-flex items-center gap-1"
            >
              <span>ভোকাবুলারি বই দেখুন</span>
              <ArrowRight size={13} />
            </Link>
          </header>

          <div className="bg-surface border border-ink/10 rounded-card card-elevated text-center py-10 px-5 space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-brand-50 border border-brand/20 text-brand flex items-center justify-center mx-auto">
              <BookMarked size={28} />
            </div>
            <h1 className="font-serif text-2xl font-bold text-ink">
              আমার শব্দভাণ্ডার (My Words)
            </h1>
            <p className="text-sm text-ink-2 max-w-sm mx-auto leading-relaxed">
              আপনার সংরক্ষিত শব্দ, ব্যক্তিগত নোট এবং FSRS-6 রিভিশন দেখতে অনুগ্রহ করে লগইন করুন।
            </p>
            <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
              <Link to="/login" className="btn-primary text-sm py-2.5 px-6">
                <LogIn size={16} />
                <span>লগইন করুন (Sign In)</span>
              </Link>
              <Link to="/articles?category=story&shelf=vocab" className="btn-secondary text-sm py-2.5 px-4">
                <span>ভোকাবুলারি বই দেখুন</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const catchupDays = Math.ceil(dueReviewsCount / 10)
  const activeOriginSelection =
    level1 === 'book'
      ? selectedBookId
      : level1 === 'newspaper'
        ? selectedPubKey
        : 'all'

  return (
    <div className="min-h-screen bg-paper">
      <div className="max-w-xl mx-auto px-4 pt-4 pb-28 space-y-4 animate-fade-in">
        {/* Compact Mobile Top Header */}
        <header className="md:hidden flex items-center justify-between pb-2.5 border-b border-ink/10">
          <Logo className="h-8 w-auto" />
          <Link
            to="/articles?category=story&shelf=vocab"
            className="text-xs font-bold text-brand hover:underline inline-flex items-center gap-1"
          >
            <span>ভোকাবুলারি বই দেখুন</span>
            <ArrowRight size={13} />
          </Link>
        </header>

        {/* Clean Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-ink tracking-tight">
              আমার শব্দভাণ্ডার
            </h1>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-brand-50 text-brand border border-brand/20 inline-flex items-center gap-1 tabular-nums">
              <BookMarked size={12} />
              <span>{toBnDigits(totalSavedCount)}টি শব্দ</span>
            </span>
          </div>

          <Link
            to="/articles?category=story&shelf=vocab"
            className="hidden md:inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline shrink-0"
          >
            <span>ভোকাবুলারি বই দেখুন</span>
            <ArrowRight size={13} />
          </Link>
        </div>

        {/* ── 1. Primary Global Calm Revision Plan Card (Backlog-Safe) ─── */}
        {!summaryLoading && (
          dueReviewsCount > 30 ? (
            <section
              aria-label="আজকের রিভিশন পরিকল্পনা"
              className="bg-gold-soft border border-gold/30 rounded-card p-4 space-y-3 shadow-e1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface text-gold-ink border border-gold/25 text-xs font-bold">
                  <RotateCcw size={12} />
                  <span>আজকের জন্য বাছাই করা ১০টি</span>
                </span>
                <Link
                  to="/quiz?source=saved"
                  className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline"
                >
                  <CheckSquare size={13} />
                  <span>সংরক্ষিত শব্দে কুইজ</span>
                </Link>
              </div>

              <div>
                <h2 className="font-serif text-lg sm:text-xl font-bold text-ink">
                  চাপ নেই — আজ শুধু ১০টি শব্দ
                </h2>
                <p className="text-xs text-gold-ink/90 mt-1 leading-relaxed">
                  সবচেয়ে জরুরি শব্দগুলো আগে রাখা হয়েছে। প্রতিদিন ১০টি করে করলে{' '}
                  {toBnDigits(catchupDays)} দিনে সব জমে থাকা শেষ হবে।
                </p>
              </div>

              <Link
                to="/revision"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-brand text-white text-xs font-bold shadow-e1 press"
              >
                <span>আজকের ১০টি রিভিশন শুরু করুন</span>
                <ArrowRight size={14} />
              </Link>
            </section>
          ) : todaysPlanCount > 0 ? (
            <section
              aria-label="আজকের রিভিশন পরিকল্পনা"
              className="bg-gold-soft border border-gold/30 rounded-card p-4 space-y-3 shadow-e1"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-gold-ink">
                  <RotateCcw size={13} />
                  <span>আজকের রিভিশন পরিকল্পনা</span>
                </span>
                <Link
                  to="/quiz?source=saved"
                  className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline"
                >
                  <CheckSquare size={13} />
                  <span>সংরক্ষিত শব্দে কুইজ</span>
                </Link>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="font-serif text-lg font-bold text-ink">
                  আজ {toBnDigits(todaysPlanCount)}টি শব্দ ঝালিয়ে নিন
                </p>
                <Link
                  to="/revision"
                  className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-brand text-white text-xs font-bold shadow-e1 shrink-0 press"
                >
                  <span>রিভিশন শুরু করুন</span>
                  <ArrowRight size={14} />
                </Link>
              </div>
            </section>
          ) : (
            <section
              aria-label="আজকের রিভিশন অবস্থা"
              className="bg-leaf-soft border border-brand/20 rounded-card px-4 py-3 flex flex-wrap items-center justify-between gap-2.5"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-brand-900 flex items-center gap-1.5">
                  <CheckCircle2 size={15} className="text-brand shrink-0" />
                  <span>আজ কিছু বাকি নেই ✓</span>
                </p>
                <p className="text-xs text-brand-900/80 mt-0.5">
                  বই বা পত্রিকা থেকে নতুন শব্দ সেভ করলে আগামীকাল রিভিশনে যুক্ত হবে।
                </p>
              </div>

              <Link
                to="/quiz?source=saved"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-surface border border-brand/25 text-brand text-xs font-bold shrink-0 press"
              >
                <CheckSquare size={13} />
                <span>সংরক্ষিত শব্দে কুইজ</span>
              </Link>
            </section>
          )
        )}

        {/* ── 2. 3-Level Source Filter Hub + Search & Sort ─────────────── */}
        <section
          aria-label="সংরক্ষিত শব্দ ও উৎস"
          className="bg-surface border border-ink/10 rounded-card p-4 space-y-3.5 shadow-e1"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-lg font-bold text-ink">
              সংরক্ষিত শব্দ ও উৎস
            </h2>
            <span className="text-xs font-semibold text-ink-3 tabular-nums">
              মোট {toBnDigits(totalSavedCount)}টি
            </span>
          </div>

          {/* Level 1: 3-Column Segmented Category Tabs */}
          <div
            role="tablist"
            aria-label="উৎসের ধরন"
            className="grid grid-cols-3 gap-1.5 bg-surface-2/80 p-1 rounded-2xl border border-ink/10"
          >
            {(
              [
                { id: 'all', label: 'সব শব্দ', count: totalSavedCount, icon: BookMarked },
                { id: 'book', label: 'বই', count: bookTabTotal, icon: BookOpen },
                { id: 'newspaper', label: 'পত্রিকা', count: newspaperTabTotal, icon: Newspaper },
              ] as Array<{
                id: OriginCategoryTab
                label: string
                count: number
                icon: typeof BookMarked
              }>
            ).map((tab) => {
              const Icon = tab.icon
              const active = level1 === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectCategory(tab.id)}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors press ${
                    active
                      ? 'bg-brand text-white shadow-e1'
                      : 'text-ink-2 hover:text-ink'
                  }`}
                >
                  <Icon size={13} className="shrink-0" />
                  <span className="truncate">{tab.label}</span>
                  <span className="tabular-nums opacity-85">
                    ({toBnDigits(tab.count)})
                  </span>
                </button>
              )
            })}
          </div>

          {/* Level 2: Book Source Chips or Searchable Picker (>8 books) */}
          {level1 === 'book' && (
            <div className="space-y-2">
              {bookOrigins.length > 8 && (
                <div className="relative">
                  <Search
                    size={14}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-3"
                  />
                  <input
                    type="search"
                    value={bookPickerQuery}
                    onChange={(e) => setBookPickerQuery(e.target.value)}
                    placeholder="বইয়ের নাম দিয়ে খুঁজুন..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-ink/15 bg-paper text-xs text-ink placeholder:text-ink-3 focus:outline-none focus:border-brand"
                  />
                </div>
              )}

              <div
                className={
                  bookOrigins.length > 8
                    ? 'flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1'
                    : 'flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none'
                }
              >
                <button
                  type="button"
                  onClick={() => setSelectedBookId('all')}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 border transition-colors press ${
                    selectedBookId === 'all'
                      ? 'bg-brand text-white border-brand shadow-e1'
                      : 'bg-paper text-ink-2 border-ink/15 hover:border-brand/40'
                  }`}
                >
                  সব বই একসাথে ({toBnDigits(bookTabTotal)})
                </button>

                {filteredBookPickerOptions.map((book) => {
                  const active = selectedBookId === book.origin_id
                  return (
                    <button
                      key={book.origin_id}
                      type="button"
                      onClick={() => setSelectedBookId(book.origin_id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 border transition-colors press ${
                        active
                          ? 'bg-brand text-white border-brand shadow-e1'
                          : 'bg-paper text-ink-2 border-ink/15 hover:border-brand/40'
                      }`}
                    >
                      {book.origin_title} ({toBnDigits(book.total_count)})
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          {/* Level 2: Newspaper Publication / Desk Chips */}
          {level1 === 'newspaper' && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
              <button
                type="button"
                onClick={() => setSelectedPubKey('all')}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 border transition-colors press ${
                  selectedPubKey === 'all'
                    ? 'bg-brand text-white border-brand shadow-e1'
                    : 'bg-paper text-ink-2 border-ink/15 hover:border-brand/40'
                }`}
              >
                সব পত্রিকা একসাথে ({toBnDigits(newspaperTabTotal)})
              </button>

              {newspaperOrigins.map((pub) => {
                const active = selectedPubKey === pub.origin_id
                return (
                  <button
                    key={pub.origin_id}
                    type="button"
                    onClick={() => setSelectedPubKey(pub.origin_id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 border transition-colors press ${
                      active
                        ? 'bg-brand text-white border-brand shadow-e1'
                        : 'bg-paper text-ink-2 border-ink/15 hover:border-brand/40'
                    }`}
                  >
                    {pub.origin_title} ({toBnDigits(pub.total_count)})
                  </button>
                )
              })}
            </div>
          )}

          {/* Level 3: Scoped Revision Action Row */}
          {scopedInfo && (
            scopedInfo.dueCount > 0 ? (
              <div className="p-3 rounded-2xl bg-brand-50 border border-brand/20 flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink truncate">
                    {scopedInfo.label}
                  </p>
                  <p className="text-xs text-brand font-semibold tabular-nums">
                    আজকের বাকি: {toBnDigits(scopedInfo.dueCount)}টি
                  </p>
                </div>

                <Link
                  to={scopedInfo.href}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-brand text-white text-xs font-bold shadow-e1 shrink-0 press"
                >
                  <span>এই উৎসের রিভিশন</span>
                  <ArrowRight size={13} />
                </Link>
              </div>
            ) : (
              <div className="p-3 rounded-2xl bg-leaf-soft/70 border border-brand/15 flex items-center gap-2 text-xs font-semibold text-brand-900">
                <CheckCircle2 size={14} className="text-brand shrink-0" />
                <span>
                  এই উৎসে আজ কোনো রিভিশন বাকি নেই ✓ ({scopedInfo.label})
                </span>
              </div>
            )
          )}

          {/* Search & Sort Controls */}
          <div className="space-y-2.5 pt-1 border-t border-ink/10">
            <div className="relative">
              <Search
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3"
              />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="শব্দ, বাংলা অর্থ, উৎস বা নোট দিয়ে খুঁজুন..."
                className="w-full pl-10 pr-16 py-2.5 rounded-2xl border border-ink/15 bg-paper text-sm text-ink placeholder:text-ink-3 focus:outline-none focus:border-brand"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-ink-3 hover:text-ink"
                >
                  মুছুন
                </button>
              )}
            </div>

            <div className="flex items-center justify-between text-xs text-ink-3">
              <div className="flex items-center gap-1.5 font-medium">
                <ArrowUpDown size={13} className="text-brand" />
                <span>সাজান:</span>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="bg-paper border border-ink/15 rounded-lg px-2 py-1 text-xs text-ink font-semibold focus:outline-none focus:border-brand"
                >
                  <option value="newest">নতুন আগে</option>
                  <option value="az">A–Z</option>
                  <option value="box1">Box 1 আগে</option>
                </select>
              </div>

              <span className="font-semibold text-ink-2 tabular-nums">
                {toBnDigits(displayedWords.length)}টি প্রদর্শিত
              </span>
            </div>
          </div>
        </section>

        {/* ── 4. Filtered Keyset Paginated Saved Word Cards ───────────── */}
        {loading ? (
          <div className="py-14 text-center">
            <Loader2 size={30} className="animate-spin text-brand mx-auto mb-2" />
            <p className="text-xs text-ink-3">আপনার সংরক্ষিত শব্দ লোড হচ্ছে...</p>
          </div>
        ) : displayedWords.length === 0 ? (
          totalSavedCount === 0 && level1 === 'all' && !debouncedSearch ? (
            <div className="bg-surface border border-ink/10 rounded-card card-elevated text-center py-10 px-5 space-y-3">
              <BookOpen size={32} className="text-brand mx-auto opacity-80" />
              <h3 className="font-serif text-xl font-bold text-ink">
                এখনো কোনো শব্দ সেভ করা হয়নি
              </h3>
              <p className="text-xs text-ink-2 max-w-xs mx-auto leading-relaxed">
                বই বা পত্রিকা পড়ার সময় যেকোনো শব্দের ওপর ট্যাপ করে{' '}
                <strong>&quot;Save Word&quot;</strong> চাপলেই এখানে জমা হবে।
              </p>
              <div className="pt-2">
                <Link
                  to="/articles"
                  className="btn-primary inline-flex text-xs py-2.5 px-5"
                >
                  <span>পাঠাগারে যান ও পড়া শুরু করুন</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="bg-surface border border-ink/10 rounded-card card-elevated text-center py-10 px-5 space-y-3">
              <p className="text-sm font-bold text-ink">
                এই ফিল্টারে কোনো শব্দ পাওয়া যায়নি
              </p>
              <p className="text-xs text-ink-3">
                অন্য উৎস বা কীওয়ার্ড দিয়ে খুঁজে দেখুন।
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchInput('')
                  setDebouncedSearch('')
                  handleSelectCategory('all')
                }}
                className="btn-secondary text-xs py-2 px-4 mx-auto"
              >
                ফিল্টার রিসেট করুন
              </button>
            </div>
          )
        ) : (
          <div className="space-y-3">
            {displayedWords.map((item) => (
              <WordVaultCard
                key={item.id}
                item={item}
                todayDhaka={todayDhaka}
                contextSentence={pickContextSentence(
                  item,
                  level1,
                  activeOriginSelection,
                )}
                removing={removingWordId === item.word_id}
                onPlayAudio={playAudio}
                onSaveNote={handleSaveNote}
                onRemoveWord={handleRemoveWord}
              />
            ))}

            {hasMore && cursor && user && (
              <div className="pt-2 text-center">
                <button
                  type="button"
                  disabled={loadingMore}
                  onClick={() => void fetchWordsPage(user.id, cursor, false)}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-full bg-surface border border-brand/30 text-brand text-xs font-bold shadow-e1 press disabled:opacity-60"
                >
                  {loadingMore ? (
                    <>
                      <Loader2 size={14} className="animate-spin" />
                      <span>লোড হচ্ছে...</span>
                    </>
                  ) : (
                    <span>আরও শব্দ দেখুন</span>
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
