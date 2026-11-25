import { useState, useEffect } from 'react'
import { Sun, Moon } from 'lucide-react'

export type Theme = 'light' | 'dark'

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('englipro-theme') as Theme | null
    if (saved === 'dark' || saved === 'light') return saved
    return 'light' // Default to bright soft Ed-Tech mode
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
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'))
  }

  return (
    <button
      onClick={toggle}
      title={theme === 'dark' ? 'সফট লাইট মোডে ফিরুন' : 'ডার্ক মোড চালু করুন'}
      aria-label="Toggle Theme"
      className="px-3 py-1.5 rounded-full border flex items-center gap-2 text-xs font-semibold font-ui transition-all duration-150 active:scale-95 shadow-sm"
      style={{
        backgroundColor: 'var(--card-inner-box)',
        borderColor:     'var(--ep-border)',
        color:           'var(--ep-primary)',
      }}
    >
      {theme === 'dark' ? (
        <>
          <Sun size={15} className="text-amber-400" />
          <span className="text-amber-300 font-bold">Light Mode</span>
        </>
      ) : (
        <>
          <Moon size={15} className="text-blue-600" />
          <span>Dark Mode</span>
        </>
      )}
    </button>
  )
}
