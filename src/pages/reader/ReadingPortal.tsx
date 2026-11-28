import { useState, useEffect, useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { 
  Search, BookOpen, Newspaper, BookText, 
  GraduationCap, Calendar, ChevronRight, 
  Sparkles, Filter, Loader2, ArrowRight
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import type { Article } from '../../types'
import Logo from '../../components/Logo'

function upgradeCoverUrl(url?: string | null): string | undefined {
  if (!url) return undefined
  if (url.includes('ichef.bbci.co.uk')) {
    return url.replace(/\/(240|320|400|480)\//, '/976/')
  }
  if (url.includes('i.guim.co.uk')) {
    return url.replace(/([?&])width=\d+/, '$1width=900')
  }
  return url
}

const CORE_STOPWORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'from', 'are', 'was', 'were',
  'have', 'has', 'had', 'not', 'but', 'what', 'all', 'when', 'who', 'which',
  'their', 'they', 'will', 'would', 'could', 'should', 'there', 'been', 'into',
  'more', 'than', 'about', 'after', 'over', 'such', 'only', 'also', 'new',
  'one', 'two', 'first', 'year', 'years', 'time', 'some', 'many', 'most',
  'very', 'can', 'out', 'its', 'his', 'her', 'our', 'your', 'may', 'how',
])

function computeArticleCoverage(bodyMd: string, knownSet: Set<string>) {
  const words = (bodyMd.toLowerCase().match(/\b[a-z]{3,}\b/g) || [])
  if (words.length === 0) return { matchPct: 98, newCount: 0 }
  const unknownUnique = new Set<string>()
  let knownCount = 0
  for (const w of words) {
    if (CORE_STOPWORDS.has(w) || knownSet.has(w) || w.length <= 5) {
      knownCount++
    } else {
      unknownUnique.add(w)
    }
  }
  const matchPct = Math.min(99, Math.max(75, Math.round((knownCount / words.length) * 100)))
  return { matchPct, newCount: unknownUnique.size }
}

type CategoryFilter = 'all' | 'newspaper' | 'story' | 'journal' | 'passage'

const CATEGORIES: { id: CategoryFilter; label: string; sub: string; icon: any; color: string; bg: string; border: string }[] = [
  { id: 'all',       label: 'সবগুলো',            sub: 'All Library',   icon: Sparkles,      color: 'text-slate-800',  bg: 'bg-white',        border: 'border-slate-200' },
  { id: 'newspaper', label: 'পত্রিকা ও সম্পাদকীয়', sub: 'Newspapers',   icon: Newspaper,     color: 'text-[#0A5C46]', bg: 'bg-[#F0FAF5]',   border: 'border-[#A7F3D0]' },
  { id: 'story',     label: 'ইংরেজি গল্পের বই',     sub: 'Storybooks',   icon: BookOpen,      color: 'text-purple-700', bg: 'bg-purple-50',    border: 'border-purple-200' },
  { id: 'journal',   label: 'জার্নাল ও আর্টিকেল',   sub: 'Journals',     icon: GraduationCap, color: 'text-blue-700',   bg: 'bg-blue-50',      border: 'border-blue-200' },
  { id: 'passage',   label: 'পরীক্ষার প্যাসেজ',     sub: 'Exam Passages',icon: BookText,      color: 'text-amber-800',  bg: 'bg-amber-50',     border: 'border-amber-200' },
]

function LevelBadge({ level }: { level?: string | null }) {
  if (!level) return null
  if (level === 'easy')     return <span className="badge-easy">সহজ · Easy</span>
  if (level === 'bcs')      return <span className="badge-bcs">BCS</span>
  if (level === 'advanced') return <span className="badge-advanced">Advanced</span>
  return null
}

export default function ReadingPortal() {
  const [searchParams] = useSearchParams()
  const { user } = useAuth()
  const initialCat = (searchParams.get('category') as CategoryFilter) || 'all'

  const [articles, setArticles] = useState<Article[]>([])
  const [knownWords, setKnownWords] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>(
    ['all', 'newspaper', 'story', 'journal', 'passage'].includes(initialCat) ? initialCat : 'all'
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedMonth, setSelectedMonth] = useState<string>('all')

  useEffect(() => {
    const cat = searchParams.get('category') as CategoryFilter
    if (cat && ['all', 'newspaper', 'story', 'journal', 'passage'].includes(cat)) {
      setActiveCategory(cat)
    }
  }, [searchParams])

  useEffect(() => {
    if (!user) {
      setKnownWords(new Set())
      return
    }
    supabase
      .from('user_words')
      .select('word:dictionary(word, word_root)')
      .eq('user_id', user.id)
      .then(({ data }) => {
        if (!data) return
        const s = new Set<string>()
        data.forEach((row: any) => {
          const d = Array.isArray(row.word) ? row.word[0] : row.word
          if (d?.word) s.add(d.word.toLowerCase())
          if (d?.word_root) s.add(d.word_root.toLowerCase())
        })
        setKnownWords(s)
      })
  }, [user])

  useEffect(() => {
    async function fetchPortalContent() {
      try {
        const { data } = await supabase
          .from('articles')
          .select('*')
          .eq('is_published', true)
          .order('published_at', { ascending: false })
          .order('created_at', { ascending: false })

        if (data) setArticles(data as Article[])
      } catch (err) {
        console.error('Error fetching reading portal articles:', err)
      } finally {
        setLoading(false)
      }
    }

    fetchPortalContent()
  }, [])

  // Filter articles based on active category, search, and month
  const filteredArticles = articles.filter(art => {
    // 1. Category filter
    if (activeCategory !== 'all') {
      const sec = art.section?.toLowerCase() || 'newspaper'
      if (activeCategory === 'newspaper' && (sec === 'newspaper' || sec === 'editorial' || sec === 'front_page')) {
        // match
      } else if (sec !== activeCategory) {
        return false
      }
    }

    // 2. Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      const matchTitle = art.title.toLowerCase().includes(q)
      const matchSub = art.subtitle?.toLowerCase().includes(q)
      const matchBody = art.body_md.toLowerCase().includes(q)
      const matchAuthor = art.author?.toLowerCase().includes(q)
      if (!matchTitle && !matchSub && !matchBody && !matchAuthor) return false
    }

    // 3. Month filter
    if (selectedMonth !== 'all') {
      const artMonth = new Date(art.published_at).getMonth()
      const currentMonth = new Date().getMonth()
      if (selectedMonth === 'this_month' && artMonth !== currentMonth) return false
      if (selectedMonth === 'past_3_months') {
        const diff = (currentMonth - artMonth + 12) % 12
        if (diff > 3) return false
      }
    }

    return true
  })

  // Featured article (first one)
  const featured = articles[0]

  const coverageMap = useMemo(() => {
    const m: Record<string, { matchPct: number; newCount: number }> = {}
    articles.forEach(a => {
      m[a.id] = computeArticleCoverage(a.body_md, knownWords)
    })
    return m
  }, [articles, knownWords])

  // Group multi-chapter books (section === 'story' with shared source) into 1 single Book card
  const displayItems = useMemo(() => {
    const bookGroups = new Map<string, Article[]>()
    for (const art of filteredArticles) {
      if ((art.section || '').toLowerCase() === 'story' && art.source) {
        const list = bookGroups.get(art.source) || []
        list.push(art)
        bookGroups.set(art.source, list)
      }
    }

    const seenBooks = new Set<string>()
    const items: { article: Article; chapterCount: number; resumeChapterId?: string; resumeIndex?: number }[] = []

    for (const art of filteredArticles) {
      const sec = (art.section || '').toLowerCase()
      if (sec === 'story' && art.source) {
        if (seenBooks.has(art.source)) continue
        seenBooks.add(art.source)

        const group = bookGroups.get(art.source) || [art]
        // Sort ascending by published_at so Chapter 1 is first
        const sorted = [...group].sort((a, b) => a.published_at.localeCompare(b.published_at))
        let target = sorted[0]
        let resumeChapterId: string | undefined
        let resumeIndex: number | undefined

        try {
          const raw = localStorage.getItem(`englipro_book_resume_${encodeURIComponent(art.source)}`)
          const parsed = raw ? JSON.parse(raw) : null
          if (parsed?.chapterId && sorted.some(c => c.id === parsed.chapterId)) {
            resumeChapterId = parsed.chapterId
            resumeIndex = parsed.chapterIndex
          }
        } catch {}

        items.push({
          article: target,
          chapterCount: sorted.length,
          resumeChapterId,
          resumeIndex,
        })
      } else {
        items.push({ article: art, chapterCount: 1 })
      }
    }

    return items
  }, [filteredArticles])

  return (
    <div className="max-w-2xl mx-auto px-4 pt-5 pb-28 animate-fade-in font-ui space-y-6">

      {/* ── Top Header ──────────────────────────────────────────────────── */}
      <header className="flex items-center justify-between pb-2 border-b border-slate-200">
        <Logo className="h-9 w-auto" />
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-[#ECFDF5] text-[#0A5C46] border border-[#A7F3D0] flex items-center gap-1.5 shadow-sm">
            <BookOpen size={13} className="text-[#0A5C46]" />
            <span>পঠন সংগ্রহশালা ও লাইব্রেরি</span>
          </span>
        </div>
      </header>

      {/* ── Hero Banner ─────────────────────────────────────────────────── */}
      <div className="text-center pt-1 pb-1">
        <h1 className="font-display text-3xl sm:text-4xl font-black text-[#0B2A22] tracking-tight">
          ইংরেজি পাঠাগার ও সংগ্রহশালা
        </h1>
        <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-lg mx-auto">
          বিগত কয়েক মাসের সম্পাদকীয়, গল্পের বই, গবেষণা জার্নাল ও বিসিএস লিখিত প্যাসেজের সমৃদ্ধ সংকলন।
        </p>
      </div>

      {/* ── Search & Filter Controls ────────────────────────────────────── */}
      <div className="space-y-3">
        {/* Search Input */}
        <div className="relative">
          <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="সম্পাদকীয়, গল্পের বই বা লেখকের নাম দিয়ে খুঁজুন..."
            className="w-full pl-10 pr-4 py-3 rounded-2xl border border-slate-200 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#0A5C46] shadow-sm font-ui"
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

        {/* Category Segment Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
          {CATEGORIES.map(cat => {
            const Icon = cat.icon
            const isActive = activeCategory === cat.id

            return (
              <button
                key={cat.id}
                onClick={() => setActiveCategory(cat.id)}
                className={`flex items-center gap-2 px-3.5 py-2.5 rounded-2xl text-xs font-semibold shrink-0 transition-all active:scale-95 shadow-sm border ${
                  isActive
                    ? 'bg-[#0A5C46] text-white border-[#0A5C46] shadow-md shadow-emerald-900/10'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300'
                }`}
              >
                <Icon size={16} className={isActive ? 'text-white' : cat.color} />
                <span>{cat.label}</span>
              </button>
            )
          })}
        </div>

        {/* Secondary filters row (Month filter & count) */}
        <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
          <div className="flex items-center gap-1.5 font-medium">
            <Filter size={13} className="text-[#0A5C46]" />
            <span>সময়কাল:</span>
            <select
              value={selectedMonth}
              onChange={e => setSelectedMonth(e.target.value)}
              className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-slate-700 font-semibold focus:outline-none focus:border-[#0A5C46]"
            >
              <option value="all">সব সময় (All Time)</option>
              <option value="this_month">এই মাসের (This Month)</option>
              <option value="past_3_months">বিগত ৩ মাস (Past 3 Months)</option>
            </select>
          </div>

          <span className="font-semibold text-slate-600">
            {displayItems.length} টি পঠন উপাদান পাওয়া গেছে
          </span>
        </div>
      </div>

      {/* ── Featured Read (If no search query) ─────────────────────────── */}
      {!searchQuery && activeCategory === 'all' && featured && (
        <div className="card-pastel-green p-6 relative overflow-hidden">
          <div className="flex items-center justify-between mb-3">
            <span className="pill-badge bg-[#0A5C46] text-white font-bold">
              🌟 আজকের সেরা নির্বাচিত পঠন
            </span>
            <span className="text-xs font-semibold text-slate-500">
              {new Date(featured.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
            </span>
          </div>

          <h2 className="font-display text-2xl sm:text-3xl font-black text-[#0B2A22] leading-tight">
            {featured.title}
          </h2>

          {featured.subtitle && (
            <p className="font-ui text-sm text-slate-600 mt-1.5 line-clamp-1">
              {featured.subtitle}
            </p>
          )}

          <p className="font-body text-sm text-slate-700 line-clamp-2 mt-3 leading-relaxed">
            {featured.body_md}
          </p>

          <Link
            to={`/article/${featured.id}`}
            className="btn-primary w-full mt-4 text-sm"
          >
            <span>এখনই পড়ুন (Read Now)</span>
            <ArrowRight size={17} />
          </Link>
        </div>
      )}

      {/* ── Main Articles Grid / List ───────────────────────────────────── */}
      {loading ? (
        <div className="py-20 text-center">
          <Loader2 size={32} className="animate-spin text-[#0A5C46] mx-auto mb-2" />
          <p className="text-xs text-slate-500">পাঠাগার উপাদান লোড হচ্ছে...</p>
        </div>
      ) : filteredArticles.length === 0 ? (
        <div className="p-10 rounded-3xl bg-white border border-slate-200 text-center space-y-3 shadow-sm">
          <BookOpen size={36} className="text-[#0A5C46] mx-auto opacity-70" />
          <h3 className="font-display text-xl font-bold text-[#0B2A22]">কোনো উপাদান পাওয়া যায়নি</h3>
          <p className="text-xs text-slate-600 max-w-sm mx-auto">
            আপনার নির্বাচিত ক্যাটাগরি বা সার্চ কি-ওয়ার্ড দিয়ে কোনো আর্টিকেল পাওয়া যায়নি। অন্য ক্যাটাগরি সিলেক্ট করে দেখতে পারেন।
          </p>
          <button
            onClick={() => { setActiveCategory('all'); setSearchQuery(''); setSelectedMonth('all'); }}
            className="btn-secondary text-xs py-2 px-4 mx-auto mt-2"
          >
            সবগুলো দেখুন (Reset Filter)
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {displayItems.map(({ article: art, chapterCount, resumeChapterId, resumeIndex }) => {
            const sec = art.section?.toLowerCase() || 'newspaper'
            const isMultiChapterBook = sec === 'story' && chapterCount > 1 && Boolean(art.source)
            const targetId = resumeChapterId || art.id
            
            // Tag styling per segment
            const tagInfo = {
              newspaper: { label: 'পত্রিকা ও সম্পাদকীয়', bg: 'bg-[#F0FAF5]', text: 'text-[#0A5C46]', border: 'border-[#A7F3D0]' },
              editorial: { label: 'পত্রিকা ও সম্পাদকীয়', bg: 'bg-[#F0FAF5]', text: 'text-[#0A5C46]', border: 'border-[#A7F3D0]' },
              story:     { label: 'গল্পের বই ও সাহিত্য', bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200' },
              journal:   { label: 'গবেষণা জার্নাল',     bg: 'bg-blue-50',   text: 'text-blue-700',   border: 'border-blue-200' },
              passage:   { label: 'বিসিএস প্যাসেজ',     bg: 'bg-amber-50',  text: 'text-amber-800',  border: 'border-amber-200' },
            }[sec] || { label: 'সম্পাদকীয়', bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-200' }

            return (
              <Link
                key={art.id}
                to={`/article/${targetId}`}
                className="block bg-white rounded-3xl p-5 sm:p-6 border border-[#EAE6DC] hover:border-[#08543F] shadow-sm hover:shadow-lg hover:-translate-y-1 transition-all duration-200 group"
              >
                <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`pill-badge ${tagInfo.bg} ${tagInfo.text} border ${tagInfo.border} text-[11px] font-bold`}>
                      {tagInfo.label}
                    </span>
                    <LevelBadge level={art.level} />
                    {isMultiChapterBook && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#08543F] text-white">
                        {chapterCount}টি অধ্যায়
                      </span>
                    )}
                    {coverageMap[art.id] && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#EEF8D6] text-[#11231D]">
                        {coverageMap[art.id].matchPct}% Match · ~{coverageMap[art.id].newCount} new
                      </span>
                    )}
                    {resumeIndex && isMultiChapterBook && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FFD466] text-[#11231D]">
                        Resume · অধ্যায় {resumeIndex}/{chapterCount}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-slate-400 font-medium flex items-center gap-1">
                    <Calendar size={13} />
                    {new Date(art.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                </div>

                <h3 className="font-display text-xl sm:text-2xl font-bold text-[#11231D] group-hover:text-[#08543F] transition-colors leading-snug">
                  {isMultiChapterBook ? art.source : art.title}
                </h3>

                {art.cover_image && (
                  <div className="mt-3 rounded-2xl overflow-hidden border border-[#EAE6DC] bg-slate-100 aspect-[16/9]">
                    <img
                      src={upgradeCoverUrl(art.cover_image)}
                      alt={art.title}
                      className="w-full h-full object-cover object-top group-hover:scale-[1.03] transition-transform duration-300"
                      loading="lazy"
                    />
                  </div>
                )}

                {art.subtitle && (
                  <p className="font-ui text-xs text-slate-600 line-clamp-1 mt-1 font-medium">
                    {art.subtitle}
                  </p>
                )}

                <p className="font-body text-sm text-slate-700 line-clamp-2 mt-2 leading-relaxed">
                  {art.body_md}
                </p>

                <div className="flex items-center justify-between mt-4 pt-3.5 border-t border-slate-100 text-xs text-slate-500">
                  <span className="font-medium text-slate-600 truncate max-w-[200px]">
                    {art.source || art.author || 'Academic Desk'}
                  </span>

                  <span className="text-[#0A5C46] font-bold flex items-center gap-1 group-hover:translate-x-1 transition-transform shrink-0">
                    <span>পড়ুন</span>
                    <ChevronRight size={15} />
                  </span>
                </div>
              </Link>
            )
          })}
        </div>
      )}

    </div>
  )
}
