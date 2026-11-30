const MIN = 0.05
const MAX = 0.95
const STEP = 0.05
const BINS = Math.round((MAX - MIN) / STEP) + 1 // one bar per slider step

// Hides detections below the chosen confidence. Works on the screen only (no new API call).
// The bars above the slider show how many of the model's detections fall at each confidence,
// so it is visible what moving the slider will hide. `confidences` = every detection the API returned.
export default function ConfidenceSlider({ value, onChange, confidences = [] }) {
  const counts = Array(BINS).fill(0)
  for (const c of confidences) {
    counts[Math.min(BINS - 1, Math.max(0, Math.floor(c / STEP + 1e-9) - 1))]++
  }
  const max = Math.max(1, ...counts)

  return (
    <div className="mt-4">
      <div className="flex items-baseline justify-between">
        <label htmlFor="conf" className="text-[13px] font-semibold">
          Minimum confidence
        </label>
        <span className="font-mono font-semibold">{value.toFixed(2)}</span>
      </div>

      <div className="mt-3" aria-hidden="true" title="How many detections the model made at each confidence">
        <div className="flex h-[26px] items-end gap-0.5">
          {counts.map((n, i) => {
            const kept = MIN + i * STEP >= value - 1e-9
            return (
              <i
                key={i}
                className={`flex-1 rounded-[1px] ${kept ? 'bg-[#9aa3ae]' : 'bg-[#d9dde2]'}`}
                style={{ height: 4 + (n / max) * 22 }}
              />
            )
          })}
        </div>
      </div>
      <input
        id="conf"
        type="range"
        min={MIN}
        max={MAX}
        step={STEP}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 w-full accent-steel"
      />
    </div>
  )
}
