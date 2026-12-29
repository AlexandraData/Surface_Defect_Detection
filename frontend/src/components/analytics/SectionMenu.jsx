import { useEffect, useState } from 'react'

// The menu of the Model & data page: links that scroll to a section, with the section in view highlighted.
//   groups: [{ name, items: [{ id, label }] }]  (an id is the id of an element on the page)
export default function SectionMenu({ groups }) {
  const ids = groups.flatMap((g) => g.items.map((i) => i.id))
  const [active, setActive] = useState(ids[0])

  // The active section is the last one whose top has passed a line a third of the way down the window.
  // (Sections that are not on the page yet, because their data is still loading, are skipped.)
  useEffect(() => {
    const update = () => {
      const line = window.innerHeight / 3
      let current = ids[0]
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= line) current = id
      }
      setActive(current)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the list of ids never changes
  }, [])

  const go = (event, id) => {
    event.preventDefault() // no address change, the page is the same
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    setActive(id)
  }

  return (
    <nav aria-label="Sections" className="flex gap-1.5 overflow-x-auto pb-1 lg:block lg:overflow-visible lg:pb-0">
      {groups.map((g, i) => (
        // The gap above a group heading goes on the group itself (not "first:mt-0" on the heading: every heading is the first child of its own group).
        <div key={g.name} className={`flex shrink-0 gap-1.5 lg:block ${i > 0 ? 'lg:mt-6' : ''}`}>
          <div className="mx-3 mb-1.5 hidden text-[11px] font-semibold uppercase tracking-[0.6px] text-[#5e6773] lg:block">{g.name}</div>
          {g.items.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              onClick={(e) => go(e, item.id)}
              aria-current={active === item.id ? 'location' : undefined}
              className={`flex items-center whitespace-nowrap rounded-lg border px-3 py-2 text-[13.5px] ${
                active === item.id
                  ? 'border-line bg-white font-semibold text-ink shadow-[inset_3px_0_0_var(--color-steel)]'
                  : 'border-transparent text-ink-2 hover:bg-white/60'
              }`}
            >
              {item.label}
            </a>
          ))}
        </div>
      ))}
    </nav>
  )
}
