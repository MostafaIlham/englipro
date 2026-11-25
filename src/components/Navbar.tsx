import { NavLink } from 'react-router-dom'
import { BookOpen, BookMarked, Trophy, BarChart2, MoreHorizontal } from 'lucide-react'

const tabs = [
  { to: '/',         icon: BookOpen,       label: 'Read',     bn: 'পঠন' },
  { to: '/words',    icon: BookMarked,     label: 'Words',    bn: 'শব্দ' },
  { to: '/quiz',     icon: Trophy,         label: 'Quiz',     bn: 'কুইজ' },
  { to: '/progress', icon: BarChart2,      label: 'Progress', bn: 'অগ্রগতি' },
  { to: '/more',     icon: MoreHorizontal, label: 'More',     bn: 'মেনু' },
]

export default function Navbar() {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 border-t backdrop-blur-md transition-colors duration-200"
      style={{
        backgroundColor: 'var(--ep-surface)',
        borderColor:     'var(--ep-border)',
        paddingBottom:   'env(safe-area-inset-bottom)',
      }}
    >
      <div className="max-w-lg mx-auto flex items-center justify-between px-2">
        {tabs.map(({ to, icon: Icon, label, bn }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex-1 flex flex-col items-center justify-center py-2.5 px-1 rounded-lg transition-all duration-150 select-none
               ${isActive 
                  ? 'text-ep-accent font-bold scale-[1.03]' 
                  : 'text-ep-muted hover:text-ep-primary'}`
            }
          >
            <Icon size={20} strokeWidth={2} />
            <span className="text-[11px] font-ui font-medium mt-0.5 leading-tight">{label}</span>
            <span className="bn-sm text-[10px] opacity-75 leading-none">{bn}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
