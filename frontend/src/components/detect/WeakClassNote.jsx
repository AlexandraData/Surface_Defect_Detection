import { displayName } from '../../classes'

// Warns when a class on screen is one the model often misses. `metrics` = the per-class test results
// from the analytics API (including an "all" row, which is ignored here). Shows nothing without them.
export default function WeakClassNote({ metrics, shownClasses, weakBelow }) {
  if (!metrics) return null
  const perClass = metrics.filter((m) => m.class !== 'all')
  if (perClass.length === 0) return null
  const weakest = perClass.reduce((a, b) => (b.recall < a.recall ? b : a))

  const weak = shownClasses
    .map((c) => perClass.find((m) => m.class === c))
    .filter((m) => m && m.recall < weakBelow)
  if (weak.length === 0) return null

  return (
    <div role="note" className="mt-3 flex gap-2.5 rounded-[10px] border border-[#f5dfa0] bg-[#fff8e6] px-3 py-[11px] text-[12.5px] leading-[1.45] text-[#6b4e00]">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#b07d00" strokeWidth="2" className="mt-px shrink-0" aria-hidden="true">
        <path d="M12 3l9 16H3z" />
        <path d="M12 10v4M12 17v.5" />
      </svg>
      <div className="space-y-1.5">
        {weak.map((m) => (
          <p key={m.class}>
            <b>
              {m.class === weakest.class
                ? `${displayName(m.class)} is this model's weakest class.`
                : `${displayName(m.class)} is often missed.`}
            </b>{' '}
            On test images it finds only {Math.round(m.recall * 100)}% of real {displayName(m.class).toLowerCase()}, so
            there may be more than what&apos;s marked.
          </p>
        ))}
      </div>
    </div>
  )
}
