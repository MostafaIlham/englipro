import { Link, useLocation } from 'react-router-dom'
import { BookOpen, Bookmark, Trophy, BarChart2, MoreHorizontal } from 'lucide-react'
import { useDailySummary } from '../hooks/useDailySummary'

const tabs = [
  { to: '/',         icon: BookOpen,       label: 'পড়া'    },
  { to: '/words',    icon: Bookmark,       label: 'শব্দ'    },
  { to: '/quiz',     icon: Trophy,         label: 'কুইজ'   },
  { to: '/progress', icon: BarChart2,      label: 'অগ্রগতি' },
  { to: '/more',     icon: MoreHorizontal, label: 'মেনু'   },
]

const WORDS_TAB_PREFIXES = ['/words', '/daily-words', '/ielts', '/barrons-800']

export default function Navbar() {
  const { pathname } = useLocation()
  const { todaysPlanCount, loading: summaryLoading } = useDailySummary()

  // Hide main bottom nav inside distraction-free Reader & Revision (/article/*, /book/*, /revision)
  if (
    pathname.startsWith('/article/') ||
    pathname.startsWith('/book/') ||
    pathname.startsWith('/revision')
  ) {
    return null
  }

  const showDueBadge = !summaryLoading && todaysPlanCount > 0
  const dueBadgeText = String(todaysPlanCount)

  return (
    <nav
      aria-label="প্রধান নেভিগেশন"
      className="md:hidden fixed inset-x-4 mx-auto max-w-md h-16 rounded-full bg-nav/90 backdrop-blur-xl border border-white/10 shadow-e3 px-2 flex items-center justify-around z-40"
      style={{ bottom: 'max(12px, env(safe-area-inset-bottom))' }}
    >
      {tabs.map(({ to, icon: Icon, label }) => {
        const isWordsTab = to === '/words'
        const isActive = isWordsTab
          ? WORDS_TAB_PREFIXES.some((prefix) => pathname.startsWith(prefix))
          : to === '/'
            ? pathname === '/'
            : pathname.startsWith(to)

        return (
          <Link
            key={to}
            to={to}
            aria-label={label}
            title={label}
            className={
              isActive
                ? 'bg-leaf text-brand-900 rounded-full px-3.5 py-2 font-semibold text-xs flex items-center gap-1.5 press shadow-e1 select-none'
                : 'relative w-11 h-11 rounded-full flex items-center justify-center text-white/60 hover:text-white press select-none transition-colors'
            }
          >
            <Icon size={20} strokeWidth={isActive ? 2.3 : 2} />
            {isActive && <span className="leading-none whitespace-nowrap">{label}</span>}
            {isWordsTab && showDueBadge && (
              <span
                className={
                  isActive
                    ? 'bg-gold text-ink text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-full leading-none'
                    : 'absolute -top-0.5 -right-0.5 bg-gold text-ink text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-full leading-none'
                }
              >
                {dueBadgeText}
              </span>
            )}
          </Link>
        )
      })}
    </nav>
  )
}
