import { NavLink } from 'react-router'

// The pages shown as tabs. Add an entry here when you add a page in App.jsx.
const PAGES = [
  { to: '/', label: 'Inspect' },
  { to: '/chat', label: 'Ask AI' },
  { to: '/analytics', label: 'Model & data' },
]

// Dark title bar: name, page tabs, and a pill showing whether the API and the model are ready.
export default function Header({ health }) {
  let state = 'wait'
  let label = 'Checking API...'

  if (health === 'down') {
    state = 'down'
    label = 'API not reachable'
  } else if (health && !health.model_loaded) {
    state = 'down'
    label = 'API up, model not loaded'
  } else if (health) {
    state = 'ok'
    label = `Model ready · ${health.device === 'cuda' ? 'GPU' : 'CPU'}`
  }

  return (
    <header className="bg-steel text-white">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-9 gap-y-1 px-4 sm:px-7 lg:h-16 lg:flex-nowrap">
        <div className="flex items-center gap-3 pt-3 lg:pt-0">
          <div className="grid size-8 shrink-0 place-items-center rounded-lg border border-[#4a5361] bg-gradient-to-br from-[#4a5361] to-[#2a313b]">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M7 15l3-4 3 3 4-6" />
            </svg>
          </div>
          <div>
            <h1 className="text-[15px] font-semibold leading-tight tracking-[0.1px]">Surface Defect Detection</h1>
            <p className="text-[11.5px] leading-tight text-[#9aa3ae]">YOLO11s · NEU-DET steel surfaces</p>
          </div>
        </div>

        <div className="ml-auto flex items-center gap-2 rounded-full border border-steel-3 bg-steel-2 px-3 py-1.5 pt-1.5 text-[12.5px] text-[#c9d0d8] max-lg:mt-3 lg:order-last">
          <span className={`status-dot ${state}`} />
          {label}
        </div>

        <nav aria-label="Pages" className="flex w-full gap-1 overflow-x-auto lg:h-full lg:w-auto">
          {PAGES.map((page) => (
            <NavLink
              key={page.to}
              to={page.to}
              end={page.to === '/'} /* "/" must match exactly; "/chat" also covers /chat/<id> */
              className={({ isActive }) =>
                `flex h-12 items-center whitespace-nowrap border-b-2 px-4 text-[13.5px] font-medium lg:h-full ${
                  isActive ? 'border-white text-white' : 'border-transparent text-[#aeb6c0] hover:text-white'
                }`
              }
            >
              {page.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  )
}
