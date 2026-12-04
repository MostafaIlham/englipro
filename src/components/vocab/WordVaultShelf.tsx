import { Link } from 'react-router-dom'
import { ArrowRight, BookOpen, CalendarDays, Layers } from 'lucide-react'

const COMPACT_BANKS = [
  {
    id: 'ielts',
    title: 'IELTS',
    badge: 'A–Z · ১,০০০+',
    to: '/ielts',
    icon: BookOpen,
    spineClass: 'bg-[#0A5C46] border-leaf/60',
  },
  {
    id: 'barrons800',
    title: "Barron's 800",
    badge: 'A–Z · ৮০০+',
    to: '/barrons-800',
    icon: Layers,
    spineClass: 'bg-[#0B4F6C] border-sky-300/60',
  },
  {
    id: 'daily',
    title: 'Daily Set',
    badge: 'দৈনিক · ১০টি/দিন',
    to: '/daily-words',
    icon: CalendarDays,
    spineClass: 'bg-[#3B1D60] border-amber-300/70',
  },
] as const

export default function WordVaultShelf() {
  return (
    <section
      aria-label="শব্দ ব্যাংকসমূহ"
      className="walnut-cabinet rounded-[24px] p-3.5 sm:p-4 text-paper shadow-e1"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-amber-200/90">
            কিউরেটেড ভল্ট ও দৈনিক সেট
          </p>
          <h2 className="font-serif text-lg sm:text-xl font-bold text-paper leading-tight">
            শব্দ ব্যাংকসমূহ
          </h2>
        </div>

        <Link
          to="/daily-words"
          className="inline-flex items-center gap-1 text-xs font-semibold text-leaf hover:underline shrink-0 press"
        >
          <span>দৈনিক সেট</span>
          <ArrowRight size={13} />
        </Link>
      </div>

      <div className="grid grid-cols-3 gap-2.5 items-end">
        {COMPACT_BANKS.map((bank) => {
          const Icon = bank.icon
          return (
            <Link
              key={bank.id}
              to={bank.to}
              className={`press ${bank.spineClass} h-20 sm:h-[88px] rounded-t-xl rounded-b-[4px] border-t-[3px] px-2.5 py-2 flex flex-col justify-between text-white shadow-e2 transition-transform hover:-translate-y-0.5`}
            >
              <div className="flex items-center justify-between gap-1">
                <Icon size={14} className="text-white/85 shrink-0" />
                <span className="w-4 h-[2px] rounded-full bg-white/35" />
              </div>

              <div className="min-w-0">
                <p className="font-serif font-bold text-xs sm:text-sm leading-tight truncate">
                  {bank.title}
                </p>
                <p className="text-xs text-white/85 leading-tight truncate mt-0.5">
                  {bank.badge}
                </p>
              </div>
            </Link>
          )
        })}
      </div>

      <div className="shelf-plank w-full mt-2" />
    </section>
  )
}
