import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Calendar, Clock, ChevronRight, BookOpen, ArrowLeft } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import type { Article } from '../../types'
import Logo from '../../components/Logo'
import { Skeleton } from '../../components/ui/Skeleton'
import { EmptyState } from '../../components/ui/EmptyState'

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
    <div className="min-h-screen bg-paper">
      <div className="max-w-xl mx-auto px-4 py-5 pb-28 animate-fade-in space-y-6">
        {/* Top bar */}
        <div className="flex items-center justify-between pb-3 border-b border-ink/10">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-2 hover:text-brand transition-colors press"
          >
            <ArrowLeft size={16} />
            <span>হোম (Home)</span>
          </Link>
          <Logo className="h-8 w-auto" />
        </div>

        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-ink tracking-tight">
            সম্পাদকীয় সংগ্রহশালা (Articles Archive)
          </h1>
          <p className="text-xs text-ink-2 mt-1">
            পূর্ববর্তী প্রকাশিত সমস্ত সংবাদপত্র ও সম্পাদকীয় পড়ে আপনার ইংরেজি চর্চা বজায় রাখুন।
          </p>
        </div>

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-44 w-full rounded-card" />
            <Skeleton className="h-44 w-full rounded-card" />
            <Skeleton className="h-44 w-full rounded-card" />
          </div>
        ) : articles.length === 0 ? (
          <EmptyState
            icon={<BookOpen size={24} />}
            title="কোনো পূর্ববর্তী আর্টিকেল নেই"
            description="অ্যাডমিন নতুন আর্টিকেল প্রকাশ করলে এখানে দেখা যাবে।"
          />
        ) : (
          <div className="space-y-4">
            {articles.map(art => (
              <Link
                key={art.id}
                to={`/article/${art.id}`}
                className="block bg-surface border border-ink/10 rounded-card p-4 sm:p-5 card-elevated press transition-colors hover:border-brand/30 group"
              >
                <div className="flex items-center justify-between gap-2 mb-2.5 flex-wrap">
                  <span className="bg-brand-50 text-brand text-xs font-semibold px-2.5 py-0.5 rounded-full uppercase">
                    {art.section || 'Editorial'}
                  </span>
                  <span className="text-xs text-ink-3 tabular-nums flex items-center gap-1">
                    <Calendar size={13} />
                    {new Date(art.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </span>
                </div>

                <h2 className="font-serif font-semibold text-xl sm:text-[22px] leading-[1.3] text-ink group-hover:text-brand transition-colors">
                  {art.title}
                </h2>

                {art.subtitle && (
                  <p className="font-serif text-xs text-ink-2 line-clamp-1 mt-1">
                    {art.subtitle}
                  </p>
                )}

                <p className="font-serif text-[15px] leading-relaxed text-ink-2 line-clamp-2 mt-2">
                  {art.body_md}
                </p>

                <div className="flex items-center justify-between mt-4 pt-3 border-t border-ink/5 text-xs text-ink-3">
                  <span className="flex items-center gap-1 font-medium tabular-nums">
                    <Clock size={13} />
                    {art.read_minutes || 4} মিনিট পঠন
                  </span>
                  <span className="text-sm font-semibold text-brand flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                    <span>পড়ুন</span>
                    <ChevronRight size={15} />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
