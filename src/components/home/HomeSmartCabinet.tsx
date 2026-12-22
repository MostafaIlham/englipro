import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BookOpen, Bookmark, Newspaper, Zap } from 'lucide-react'
import type { Article } from '../../types'
import type { VocabTrackConfig } from '../../lib/vocabTracks'
import { Skeleton } from '../ui/Skeleton'

export interface CabinetBookItem {
  id: string
  title: string
  author: string | null
  cover_url: string | null
  chapterCount: number
  readChaptersCount: number
  href: string
}

export interface HomeSmartCabinetProps {
  books: CabinetBookItem[]
  articles: Article[]
  vocabTracks: readonly VocabTrackConfig[]
  savedWordsCount: number
  loading?: boolean
}

type CabinetTab = 'books' | 'newspaper' | 'vault'

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d)
}

function upgradeCoverUrl(url?: string | null): string | undefined {
  if (!url) return undefined
  if (url.includes('ichef.bbci.co.uk')) {
    return url.replace(/\/(240|320|400|480)\//, '/976/')
  }
  return url
}

function extractArticleExcerpt(art: Article): string {
  if (art.subtitle && art.subtitle.trim()) return art.subtitle.trim()
  const cleaned = (art.body_md || '')
    .replace(/[#*_`>[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return cleaned || 'ট্যাপ-টু-ট্রান্সলেট সহ মূল সম্পাদকীয় পাঠ।'
}

function BookCoverShell({ book }: { book: CabinetBookItem }) {
  const [imgBroken, setImgBroken] = useState(false)
  const resolved = upgradeCoverUrl(book.cover_url)

  if (resolved && !imgBroken) {
    return (
      <img
        src={resolved}
        alt={book.title}
        onError={() => setImgBroken(true)}
        className="w-full h-full object-cover block"
        loading="lazy"
      />
    )
  }

  return (
    <div className="w-full h-full bg-gradient-to-br from-[#FBF8F1] via-[#F2E9D6] to-[#E6D9BE] p-2.5 sm:p-3 flex flex-col justify-between text-center border border-ink/10">
      <span className="text-xs font-semibold uppercase tracking-widest text-brand line-clamp-1">
        EngliPro
      </span>
      <div className="my-auto space-y-1">
        <p className="font-serif font-bold text-xs sm:text-sm text-ink leading-snug line-clamp-3">
          {book.title}
        </p>
        <div className="w-8 h-[2px] bg-terra mx-auto rounded-full" />
      </div>
      <span className="text-xs font-medium text-ink-3 line-clamp-1">
        {book.author || 'Reader Edition'}
      </span>
    </div>
  )
}

function BroadsheetCoverMedia({ art }: { art: Article }) {
  const [imgBroken, setImgBroken] = useState(false)
  const resolved = upgradeCoverUrl(art.cover_image)

  if (resolved && !imgBroken) {
    return (
      <img
        src={resolved}
        alt={art.title}
        referrerPolicy="no-referrer"
        onError={() => setImgBroken(true)}
        className="img-zoom w-full h-full object-cover block"
        loading="lazy"
      />
    )
  }

  return (
    <div className="img-zoom w-full h-full bg-gradient-to-br from-[#145341] via-[#0A5C46] to-[#052920] flex items-end p-2.5">
      <span className="font-serif text-xs font-semibold text-leaf/90 line-clamp-1">
        {art.source || 'EngliPro Editorial'}
      </span>
    </div>
  )
}

const TRACK_SHELL_PALETTES = [
  'from-[#0B4F6C] to-[#073347] border-sky-200/70 text-white',
  'from-[#3B1D60] to-[#24103D] border-amber-300/80 text-white',
  'from-[#0A5C46] to-[#063D2F] border-leaf/70 text-white',
  'from-[#8C3B19] to-[#59230D] border-gold/80 text-white',
]

export default function HomeSmartCabinet({
  books,
  articles,
  vocabTracks,
  savedWordsCount,
  loading = false,
}: HomeSmartCabinetProps) {
  const [activeTab, setActiveTab] = useState<CabinetTab>('books')
  const isNewspaper = activeTab === 'newspaper'

  const prioritizedBooks = [...books]
    .sort((a, b) => {
      const aInProg =
        a.readChaptersCount > 0 && a.readChaptersCount < a.chapterCount ? 2 : a.readChaptersCount > 0 ? 1 : 0
      const bInProg =
        b.readChaptersCount > 0 && b.readChaptersCount < b.chapterCount ? 2 : b.readChaptersCount > 0 ? 1 : 0
      return bInProg - aInProg
    })
    .slice(0, 3)

  const latestArticles = articles.slice(0, 3)

  const headerMeta: Record<
    CabinetTab,
    { kicker: string; title: string; ctaLabel: string; ctaTo: string }
  > = {
    books: {
      kicker: 'চলমান পড়া ও সংগ্রহ',
      title: 'আমার বইয়ের তাক',
      ctaLabel: 'সব বই',
      ctaTo: '/articles?category=story',
    },
    newspaper: {
      kicker: 'এডিটোরিয়াল নিউজস্ট্যান্ড',
      title: 'আজকের পত্রিকা ও সম্পাদকীয়',
      ctaLabel: 'সব পত্রিকা',
      ctaTo: '/articles?category=newspaper',
    },
    vault: {
      kicker: 'A–Z শব্দ ব্যাংক ও সংরক্ষিত ভল্ট',
      title: 'আমার শব্দ ভল্ট',
      ctaLabel: 'দৈনিক শব্দ',
      ctaTo: '/daily-words',
    },
  }

  const meta = headerMeta[activeTab]

  return (
    <section
      id="bookshelf"
      className={`${
        isNewspaper ? 'newsstand-rack' : 'walnut-cabinet'
      } scroll-mt-16 w-full py-16 sm:py-20 text-paper transition-colors duration-300`}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top Header Row inside Cabinet */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
          <div>
            <span className="text-xs sm:text-sm font-bold text-[#F4B41A] tracking-wider uppercase block mb-1">
              {meta.kicker}
            </span>
            <h2 className="text-3xl sm:text-4xl font-bold text-white tracking-tight">
              {meta.title}
            </h2>
          </div>

          <Link
            to={meta.ctaTo}
            className="self-start sm:self-auto group press px-5 py-2.5 rounded-full bg-[#F4B41A] hover:bg-amber-400 text-[#1F1A17] text-sm font-bold shadow-lg inline-flex items-center gap-1.5 transition-all"
          >
            <span>{meta.ctaLabel}</span>
            <ArrowRight size={15} className="arrow-slide" />
          </Link>
        </div>

        {/* Filter Tabs Directly Below Title */}
        <div
          role="tablist"
          aria-label="স্মার্ট ক্যাবিনেট"
          className="flex flex-wrap items-center gap-2.5 mb-12"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'books'}
            onClick={() => setActiveTab('books')}
            className={`press px-5 py-2 rounded-full text-sm font-bold inline-flex items-center gap-2 transition-all ${
              activeTab === 'books'
                ? 'bg-[#F4B41A] text-[#1F1A17] shadow-md'
                : 'bg-black/30 text-amber-100/85 hover:bg-black/45 border border-white/10'
            }`}
          >
            <BookOpen size={15} />
            <span>বই</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'newspaper'}
            onClick={() => setActiveTab('newspaper')}
            className={`press px-5 py-2 rounded-full text-sm font-bold inline-flex items-center gap-2 transition-all ${
              activeTab === 'newspaper'
                ? 'bg-[#F4B41A] text-[#1F1A17] shadow-md'
                : 'bg-black/30 text-amber-100/85 hover:bg-black/45 border border-white/10'
            }`}
          >
            <Newspaper size={15} />
            <span>পত্রিকা</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'vault'}
            onClick={() => setActiveTab('vault')}
            className={`press px-5 py-2 rounded-full text-sm font-bold inline-flex items-center gap-2 transition-all ${
              activeTab === 'vault'
                ? 'bg-[#F4B41A] text-[#1F1A17] shadow-md'
                : 'bg-black/30 text-amber-100/85 hover:bg-black/45 border border-white/10'
            }`}
          >
            <Bookmark size={15} />
            <span>শব্দ ভল্ট</span>
          </button>
        </div>

      {/* Tab 1: Books Shelf */}
      {activeTab === 'books' && (
        <>
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-8 sm:gap-12 px-2 sm:px-8 pb-5">
              {[0, 1, 2].map((idx) => (
                <div key={idx} className="flex flex-col items-center gap-3">
                  <Skeleton className="w-36 sm:w-44 aspect-[2/3] bg-white/15 rounded-xl" />
                  <Skeleton className="h-[56px] w-48 sm:w-52 bg-white/15 rounded-2xl" />
                </div>
              ))}
            </div>
          ) : prioritizedBooks.length === 0 ? (
            <div className="rounded-2xl bg-black/20 border border-white/10 p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-paper">
                এখনো কোনো প্রকাশিত বই নেই
              </p>
              <p className="text-xs text-paper/75">
                সব পড়া লেখা ও বই দেখতে লাইব্রেরি ঘুরে আসুন।
              </p>
              <Link
                to="/articles?category=story"
                className="inline-flex items-center gap-1.5 mt-2 px-4 py-2 rounded-full bg-leaf text-ink text-xs font-bold press"
              >
                <span>লাইব্রেরি দেখুন</span>
                <ArrowRight size={13} />
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-10 sm:gap-12 items-end px-2 sm:px-8 pb-5">
              {prioritizedBooks.map((book) => {
                const isCompleted =
                  book.chapterCount > 0 &&
                  book.readChaptersCount >= book.chapterCount
                const isInProgress =
                  book.readChaptersCount > 0 &&
                  book.readChaptersCount < book.chapterCount

                const statusLabel = isCompleted
                  ? 'সম্পন্ন ✓'
                  : isInProgress
                    ? 'চলমান'
                    : `${toBnDigits(book.chapterCount || 1)} অধ্যায়`

                return (
                  <div key={book.id} className="group flex flex-col items-center">
                    <span
                      className={`mb-3 px-4 py-1 rounded-full text-xs font-bold shadow-md ${
                        isCompleted ? 'bg-[#C6F68D] text-[#1F1A17]' : 'bg-[#F4B41A] text-[#1F1A17]'
                      }`}
                    >
                      {statusLabel}
                    </span>
                    <Link
                      to={book.href}
                      className="press book-shell book-hover-tilt w-36 sm:w-44 aspect-[2/3] rounded-r-xl rounded-l-[3px] block overflow-hidden shadow-2xl"
                    >
                      <BookCoverShell book={book} />
                    </Link>
                    <Link
                      to={book.href}
                      className="press mt-4 px-4 py-2.5 rounded-2xl bg-white text-[#1F1A17] text-center shadow-lg w-52 flex flex-col justify-center"
                    >
                      <span className="font-serif font-bold text-xs sm:text-sm text-[#1F1A17] group-hover:text-[#1B6B5A] transition-colors truncate block">
                        {book.title}
                      </span>
                      <span className="text-xs font-semibold text-[#6E6259] block truncate mt-0.5">
                        {book.readChaptersCount > 0
                          ? `${toBnDigits(book.readChaptersCount)}/${toBnDigits(book.chapterCount)} পড়া`
                          : book.author || 'ইংরেজি বই'}
                      </span>
                    </Link>
                  </div>
                )
              })}
            </div>
          )}
          <div className="wood-ledge w-full h-5 sm:h-6 rounded-full mt-2" />
          <p className="text-center text-xs text-amber-200/75 mt-4">
            যেকোনো বইয়ে ক্লিক করে অধ্যায় ও Tap-to-Translate রিডার দেখে নাও
          </p>
        </>
      )}

      {/* Tab 2: Editorial Newsstand */}
      {activeTab === 'newspaper' && (
        <>
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {[0, 1, 2].map((idx) => (
                <Skeleton key={idx} className="h-48 w-full bg-white/15 rounded-lg" />
              ))}
            </div>
          ) : latestArticles.length === 0 ? (
            <div className="rounded-2xl bg-black/20 border border-white/10 p-6 text-center">
              <p className="text-sm font-semibold text-paper">
                এখনো কোনো প্রকাশিত সম্পাদকীয় নেই
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 items-end px-0.5">
              {latestArticles.map((art) => (
                <Link
                  key={art.id}
                  to={`/article/${art.id}`}
                  className="group press text-left flex flex-col w-full"
                >
                  <div className="broadsheet-card p-3.5 text-ink w-full border border-ink/15">
                    <div className="border-b-2 border-double border-ink/35 pb-1.5 mb-2 flex items-baseline justify-between gap-1">
                      <span className="font-serif font-bold text-xs text-brand truncate">
                        {art.source || art.author || 'EngliPro Desk'}
                      </span>
                      <span className="text-xs font-semibold text-ink-3 shrink-0">
                        {toBnDigits(art.read_minutes || 4)} মিনিট
                      </span>
                    </div>
                    <div className="rounded overflow-hidden aspect-[16/9] mb-2 border border-ink/10 relative">
                      <BroadsheetCoverMedia art={art} />
                      {art.level && (
                        <span className="absolute top-1.5 left-1.5 px-2 py-0.5 rounded text-xs font-bold bg-nav/85 text-leaf uppercase">
                          {art.level}
                        </span>
                      )}
                    </div>
                    <h3 className="font-serif font-bold text-sm leading-snug text-ink group-hover:text-brand transition-colors line-clamp-2">
                      {art.title}
                    </h3>
                    <p className="text-xs text-ink-3 mt-1 line-clamp-2 leading-relaxed">
                      {extractArticleExcerpt(art)}
                    </p>
                  </div>
                </Link>
              ))}
            </div>
          )}
          <div className="brass-rail w-full mt-4" />
        </>
      )}

      {/* Tab 3: A–Z Word Banks + Saved Words Shelf + Dedicated Daily Words Card */}
      {activeTab === 'vault' && (() => {
        const azBankTracks = vocabTracks.filter((t) => Boolean(t.bankHref))
        const shelfColsClass =
          azBankTracks.length + 1 <= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-4'

        return (
          <>
            <div
              className={`grid grid-cols-2 ${shelfColsClass} gap-3 sm:gap-5 items-end px-1`}
            >
              {azBankTracks.map((track, idx) => {
                const palette =
                  TRACK_SHELL_PALETTES[idx % TRACK_SHELL_PALETTES.length]
                const bankHref = track.bankHref ?? '/daily-words'
                return (
                  <div key={track.id} className="group flex flex-col items-center">
                    <span className="mb-1.5 px-2.5 py-0.5 rounded-full bg-leaf text-ink text-xs font-bold shadow-e1">
                      A–Z শব্দ
                    </span>
                    <Link
                      to={bankHref}
                      className={`press book-shell book-hover-tilt w-20 sm:w-28 aspect-[2/3] bg-gradient-to-br ${palette} border-t-4 p-2.5 flex flex-col justify-between text-center`}
                    >
                      <span className="text-xs font-semibold text-white/80 tracking-wider uppercase">
                        Word Bank
                      </span>
                      <span className="font-serif font-bold text-sm sm:text-base leading-snug text-white">
                        {track.labelBn}
                      </span>
                      <span className="text-xs text-leaf font-semibold">
                        A–Z তালিকা →
                      </span>
                    </Link>
                    <Link
                      to={bankHref}
                      className="press mt-2.5 px-2 py-1.5 rounded-xl bg-surface text-ink text-center shadow-e1 w-full max-w-[144px] h-[52px] flex flex-col justify-center"
                    >
                      <span className="font-serif font-bold text-xs text-ink group-hover:text-brand transition-colors truncate block">
                        {track.labelBn}
                      </span>
                      <span className="text-xs text-ink-3 block truncate">
                        {track.bankSubtitleBn || 'A–Z শব্দ ব্যাংক'}
                      </span>
                    </Link>
                  </div>
                )
              })}

              {/* Saved Words Shell */}
              <div className="group flex flex-col items-center">
                <span className="mb-1.5 px-2.5 py-0.5 rounded-full bg-gold text-ink text-xs font-bold shadow-e1 tabular-nums">
                  {toBnDigits(savedWordsCount)} সেভড
                </span>
                <Link
                  to="/words"
                  className="press book-shell book-hover-tilt w-20 sm:w-28 aspect-[2/3] bg-gradient-to-br from-[#1B365D] to-[#10213A] border-t-4 border-gold/80 text-white p-2.5 flex flex-col justify-between text-center"
                >
                  <span className="text-xs font-semibold text-amber-200 tracking-wider uppercase">
                    Vault
                  </span>
                  <span className="font-serif font-bold text-sm sm:text-base leading-snug text-white">
                    সেভড শব্দ
                  </span>
                  <span className="text-xs text-amber-200 font-semibold">
                    দেখুন →
                  </span>
                </Link>
                <Link
                  to="/words"
                  className="press mt-2.5 px-2 py-1.5 rounded-xl bg-surface text-ink text-center shadow-e1 w-full max-w-[144px] h-[52px] flex flex-col justify-center"
                >
                  <span className="font-serif font-bold text-xs text-ink group-hover:text-brand transition-colors truncate block">
                    আমার সেভড শব্দ
                  </span>
                  <span className="text-xs text-ink-3 block truncate">
                    সংরক্ষিত শব্দ তালিকা
                  </span>
                </Link>
              </div>
            </div>

            <div className="wood-ledge w-full h-5 sm:h-6 rounded-full mt-4" />

            {/* Dedicated Daily Words Section (clearly separated from A–Z Word Banks) */}
            <div className="mt-5 rounded-2xl bg-black/25 border border-white/15 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <span className="w-10 h-10 rounded-xl bg-brand text-leaf flex items-center justify-center shrink-0 border border-leaf/30">
                  <Zap size={18} />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-paper">
                    দৈনিক শব্দ চর্চা (Daily Words)
                  </h3>
                  <p className="text-xs text-paper/80 mt-0.5 leading-relaxed">
                    প্রতিদিনের লক্ষ্য অনুযায়ী নতুন সেট ও Leitner ৫-বক্স রিভিশন — General, IELTS, Barron&apos;s ও Mixed ট্র্যাক একসাথে।
                  </p>
                </div>
              </div>
              <Link
                to="/daily-words"
                className="press shrink-0 px-4 py-2.5 rounded-full bg-leaf hover:brightness-95 text-ink text-xs font-bold shadow-e1 inline-flex items-center justify-center gap-1.5 transition"
              >
                <span>দৈনিক শব্দ খুলুন</span>
                <ArrowRight size={14} />
              </Link>
            </div>
          </>
        )
      })()}
      </div>
    </section>
  )
}
