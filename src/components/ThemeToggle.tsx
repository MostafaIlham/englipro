import { useState, useEffect } from 'react'
import { Sun, Moon } from 'lucide-react'

export type Theme = 'paper' | 'dark'

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('englipro-theme') as Theme | null
    if (saved) return saved
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'paper'
  })

  useEffect(() => {
    const root = document.documentElement
    if (theme === 'dark') {
      root.classList.add('dark')
    } else {
      root.classList.remove('dark')
    }
    localStorage.setItem('englipro-theme', theme)
  }, [theme])

  const toggle = () => {
    setTheme(prev => (prev === 'dark' ? 'paper' : 'dark'))
  }

  return (
    <button
      onClick={toggle}
      title={theme === 'dark' ? 'Switch to Paper mode (দিনের আলো)' : 'Switch to Dark mode (রাত্রিকালীন মোড)'}
      aria-label="Toggle Theme"
      className="p-2 rounded-lg border flex items-center gap-2 text-xs font-medium font-ui transition-all duration-150 active:scale-95 shadow-sm"
      style={{
        backgroundColor: 'var(--ep-surface)',
        borderColor: 'var(--ep-border)',
        color: 'var(--ep-primary)'
      }}
    >
      {theme === 'dark' ? (
        <>
          <Sun size={17} className="text-amber-400" />
          <span className="hidden sm:inline">Paper (পড়া মোড)</span>
        </>
      ) : (
        <>
          <Moon size={17} className="text-sky-700" />
          <span className="hidden sm:inline">Dark (রাত্রিকালীন)</span>
        </>
      )}
    </button>
  )
}
