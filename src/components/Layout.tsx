import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import { Eye } from 'lucide-react'
import Navbar from './Navbar'
import { checkAndTriggerIeltsReminder } from '../lib/ieltsSettings'
import { useAuth } from '../context/AuthContext'

export default function Layout() {
  const { isRealAdmin, viewerMode, setViewerMode } = useAuth()

  useEffect(() => {
    checkAndTriggerIeltsReminder()
    const id = setInterval(checkAndTriggerIeltsReminder, 60000)
    return () => clearInterval(id)
  }, [])

  return (
    <div className="min-h-screen bg-paper flex flex-col">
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

      {/* Page content */}
      <main className="flex-1 pb-24 bg-paper">
        <Outlet />
      </main>

      {/* Fixed bottom navigation */}
      <Navbar />
    </div>
  )
}
