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
    <div className="min-h-screen bg-[#FAF7F2] flex flex-col">
      {/* Compact return pill while previewing as normal user */}
      {isRealAdmin && viewerMode && (
        <button
          type="button"
          onClick={() => setViewerMode(false)}
          className="fixed top-3 right-3 z-50 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#11231D]/95 hover:bg-[#08543F] text-white border border-[#C6F36B]/60 shadow-lg text-[11px] font-extrabold font-ui transition-colors"
        >
          <Eye size={13} className="text-[#C6F36B]" />
          <span>Viewer Mode · Admin-এ ফিরুন</span>
        </button>
      )}

      {/* Page content */}
      <main className="flex-1 pb-24 bg-[#FAF7F2]">
        <Outlet />
      </main>

      {/* Fixed bottom navigation */}
      <Navbar />
    </div>
  )
}
