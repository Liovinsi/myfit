import { useEffect, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import ErrorBoundary from '../common/ErrorBoundary.jsx'
import HealthBridge from '../health/HealthBridge.jsx'
import NotificationBell from '../notifications/NotificationBell.jsx'
import NotificationScheduler from '../notifications/NotificationScheduler.jsx'
import Header from './Header.jsx'
import Sidebar from './Sidebar.jsx'

export default function AppLayout() {
  const [isSidebarOpen, setSidebarOpen] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()

  // Close the mobile menu whenever the screen changes, including via the
  // Android Back button, so it never stays open over another page.
  useEffect(() => {
    setSidebarOpen(false)
  }, [location.pathname])

  return (
    <div className="min-h-screen bg-slate-50 lg:flex">
      <NotificationScheduler />
      <HealthBridge />
      <Sidebar isOpen={isSidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="min-w-0 flex-1">
        <Header onMenuClick={() => setSidebarOpen(true)} />
        <main key={location.pathname} className="mx-auto w-full max-w-7xl px-4 py-6 md:px-8 lg:py-8">
          <div className="mb-4 hidden justify-end lg:flex">
            <NotificationBell />
          </div>
          {/* A crash inside one screen shows a recovery card here; the menu keeps working. */}
          <ErrorBoundary resetKey={location.pathname} onGoHome={() => navigate('/')}>
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
    </div>
  )
}
