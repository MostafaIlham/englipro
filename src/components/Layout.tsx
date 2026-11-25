import { Outlet } from 'react-router-dom'
import Navbar from './Navbar'

export default function Layout() {
  return (
    <div className="min-h-screen bg-ep-bg flex flex-col transition-colors duration-200">
      {/* Page content */}
      <main className="flex-1 pb-24">
        <Outlet />
      </main>

      {/* Fixed bottom navigation */}
      <Navbar />
    </div>
  )
}
