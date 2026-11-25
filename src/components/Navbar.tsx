import { NavLink } from 'react-router-dom'
import { BookOpen, BookMarked, Trophy, BarChart2, MoreHorizontal } from 'lucide-react'

const tabs = [
  { to: '/',         icon: BookOpen,       label: 'পড়া',        sub: 'Read'     },
  { to: '/words',    icon: BookMarked,     label: 'শব্দভাণ্ডার', sub: 'Words'    },
  { to: '/quiz',     icon: Trophy,         label: 'কুইজ',       sub: 'Quiz'     },
  { to: '/progress', icon: BarChart2,      label: 'অগ্রগতি',     sub: 'Progress' },
  { to: '/more',     icon: MoreHorizontal, label: 'মেনু',       sub: 'Menu'     },
]

export default function Navbar() {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 border-t bg-white/95 backdrop-blur-md transition-colors duration-200 shadow-lg border-slate-200"
      style={{
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div className="max-w-lg mx-auto flex items-center justify-between px-3 py-1">
        {tabs.map(({ to, icon: Icon, label, sub }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex-1 flex flex-col items-center justify-center py-2 px-1 rounded-xl transition-all duration-150 select-none
               ${isActive 
                  ? 'text-[#0A5C46] font-bold bg-emerald-50' 
                  : 'text-slate-500 hover:text-slate-900'}`
            }
          >
            <Icon size={21} strokeWidth={2.2} />
            <span className="bn-sm text-[12px] font-bold mt-0.5 leading-none">{label}</span>
            <span className="text-[10px] font-ui opacity-75 leading-tight">{sub}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
