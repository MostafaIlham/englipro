import { useEffect } from 'react'
import { Outlet } from 'react-router-dom'
import Navbar from './Navbar'
import { checkAndTriggerIeltsReminder } from '../lib/ieltsSettings'

export default function Layout() {
  useEffect(() => {
    checkAndTriggerIeltsReminder()
    const id = setInterval(checkAndTriggerIeltsReminder, 60000)
    return () => clearInterval(id)
  }, [])

  return (
    <div className="min-h-screen bg-[#FAF7F2] flex flex-col">
      {/* Page content */}
      <main className="flex-1 pb-24 bg-[#FAF7F2]">
        <Outlet />
      </main>

      {/* Fixed bottom navigation */}
      <Navbar />
    </div>
  )
}
