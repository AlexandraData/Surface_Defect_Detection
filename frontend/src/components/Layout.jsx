import { useEffect, useState } from 'react'
import { Outlet } from 'react-router'
import { getHealth } from '../api'
import Header from './Header'

// Frame shared by every page: header (with navigation) on top, the current page below.
export default function Layout() {
  const [health, setHealth] = useState(null) // null = checking, 'down', or the /health response

  useEffect(() => {
    getHealth().then(setHealth).catch(() => setHealth('down'))
  }, [])

  return (
    <div className="min-h-screen">
      <Header health={health} />
      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-7">
        <Outlet />
      </main>
      <footer className="mx-auto max-w-[1440px] px-4 pb-6 text-[11.5px] text-[#5e6773] sm:px-7">
        Demo project. The detector misses defects and the AI text can be wrong. Don&apos;t use either for real
        quality-inspection decisions.
      </footer>
    </div>
  )
}
