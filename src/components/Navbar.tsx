import { NavLink } from 'react-router-dom'
import { BookOpen, BookMarked, Trophy, BarChart2, MoreHorizontal } from 'lucide-react'

const tabs = [
  { to: '/',         icon: BookOpen,       label: 'Read'     },
  { to: '/words',    icon: BookMarked,     label: 'Words'    },
  { to: '/quiz',     icon: Trophy,         label: 'Quiz'     },
  { to: '/progress', icon: BarChart2,      label: 'Progress' },
  { to: '/more',     icon: MoreHorizontal, label: 'More'     },
]

export default function Navbar() {
  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-50 border-t"
      style={{
        background:   'var(--ep-surface)',
        borderColor:  'var(--ep-border)',
        paddingBottom: 'env(safe-area-inset-bottom)',
      }}
    >
      <div className="max-w-lg mx-auto flex">
        {tabs.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            className={({ isActive }) =>
              `flex-1 flex flex-col items-center gap-1 py-3 text-xs font-ui
               transition-colors duration-200 select-none
               ${isActive ? 'text-ep-accent' : 'text-ep-muted hover:text-ep-primary'}`
            }
          >
            <Icon size={20} strokeWidth={1.5} />
            <span>{label}</span>
          </NavLink>
        ))}
      </div>
    </nav>
  )
}
