import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Clock,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import {
  readStoryBookProgress,
  readStudioBookProgress,
} from '../../lib/bookProgressStorage'
import { Skeleton } from '../../components/ui/Skeleton'
import type { BookChapterRecord, BookRecord } from '../../types/bookBlocks'

export interface BookTocPageProps {
  mode: 'studio' | 'story'
}

interface TocChapterItem {
  id: string
  order: number
  title: string
  subtitle?: string | null
  wordCount: number
  estMinutes: number
  href: string
  isCompleted: boolean
}

interface TocBookViewData {
  title: string
  author: string | null
  categoryLabel: string
  coverUrl: string | null
  chapters: TocChapterItem[]
  resumeChapterHref: string | null
  readCount: number
}

type StudioBookRow = Pick<
  BookRecord,
  'id' | 'title' | 'author' | 'category' | 'level' | 'cover_url'
>

type StudioChapterRow = Pick<
  BookChapterRecord,
  'id' | 'idx' | 'title' | 'word_count' | 'published_at'
>

interface StoryArticleRow {
  id: string
  title: string
  subtitle: string | null
  source: string | null
  author: string | null
  cover_image: string | null
  read_minutes: number | null
  published_at: string
}

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d)
}

function formatStudioCategoryLabel(category: BookRecord['category']): string {
  switch (category) {
    case 'story':
      return 'সাহিত্য ও গল্পের বই'
    case 'ielts':
      return 'IELTS ভোকাবুলারি ও পাঠ'
    case 'bcs':
      return 'BCS প্রস্তুতি পাঠ'
    case 'nonfiction':
      return 'নন-ফিকশন বই'
  }
}

function cleanStoryChapterTitle(rawTitle: string, sourceTitle: string): string {
  const prefix = `${sourceTitle} — `
  if (rawTitle.startsWith(prefix)) {
    return rawTitle.slice(prefix.length).trim() || rawTitle
  }
  return rawTitle
}

function safeDecodeParam(raw?: string): string {
  if (!raw) return ''
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export default function BookTocPage({ mode }: BookTocPageProps) {
  const { bookId, sourceKey } = useParams<{ bookId?: string; sourceKey?: string }>()
  const decodedSource = safeDecodeParam(sourceKey)

  const [loading, setLoading] = useState(true)
  const [bookData, setBookData] = useState<TocBookViewData | null>(null)
  const [coverBroken, setCoverBroken] = useState(false)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setCoverBroken(false)

    async function loadStudioBook() {
      if (!bookId) {
        setBookData(null)
        setLoading(false)
        return
      }

      try {
        const [bookRes, chaptersRes] = await Promise.all([
          supabase
            .from('books')
            .select('id, title, author, category, level, cover_url')
            .eq('id', bookId)
            .maybeSingle(),
          supabase
            .from('book_chapters')
            .select('id, idx, title, word_count, published_at')
            .eq('book_id', bookId)
            .not('published_at', 'is', null)
            .order('idx', { ascending: true }),
        ])

        if (cancelled) return

        const row = bookRes.data as StudioBookRow | null
        if (!row) {
          setBookData(null)
          return
        }

        const rawChapters = (chaptersRes.data ?? []) as StudioChapterRow[]
        const progress = readStudioBookProgress(row.id)
        const completedSet = new Set(progress.completedIdxs)

        const chapters: TocChapterItem[] = rawChapters.map((ch, i) => {
          const wordCount = ch.word_count || 0
          const estMinutes = Math.max(1, Math.ceil(wordCount / 180))
          return {
            id: ch.id,
            order: i + 1,
            title: ch.title,
            wordCount,
            estMinutes,
            href: `/book/${row.id}?chapter=${ch.idx}`,
            isCompleted: completedSet.has(ch.idx),
          }
        })

        const resumeTarget =
          progress.lastChapterIdx !== null
            ? rawChapters.find((c) => c.idx === progress.lastChapterIdx) ?? null
            : null

        setBookData({
          title: row.title,
          author: row.author,
          categoryLabel: formatStudioCategoryLabel(row.category),
          coverUrl: row.cover_url,
          chapters,
          resumeChapterHref: resumeTarget
            ? `/book/${row.id}?chapter=${resumeTarget.idx}`
            : null,
          readCount: chapters.filter((c) => c.isCompleted).length,
        })
      } catch (err) {
        if (!cancelled) {
          console.error('Error loading studio book TOC:', err)
          setBookData(null)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    async function loadStoryBook() {
      if (!decodedSource) {
        setBookData(null)
        setLoading(false)
        return
      }

      try {
        const { data, error } = await supabase
          .from('articles')
          .select(
            'id, title, subtitle, source, author, cover_image, read_minutes, published_at',
          )
          .eq('source', decodedSource)
          .eq('is_published', true)
          .order('published_at', { ascending: true })

        if (error) throw error
        if (cancelled) return

        const rows = (data ?? []) as StoryArticleRow[]
        if (rows.length === 0) {
          setBookData(null)
          return
        }

        const first = rows[0]
        const coverUrl = rows.find((r) => Boolean(r.cover_image))?.cover_image ?? null
        const progress = readStoryBookProgress(decodedSource)
        const readSet = new Set(progress.readChapterIds)

        const chapters: TocChapterItem[] = rows.map((ch, i) => ({
          id: ch.id,
          order: i + 1,
          title: cleanStoryChapterTitle(ch.title, decodedSource),
          subtitle: ch.subtitle,
          wordCount: 0,
          estMinutes: ch.read_minutes || 4,
          href: `/article/${ch.id}`,
          isCompleted: readSet.has(ch.id),
        }))

        const resumeTarget =
          progress.chapterId && rows.some((r) => r.id === progress.chapterId)
            ? progress.chapterId
            : null

        setBookData({
          title: decodedSource,
          author: first.author,
          categoryLabel: 'সাহিত্য ও গল্পের বই',
          coverUrl,
          chapters,
          resumeChapterHref: resumeTarget ? `/article/${resumeTarget}` : null,
          readCount: chapters.filter((c) => c.isCompleted).length,
        })
      } catch (err) {
        if (!cancelled) {
          console.error('Error loading story book TOC:', err)
          setBookData(null)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    if (mode === 'studio') {
      void loadStudioBook()
    } else {
      void loadStoryBook()
    }

    return () => {
      cancelled = true
    }
  }, [mode, bookId, decodedSource])

  const progressPct = useMemo(() => {
    if (!bookData || bookData.chapters.length === 0) return 0
    return Math.min(
      100,
      Math.round((bookData.readCount / bookData.chapters.length) * 100),
    )
  }, [bookData])

  return (
    <div className="walnut-cabinet min-h-screen py-5 sm:py-8 px-3 sm:px-6">
      <div className="max-w-5xl mx-auto space-y-4">
        {/* Top Back Navigation & Optional Resume Pill */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <Link
            to="/articles?category=story"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-black/25 hover:bg-black/35 text-paper border border-white/15 backdrop-blur-sm text-xs font-semibold press transition-colors"
          >
            <ArrowLeft size={14} />
            <span>বইয়ের তাকে ফিরুন</span>
          </Link>

          {!loading && bookData?.resumeChapterHref && (
            <Link
              to={bookData.resumeChapterHref}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-leaf text-brand-900 text-xs font-bold shadow-e1 hover:brightness-95 press transition-all"
            >
              <span>
                {bookData.chapters.length > 0 &&
                bookData.readCount >= bookData.chapters.length
                  ? 'পুনরায় পড়ুন'
                  : 'সর্বশেষ পড়া চালিয়ে যান'}
              </span>
              <ArrowRight size={14} />
            </Link>
          )}
        </div>

        {/* Realistic Two-Page Open Hardcover Spread */}
        {loading ? (
          <div className="rounded-[22px] overflow-hidden shadow-2xl grid grid-cols-1 lg:grid-cols-12 bg-[#FAF6EC]">
            <div className="lg:col-span-5 p-6 sm:p-10 flex flex-col items-center justify-center space-y-5 border-b border-[#1B1F1C]/10 lg:border-b-0">
              <Skeleton className="w-40 sm:w-44 aspect-[2/3] rounded-xl" />
              <Skeleton className="h-7 w-48" />
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-2.5 w-56 rounded-full" />
            </div>
            <div className="lg:col-span-7 p-5 sm:p-8 lg:p-9 space-y-3">
              <Skeleton className="h-7 w-36 mb-4" />
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-16 w-full rounded-2xl" />
            </div>
          </div>
        ) : !bookData ? (
          <div className="rounded-[22px] overflow-hidden shadow-2xl bg-[#FAF6EC] p-8 sm:p-12 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-[#EEF7F2] text-[#0A5C46] flex items-center justify-center mx-auto">
              <BookOpen size={26} />
            </div>
            <h1 className="font-serif text-2xl font-bold text-[#1B1F1C]">
              বইটি খুঁজে পাওয়া যায়নি
            </h1>
            <p className="text-xs sm:text-sm text-[#5F695F] max-w-sm mx-auto leading-relaxed">
              হয়তো বইটি এখনও প্রকাশিত হয়নি অথবা লিঙ্কটি সঠিক নয়।
            </p>
            <Link
              to="/articles?category=story"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#0A5C46] text-white text-xs font-bold shadow-e1 press"
            >
              <ArrowLeft size={14} />
              <span>বইয়ের তাকে ফিরুন</span>
            </Link>
          </div>
        ) : (
          <div className="rounded-[22px] overflow-hidden shadow-2xl grid grid-cols-1 lg:grid-cols-12 bg-[#FAF6EC] animate-fade-in">
            {/* ── LEFT PAGE: Cover, Title, Author & Emerald Progress ─── */}
            <section
              aria-label="বইয়ের পরিচিতি"
              className="lg:col-span-5 p-6 sm:p-10 flex flex-col items-center justify-start lg:sticky lg:top-6 lg:self-start text-center border-b border-[#1B1F1C]/10 lg:border-b-0 bg-[#FAF6EC] lg:[background:linear-gradient(90deg,#FAF6EC_0%,#FBF7EF_86%,#EFE6D5_96%,#DFD3BC_100%)]"
            >
              {/* Book Cover with Left Spine Crease Highlight */}
              <div className="relative w-40 sm:w-44 aspect-[2/3] rounded-xl overflow-hidden shadow-[0_14px_30px_-8px_rgba(20,12,4,0.35)] border border-[#1B1F1C]/10 bg-[#F2E9D6]">
                {bookData.coverUrl && !coverBroken ? (
                  <img
                    src={bookData.coverUrl}
                    alt={bookData.title}
                    referrerPolicy="no-referrer"
                    onError={() => setCoverBroken(true)}
                    className="w-full h-full object-cover block"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#FBF8F1] via-[#F2E9D6] to-[#E6D9BE] p-4 flex flex-col justify-between text-center">
                    <span className="text-xs font-bold uppercase tracking-widest text-[#0A5C46]">
                      ENGLIPRO
                    </span>
                    <div className="my-auto space-y-2">
                      <p className="font-serif text-base font-bold leading-snug text-[#1B1F1C] line-clamp-4">
                        {bookData.title}
                      </p>
                      <div className="w-8 h-[2px] bg-[#0A5C46] mx-auto rounded-full" />
                    </div>
                    <p className="text-xs text-[#5F695F] truncate">
                      {bookData.author || 'EngliPro Edition'}
                    </p>
                  </div>
                )}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-3 bg-gradient-to-r from-black/20 via-white/15 to-transparent"
                />
              </div>

              <h1 className="font-serif font-bold text-2xl sm:text-3xl text-[#1B1F1C] leading-tight mt-6">
                {bookData.title}
              </h1>

              <p className="text-sm text-[#5F695F] mt-1.5">
                {bookData.author || bookData.categoryLabel}
              </p>

              {/* Emerald Reading Progress Bar */}
              <div className="w-full max-w-[240px] h-2.5 rounded-full bg-[#1B1F1C]/10 overflow-hidden mt-7">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#0A5C46] to-[#2BB673] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>

              <p className="text-xs sm:text-sm font-medium text-[#5F695F] mt-2.5 tabular-nums">
                {bookData.readCount > 0
                  ? `${toBnDigits(bookData.chapters.length)}টি অধ্যায়ের মধ্যে ${toBnDigits(bookData.readCount)}টি পড়া হয়েছে`
                  : `${toBnDigits(bookData.chapters.length)}টি অধ্যায় প্রস্তুত`}
              </p>
            </section>

            {/* ── RIGHT PAGE: সূচিপত্র (Ruled Book Paper + Spine Shadow) ─ */}
            <section
              aria-label="সূচিপত্র"
              className="lg:col-span-7 p-5 sm:p-8 lg:p-9 bg-[#FAF6EC]"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(180deg, transparent 0px, transparent 55px, rgba(27,31,28,0.045) 55px, rgba(27,31,28,0.045) 56px), linear-gradient(90deg, #DCD0B8 0%, #EFE6D5 4%, #FCF9F2 14%, #FAF6EC 100%)',
              }}
            >
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#1B1F1C]/10">
                <div className="flex items-center gap-2.5">
                  <BookOpen size={22} className="text-[#0A5C46] shrink-0" />
                  <h2 className="text-xl sm:text-2xl font-bold text-[#1B1F1C]">
                    সূচিপত্র
                  </h2>
                </div>
                <span className="text-xs font-semibold px-3 py-1 rounded-full bg-[#0A5C46]/10 text-[#0A5C46] tabular-nums">
                  {toBnDigits(bookData.chapters.length)}টি অধ্যায়
                </span>
              </div>

              {bookData.chapters.length === 0 ? (
                <div className="py-12 text-center space-y-2.5">
                  <BookOpen size={28} className="text-[#0A5C46]/70 mx-auto" />
                  <p className="text-sm font-semibold text-[#1B1F1C]">
                    এই বইয়ের অধ্যায়গুলো এখনো প্রস্তুত করা হচ্ছে
                  </p>
                  <p className="text-xs text-[#5F695F]">
                    শীঘ্রই নতুন অধ্যায় যুক্ত হবে।
                  </p>
                </div>
              ) : (
                <div className="space-y-3 mt-5">
                  {bookData.chapters.map((ch) => (
                    <Link
                      key={ch.id}
                      to={ch.href}
                      className="bg-white rounded-2xl px-4 py-3.5 sm:px-5 sm:py-4 border border-[#1B1F1C]/8 shadow-[0_2px_10px_-3px_rgba(27,31,28,0.08)] hover:border-[#0A5C46]/35 hover:shadow-md transition-all flex items-center gap-3.5 sm:gap-4 group press"
                    >
                      {/* Left Number / Completed Check Circle */}
                      <span
                        className={`w-9 h-9 rounded-full shrink-0 flex items-center justify-center font-bold text-sm tabular-nums ${
                          ch.isCompleted
                            ? 'bg-[#EEF7F2] text-[#0A5C46] border border-[#0A5C46]/30'
                            : 'bg-[#0A5C46] text-white'
                        }`}
                      >
                        {ch.isCompleted ? (
                          <Check size={16} strokeWidth={2.5} />
                        ) : (
                          toBnDigits(ch.order)
                        )}
                      </span>

                      {/* Center Title & Snippet/Duration */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-serif font-semibold text-base sm:text-[17px] text-[#1B1F1C] leading-snug group-hover:text-[#0A5C46] transition-colors">
                            {ch.title}
                          </h3>
                          {ch.isCompleted && (
                            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-[#EEF7F2] text-[#0A5C46]">
                              পড়া হয়েছে
                            </span>
                          )}
                        </div>

                        <p className="text-xs sm:text-[13px] text-[#5F695F] mt-1 line-clamp-2 flex items-center gap-1.5 flex-wrap">
                          {ch.subtitle &&
                          ch.subtitle.trim().toLowerCase() !== ch.title.trim().toLowerCase() ? (
                            <span>{ch.subtitle}</span>
                          ) : (
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Clock size={12} className="shrink-0" />
                              <span>
                                {ch.wordCount > 0
                                  ? `${toBnDigits(ch.wordCount)} শব্দ · `
                                  : ''}
                                ~{toBnDigits(ch.estMinutes)} মিনিট পাঠ
                              </span>
                            </span>
                          )}
                        </p>
                      </div>

                      {/* Right Emerald CTA Pill */}
                      <span className="shrink-0 px-3.5 py-1.5 rounded-full bg-[#0A5C46] group-hover:bg-[#084B3A] text-white text-xs font-bold inline-flex items-center gap-1 transition-colors">
                        <span>{ch.isCompleted ? 'আবার পড়ো' : 'পড়ো'}</span>
                        <ArrowRight size={13} />
                      </span>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  )
}
