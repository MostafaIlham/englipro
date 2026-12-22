import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BookOpen,
  Bookmark,
  CheckCircle2,
  Eye,
  Flame,
  LogIn,
  LogOut,
  Search,
  User,
} from 'lucide-react'
import Navbar from './Navbar'
import { checkAndTriggerIeltsReminder } from '../lib/ieltsSettings'
import { useAuth } from '../context/AuthContext'
import { useDailySummary } from '../hooks/useDailySummary'

const WORDS_TAB_PREFIXES = ['/words', '/daily-words', '/ielts', '/barrons-800']
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯']

function toBnDigits(value: number | string): string {
  return String(value).replace(/\d/g, (d) => BN_DIGITS[Number(d)] ?? d)
}

export default function Layout() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const { user, profile, isAdmin, isRealAdmin, viewerMode, setViewerMode, signOut } = useAuth()
  const { streak, todaysPlanCount, loading: summaryLoading } = useDailySummary()
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')

  useEffect(() => {
    checkAndTriggerIeltsReminder()
    const id = setInterval(checkAndTriggerIeltsReminder, 60000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen(true)
      } else if (e.key === 'Escape') {
        setSearchOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const isDistractionFreeReader =
    pathname.startsWith('/article/') ||
    pathname.startsWith('/book/') ||
    pathname.startsWith('/revision')

  const isHomePage = pathname === '/'
  const searchCategory = new URLSearchParams(search).get('category')
  const showDueBadge = !summaryLoading && todaysPlanCount > 0
  const dueBadgeText = toBnDigits(todaysPlanCount)

  const navItems = [
    {
      id: 'home',
      label: 'হোম',
      to: '/',
      active: pathname === '/',
      isWords: false,
    },
    {
      id: 'books',
      label: 'আমার তাক',
      to: '/articles?category=story',
      active: pathname === '/articles' && searchCategory === 'story',
      isWords: false,
    },
    {
      id: 'newspaper',
      label: 'পত্রিকা',
      to: '/articles?category=newspaper',
      active: pathname === '/articles' && searchCategory === 'newspaper',
      isWords: false,
    },
    {
      id: 'quiz',
      label: 'কুইজ',
      to: '/quiz',
      active: pathname.startsWith('/quiz'),
      isWords: false,
    },
    {
      id: 'words',
      label: 'শব্দ ভল্ট',
      to: '/words',
      active: WORDS_TAB_PREFIXES.some((prefix) => pathname.startsWith(prefix)),
      isWords: true,
    },
  ]

  return (
    <div className="min-h-screen bg-[#FAF6F0] flex flex-col">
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

      {/* Unified Sticky Top Navigation Bar (hidden on reader pages) */}
      {!isDistractionFreeReader && (
        <header className="hidden md:block sticky top-0 z-40 bg-[#FAF6F0]/90 backdrop-blur-md border-b border-[#3B2416]/10">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-[72px] flex items-center justify-between gap-4">
            {/* Left: Brand */}
            <Link to="/" className="flex items-center gap-3 shrink-0 group press">
              <div className="w-10 h-10 rounded-xl bg-[#1B6B5A] text-white flex items-center justify-center shadow-md shadow-[#1B6B5A]/20 group-hover:scale-105 transition-transform">
                <BookOpen size={20} />
              </div>
              <div className="leading-tight">
                <span className="font-sans font-extrabold text-xl tracking-tight text-[#1F1A17] block leading-none">
                  EngliPro
                </span>
                <span className="text-[11px] text-[#6E6259] font-medium block mt-1">
                  ইংরেজি শেখার আধুনিক সঙ্গী
                </span>
              </div>
            </Link>

            {/* Center: Clean Airy Nav Links */}
            <nav aria-label="ডেস্কটপ নেভিগেশন" className="flex items-center gap-1 lg:gap-2 text-[15px] font-semibold text-[#4A403A]">
              {navItems.map((item) => (
                <Link
                  key={item.id}
                  to={item.to}
                  className={`px-3.5 py-2 rounded-full transition-colors inline-flex items-center gap-1.5 ${
                    item.active
                      ? 'text-[#1B6B5A] bg-[#1B6B5A]/10 font-bold'
                      : 'hover:text-[#1B6B5A] hover:bg-[#3B2416]/5'
                  }`}
                >
                  <span>{item.label}</span>
                  {item.isWords && showDueBadge && (
                    <span className="bg-[#E8A317] text-[#1F1A17] text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-full leading-none">
                      {dueBadgeText}
                    </span>
                  )}
                </Link>
              ))}
            </nav>

            {/* Right: Search Pill + Streak + Admin|Viewer + Account/Login */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-[#3B2416]/12 text-xs font-medium text-[#6E6259] hover:border-[#1B6B5A]/40 shadow-sm transition-all press"
              >
                <Search size={13} className="text-[#1B6B5A]" />
                <span>খুঁজুন</span>
                <kbd className="px-1.5 py-0.5 rounded bg-[#F2EAE0] text-[10px] font-bold text-[#4A403A]">
                  Ctrl+K
                </kbd>
              </button>

              <Link
                to="/progress"
                title="দৈনিক ধারাবাহিকতা"
                className="flex items-center gap-1 px-3 py-1.5 rounded-full bg-amber-100 border border-amber-300/60 text-amber-800 text-xs font-bold"
              >
                <Flame size={13} className="text-amber-600" />
                <span className="tabular-nums">{toBnDigits(streak)} দিন</span>
              </Link>

              {isAdmin && (
                <div className="inline-flex items-center rounded-full bg-gold-soft border border-gold/30 p-0.5 text-xs font-bold">
                  <Link
                    to="/admin"
                    className="press px-2.5 py-1 rounded-full bg-[#1B6B5A] text-white transition-colors"
                  >
                    Admin
                  </Link>
                  <button
                    type="button"
                    onClick={() => setViewerMode(true)}
                    title="সাধারণ ইউজার ভিউ দেখুন"
                    className="press inline-flex items-center gap-1 px-2 py-1 rounded-full text-gold-ink hover:bg-gold/15 transition-colors"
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
                    className="press px-3.5 py-1.5 rounded-full bg-[#181817] hover:bg-black text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm"
                  >
                    <User size={13} />
                    <span className="max-w-[92px] truncate">
                      {profile?.display_name || user.email?.split('@')[0]}
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => void signOut()}
                    title="লগআউট করুন"
                    aria-label="লগআউট করুন"
                    className="p-2 rounded-full border border-[#3B2416]/15 hover:border-terra/40 text-ink-3 hover:text-terra bg-white shadow-sm press transition-colors"
                  >
                    <LogOut size={14} />
                  </button>
                </div>
              ) : (
                <Link
                  to="/login"
                  className="press px-4 py-1.5 rounded-full bg-[#181817] hover:bg-black text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-sm"
                >
                  <LogIn size={13} />
                  <span>অ্যাকাউন্ট</span>
                </Link>
              )}
            </div>
          </div>
        </header>
      )}

      {/* Global Ctrl+K Quick Search Modal */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center pt-20 p-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-lg bg-white rounded-2xl shadow-2xl overflow-hidden border border-[#3B2416]/10"
            onClick={(e) => e.stopPropagation()}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault()
                const q = searchQuery.trim()
                setSearchOpen(false)
                navigate(q ? `/articles?q=${encodeURIComponent(q)}` : '/articles')
              }}
              className="flex items-center gap-3 px-4 py-3.5 border-b border-[#3B2416]/10"
            >
              <Search size={18} className="text-[#1B6B5A] shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="বই, পত্রিকা বা শব্দ খুঁজুন..."
                className="w-full outline-none text-sm text-[#1F1A17] bg-transparent"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="text-xs font-bold text-[#6E6259] hover:text-[#E14B4B]"
              >
                ESC
              </button>
            </form>
            <div className="p-4 space-y-1.5 text-sm">
              <div className="text-xs font-bold text-[#6E6259] mb-2">দ্রুত অ্যাক্সেস</div>
              <Link
                to="/articles?category=story"
                onClick={() => setSearchOpen(false)}
                className="w-full px-3 py-2 rounded-xl hover:bg-[#FAF6F0] flex items-center justify-between text-[#1F1A17]"
              >
                <span className="inline-flex items-center gap-2">
                  <BookOpen size={15} className="text-[#1B6B5A]" />
                  <span>আমার বইয়ের তাক</span>
                </span>
                <span className="text-xs text-[#1B6B5A] font-bold">বই</span>
              </Link>
              <Link
                to="/articles?category=newspaper"
                onClick={() => setSearchOpen(false)}
                className="w-full px-3 py-2 rounded-xl hover:bg-[#FAF6F0] flex items-center justify-between text-[#1F1A17]"
              >
                <span className="inline-flex items-center gap-2">
                  <Bookmark size={15} className="text-[#E8A317]" />
                  <span>দৈনিক ইংরেজি পত্রিকা</span>
                </span>
                <span className="text-xs text-[#1B6B5A] font-bold">পত্রিকা</span>
              </Link>
              <Link
                to="/quiz"
                onClick={() => setSearchOpen(false)}
                className="w-full px-3 py-2 rounded-xl hover:bg-[#FAF6F0] flex items-center justify-between text-[#1F1A17]"
              >
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 size={15} className="text-[#E14B4B]" />
                  <span>দ্রুত শব্দ যাচাই (Daily Quiz)</span>
                </span>
                <span className="text-xs text-[#E14B4B] font-bold">কুইজ</span>
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Page content */}
      <main className={`flex-1 bg-[#FAF6F0] ${isHomePage ? 'pb-20 md:pb-0' : 'pb-24 md:pb-12'}`}>
        <Outlet />
      </main>

      {/* Fixed bottom navigation (Mobile only) */}
      <Navbar />
    </div>
  )
}
