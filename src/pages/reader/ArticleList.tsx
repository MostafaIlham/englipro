import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Calendar, Clock, ChevronRight, BookOpen, ArrowLeft, Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { Article } from '../../types'
import Logo from '../../components/Logo'

export default function ArticleList() {
  const [articles, setArticles] = useState<Article[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    async function fetchAll() {
      try {
        const { data } = await supabase
          .from('articles')
          .select('*')
          .eq('is_published', true)
          .order('published_at', { ascending: false })

        if (data) setArticles(data as Article[])
      } catch (err) {
        console.error('Error fetching articles:', err)
      } finally {
        setLoading(false)
      }
    }
    fetchAll()
  }, [])

  return (
    <div className="max-w-xl mx-auto px-4 py-5 animate-fade-in font-ui">
      {/* Top bar */}
      <div className="flex items-center justify-between pb-3 border-b border-slate-200 mb-5">
        <Link 
          to="/" 
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0A5C46] transition-colors"
        >
          <ArrowLeft size={16} />
          <span>হোম (Home)</span>
        </Link>
        <Logo className="h-8 w-auto" />
      </div>

      <div className="mb-6">
        <h1 className="font-display text-2xl sm:text-3xl font-black text-[#0B2A22]">
          সম্পাদকীয় সংগ্রহশালা (Articles Archive)
        </h1>
        <p className="text-xs text-slate-600 mt-1">
          পূর্ববর্তী প্রকাশিত সমস্ত সংবাদপত্র ও সম্পাদকীয় পড়ে আপনার ইংরেজি চর্চা বজায় রাখুন।
        </p>
      </div>

      {loading ? (
        <div className="py-16 text-center">
          <Loader2 size={32} className="animate-spin text-[#0A5C46] mx-auto mb-2" />
          <p className="text-xs text-slate-500">সম্পাদকীয় তালিকা লোড হচ্ছে...</p>
        </div>
      ) : articles.length === 0 ? (
        <div className="card-pastel-blue p-8 text-center space-y-3">
          <BookOpen size={32} className="text-[#0A5C46] mx-auto" />
          <h3 className="font-display text-xl font-bold text-[#0B2A22]">কোনো পূর্ববর্তী আর্টিকেল নেই</h3>
          <p className="text-xs text-slate-600">অ্যাডমিন নতুন আর্টিকেল প্রকাশ করলে এখানে দেখা যাবে।</p>
        </div>
      ) : (
        <div className="space-y-4">
          {articles.map(art => (
            <Link
              key={art.id}
              to={`/article/${art.id}`}
              className="block bg-white rounded-2xl p-5 border border-slate-200 hover:border-[#0A5C46] shadow-sm hover:shadow transition-all group"
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="pill-badge bg-emerald-50 text-[#0A5C46] border border-emerald-200 uppercase text-[10px]">
                  {art.section || 'Editorial'}
                </span>
                <span className="text-xs text-slate-400 font-medium flex items-center gap-1">
                  <Calendar size={13} />
                  {new Date(art.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                </span>
              </div>

              <h2 className="font-display text-xl font-bold text-[#0B2A22] group-hover:text-[#0A5C46] transition-colors leading-snug">
                {art.title}
              </h2>

              {art.subtitle && (
                <p className="font-body text-xs text-slate-600 line-clamp-1 mt-1">
                  {art.subtitle}
                </p>
              )}

              <p className="font-body text-xs text-slate-600 line-clamp-2 mt-2 leading-relaxed">
                {art.body_md}
              </p>

              <div className="flex items-center justify-between mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500">
                <span className="flex items-center gap-1">
                  <Clock size={13} />
                  {art.read_minutes || 4} মিনিট পঠন
                </span>
                <span className="text-[#0A5C46] font-bold flex items-center gap-1 group-hover:translate-x-1 transition-transform">
                  <span>পড়ুন (Read)</span>
                  <ChevronRight size={14} />
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
