import { NavLink, useLocation } from 'react-router-dom'
import { BookOpen, Bookmark, Trophy, BarChart2, MoreHorizontal } from 'lucide-react'

const tabs = [
  { to: '/',         icon: BookOpen,       label: 'পড়া'        },
  { to: '/words',    icon: Bookmark,       label: 'শব্দভাণ্ডার' },
  { to: '/quiz',     icon: Trophy,         label: 'কুইজ'       },
  { to: '/progress', icon: BarChart2,      label: 'অগ্রগতি'     },
  { to: '/more',     icon: MoreHorizontal, label: 'মেনু'       },
]

export default function Navbar() {
  const { pathname } = useLocation()
  // Hide main bottom nav inside distraction-free Reader (/article/*)
  if (pathname.startsWith('/article/')) return null

  return (
    <div
      className="fixed bottom-0 left-0 right-0 z-50 px-4 pb-3 pt-1 pointer-events-none"
      style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
    >
      <nav className="max-w-md mx-auto bg-[#11231D] rounded-full px-2 py-2 shadow-[0_12px_32px_rgba(17,35,29,0.28)] border border-white/10 pointer-events-auto">
        <div className="flex items-center justify-between gap-1">
          {tabs.map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex items-center justify-center gap-1.5 rounded-full transition-all duration-200 select-none ${
                  isActive
                    ? 'bg-[#C6F36B] text-[#11231D] font-bold px-4 py-2.5 shadow-sm'
                    : 'text-white/65 hover:text-white hover:bg-white/10 hover:scale-105 px-3.5 py-2.5'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon size={20} strokeWidth={isActive ? 2.4 : 2} />
                  {isActive && (
                    <span
                      className="text-xs font-extrabold leading-none whitespace-nowrap"
                      style={{ fontFamily: '"Noto Sans Bengali", "Plus Jakarta Sans", sans-serif' }}
                    >
                      {label}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}
