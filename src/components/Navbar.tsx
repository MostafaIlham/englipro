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
  // Hide main bottom nav inside distraction-free Reader (/article/* and /book/*)
  if (pathname.startsWith('/article/') || pathname.startsWith('/book/')) return null

  return (
    <nav
      aria-label="প্রধান নেভিগেশন"
      className="fixed inset-x-4 mx-auto max-w-md h-16 rounded-full bg-nav/90 backdrop-blur-xl border border-white/10 shadow-e3 px-2 flex items-center justify-around z-40"
      style={{ bottom: 'max(12px, env(safe-area-inset-bottom))' }}
    >
      {tabs.map(({ to, icon: Icon, label }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          aria-label={label}
          title={label}
          className={({ isActive }) =>
            isActive
              ? 'bg-leaf text-brand-900 rounded-full px-3.5 py-2 font-semibold text-xs flex items-center gap-1.5 press shadow-e1 select-none'
              : 'w-11 h-11 rounded-full flex items-center justify-center text-white/60 hover:text-white press select-none transition-colors'
          }
        >
          {({ isActive }) => (
            <>
              <Icon size={20} strokeWidth={isActive ? 2.3 : 2} />
              {isActive && <span className="leading-none whitespace-nowrap">{label}</span>}
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
