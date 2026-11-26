import { NavLink } from 'react-router-dom'
import { BookOpen, BookMarked, Trophy, BarChart2, MoreHorizontal } from 'lucide-react'

const tabs = [
  { to: '/',         icon: BookOpen,       label: 'পড়া'        },
  { to: '/words',    icon: BookMarked,     label: 'শব্দভাণ্ডার' },
  { to: '/quiz',     icon: Trophy,         label: 'কুইজ'       },
  { to: '/progress', icon: BarChart2,      label: 'অগ্রগতি'     },
  { to: '/more',     icon: MoreHorizontal, label: 'মেনু'       },
]

export default function Navbar() {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 border-t bg-white/95 backdrop-blur-md shadow-lg border-slate-200"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="max-w-lg mx-auto flex items-center justify-between px-3 py-1.5">
        {tabs.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-xl transition-all duration-150 select-none
               ${isActive
                  ? 'text-[#0A5C46] font-bold bg-emerald-50'
                  : 'text-slate-500 hover:text-slate-900'}`
            }
          >
            <Icon size={21} strokeWidth={2.2} />
            <span className="text-[11px] font-bold leading-none whitespace-nowrap" style={{ fontFamily: '"Noto Sans Bengali", system-ui, sans-serif' }}>{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
