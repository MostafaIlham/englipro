import { useEffect } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import {
  BookOpen,
  Bookmark,
  CheckCircle2,
  Eye,
  Home as HomeIcon,
  LogIn,
  LogOut,
  Newspaper,
  User,
} from 'lucide-react'
import Navbar from './Navbar'
import { checkAndTriggerIeltsReminder } from '../lib/ieltsSettings'
import { useAuth } from '../context/AuthContext'
import { useDailySummary } from '../hooks/useDailySummary'

const WORDS_TAB_PREFIXES = ['/words', '/daily-words', '/ielts', '/barrons-800']

export default function Layout() {
  const { pathname, search } = useLocation()
  const { user, profile, isAdmin, isRealAdmin, viewerMode, setViewerMode, signOut } = useAuth()
  const { todaysPlanCount, loading: summaryLoading } = useDailySummary()

  useEffect(() => {
    checkAndTriggerIeltsReminder()
    const id = setInterval(checkAndTriggerIeltsReminder, 60000)
    return () => clearInterval(id)
  }, [])

  const isDistractionFreeReader =
    pathname.startsWith('/article/') ||
    pathname.startsWith('/book/') ||
    pathname.startsWith('/revision')

  const searchCategory = new URLSearchParams(search).get('category')
  const showDueBadge = !summaryLoading && todaysPlanCount > 0
  const dueBadgeText = String(todaysPlanCount)

  const navItems = [
    {
      id: 'home',
      label: 'হোম',
      to: '/',
      icon: HomeIcon,
      active: pathname === '/',
      isWords: false,
    },
    {
      id: 'newspaper',
      label: 'পত্রিকা',
      to: '/articles?category=newspaper',
      icon: Newspaper,
      active: pathname === '/articles' && searchCategory === 'newspaper',
      isWords: false,
    },
    {
      id: 'books',
      label: 'বই',
      to: '/articles?category=story',
      icon: BookOpen,
      active: pathname === '/articles' && searchCategory === 'story',
      isWords: false,
    },
    {
      id: 'words',
      label: 'শব্দভাণ্ডার',
      to: '/words',
      icon: Bookmark,
      active: WORDS_TAB_PREFIXES.some((prefix) => pathname.startsWith(prefix)),
      isWords: true,
    },
    {
      id: 'quiz',
      label: 'কুইজ',
      to: '/quiz',
      icon: CheckCircle2,
      active: pathname.startsWith('/quiz'),
      isWords: false,
    },
  ]

  return (
    <div className="min-h-screen bg-paper flex flex-col">
      {/* Slim non-overlapping sticky bar while previewing as normal user */}
      {isRealAdmin && viewerMode && (
        <div className="sticky top-0 z-50 w-full bg-nav text-white border-b border-leaf/30 px-4 py-2 flex items-center justify-between text-xs font-semibold">
          <div className="flex items-center gap-2">
            <Eye size={14} className="text-leaf shrink-0" />
            <span>Viewer Mode (সাধারণ ইউজার ভিউ)</span>
          </div>
          <button
            type="button"
            onClick={() => setViewerMode(false)}
            className="px-3 py-1 rounded-full bg-leaf text-ink font-bold hover:brightness-95 transition press"
          >
            Admin-এ ফিরুন
          </button>
        </div>
      )}

      {/* Unified Desktop Top Navigation Bar (hidden on mobile & reader pages) */}
      {!isDistractionFreeReader && (
        <header className="hidden md:block sticky top-0 z-30 bg-paper/95 backdrop-blur-md border-b border-ink/10">
          <div className="max-w-5xl mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
            {/* Left: Brand */}
            <Link to="/" className="flex items-center gap-2.5 shrink-0 press">
              <div className="w-9 h-9 rounded-xl bg-brand text-leaf flex items-center justify-center font-serif font-bold text-lg shadow-e1">
                E
              </div>
              <div>
                <span className="font-serif font-bold text-xl tracking-tight text-ink leading-none block">
                  EngliPro
                </span>
                <span className="text-xs text-ink-3 font-medium block leading-tight">
                  BCS · IELTS · Reading
                </span>
              </div>
            </Link>

            {/* Center: Navigation Pill Panel */}
            <nav
              aria-label="ডেস্কটপ নেভিগেশন"
              className="bg-surface border border-ink/10 rounded-full p-1 shadow-e1 flex items-center gap-1"
            >
              {navItems.map((item) => {
                const Icon = item.icon
                return (
                  <Link
                    key={item.id}
                    to={item.to}
                    className={`press px-3 py-1.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                      item.active
                        ? 'bg-brand text-white shadow-e1'
                        : 'text-ink-3 hover:text-ink'
                    }`}
                  >
                    <Icon size={14} />
                    <span>{item.label}</span>
                    {item.isWords && showDueBadge && (
                      <span className="bg-gold text-ink text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-full leading-none">
                        {dueBadgeText}
                      </span>
                    )}
                  </Link>
                )
              })}
            </nav>

            {/* Right: Admin|Viewer + Profile / Login */}
            <div className="flex items-center gap-2 shrink-0">
              {isAdmin && (
                <div className="inline-flex items-center rounded-full bg-gold-soft border border-gold/30 p-0.5 text-xs font-bold">
                  <Link
                    to="/admin"
                    className="press px-3 py-1 rounded-full bg-brand text-white transition-colors"
                  >
                    Admin
                  </Link>
                  <button
                    type="button"
                    onClick={() => setViewerMode(true)}
                    title="সাধারণ ইউজার ভিউ দেখুন"
                    className="press inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-gold-ink hover:bg-gold/15 transition-colors"
                  >
                    <Eye size={13} />
                    <span>Viewer</span>
                  </button>
                </div>
              )}

              {user ? (
                <div className="flex items-center gap-1.5">
                  <Link
                    to="/more"
                    className="press text-xs font-semibold px-3 py-1.5 rounded-full bg-surface text-brand border border-ink/10 flex items-center gap-1.5 shadow-e1"
                  >
                    <User size={13} className="text-brand" />
                    <span className="max-w-[96px] truncate">
                      {profile?.display_name || user.email?.split('@')[0]}
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    title="লগআউট করুন"
                    aria-label="লগআউট করুন"
                    className="p-2 rounded-full border border-ink/10 hover:border-terra/40 text-ink-3 hover:text-terra bg-surface shadow-e1 press transition-colors"
                  >
                    <LogOut size={14} />
                  </button>
                </div>
              ) : (
                <Link
                  to="/login"
                  className="press text-xs font-semibold px-4 py-1.5 rounded-full bg-surface text-ink border border-ink/10 hover:border-brand/40 inline-flex items-center gap-1.5 shadow-e1"
                >
                  <LogIn size={13} />
                  <span>লগইন</span>
                </Link>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Page content */}
      <main className="flex-1 pb-24 md:pb-12 bg-paper">
        <Outlet />
      </main>

      {/* Fixed bottom navigation (Mobile only) */}
      <Navbar />
    </div>
  )
}
