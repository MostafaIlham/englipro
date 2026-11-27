import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { 
  Search, BookOpen, Newspaper, BookText, 
  GraduationCap, Calendar, Clock, ChevronRight, 
  Sparkles, Filter, Loader2, ArrowRight
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { Article } from '../../types'
import Logo from '../../components/Logo'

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
  const [articles, setArticles] = useState<Article[]>([])
  const [loading, setLoading] = useState(true)
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedMonth, setSelectedMonth] = useState<string>('all')

  useEffect(() => {
    async function fetchPortalContent() {
      try {
        const { data } = await supabase
          .from('articles')
          .select('*')
          .eq('is_published', true)
          .order('published_at', { ascending: false })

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

  return (
    <div className="max-w-2xl mx-auto px-4 py-5 animate-fade-in font-ui space-y-6">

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
            {filteredArticles.length} টি পঠন উপাদান পাওয়া গেছে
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
          {filteredArticles.map(art => {
            const sec = art.section?.toLowerCase() || 'newspaper'
            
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
                to={`/article/${art.id}`}
                className="block bg-white rounded-3xl p-5 sm:p-6 border border-slate-200 hover:border-[#0A5C46] shadow-sm hover:shadow-md transition-all group"
              >
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-2">
                    <span className={`pill-badge ${tagInfo.bg} ${tagInfo.text} border ${tagInfo.border} text-[11px] font-bold`}>
                      {tagInfo.label}
                    </span>
                    <LevelBadge level={art.level} />
                  </div>
                  <span className="text-xs text-slate-400 font-medium flex items-center gap-1">
                    <Calendar size={13} />
                    {new Date(art.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                </div>

                <h3 className="font-display text-xl sm:text-2xl font-bold text-[#0B2A22] group-hover:text-[#0A5C46] transition-colors leading-snug">
                  {art.title}
                </h3>

                {art.cover_image && (
                  <div className="mt-3 rounded-2xl overflow-hidden border border-slate-100 max-h-44">
                    <img
                      src={art.cover_image}
                      alt={art.title}
                      className="w-full h-44 object-cover group-hover:scale-[1.02] transition-transform duration-300"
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
                  <div className="flex items-center gap-3">
                    <span className="font-medium text-slate-600 truncate max-w-[150px]">
                      {art.source || art.author || 'Academic Desk'}
                    </span>
                    <span>•</span>
                    <span className="flex items-center gap-1">
                      <Clock size={13} />
                      {art.read_minutes || 4} মিনিট পঠন
                    </span>
                  </div>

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
