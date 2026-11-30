import { colorFor, displayName } from '../../classes'

// One filter row above all the charts: pick a class to focus on. It switches the class-specific charts
// (the confidence curves and the heatmap) and fades the other classes in the others.
export default function ClassFilter({ classes, value, onChange }) {
  const options = ['all', ...classes]
  return (
    <div role="group" aria-label="Focus on a class" className="flex flex-wrap items-center gap-2">
      <span className="mr-1 text-[12.5px] text-mute">Focus on</span>
      {options.map((name) => {
        const active = value === name
        return (
          <button
            key={name}
            type="button"
            onClick={() => onChange(name)}
            aria-pressed={active}
            className={`inline-flex items-center gap-[7px] rounded-full border px-[11px] py-1.5 text-[12.5px] ${
              active ? 'border-steel bg-steel text-white' : 'border-line bg-white text-ink-2 hover:bg-surface'
            }`}
          >
            {name !== 'all' && <span className="size-2 rounded-full ring-1 ring-white/70" style={{ background: colorFor(name) }} />}
            {name === 'all' ? 'All classes' : displayName(name)}
          </button>
        )
      })}
    </div>
  )
}
