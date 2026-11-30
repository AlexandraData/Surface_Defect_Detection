import { colorFor, displayName } from '../../classes'

const pct = (v) => `${Math.round(v * 100)}%`

// Numbered list of the visible detections. The numbers match the tags on the image.
// Each bar shows the confidence; the thin line on it marks the minimum-confidence cut-off.
export default function DetectionRows({ detections, totalFound, image, cutoff }) {
  const imageArea = image ? image.width * image.height : 0

  return (
    <div>
      <div className="flex items-center justify-between">
        <h2 className="h">Detections ({detections.length})</h2>
        {detections.length > 0 && <span className="text-[11.5px] text-mute">line = cut-off</span>}
      </div>

      {detections.length === 0 ? (
        <p className="mt-3 text-sm text-mute">
          {totalFound > 0
            ? 'No detections at this confidence. Lower the slider to see weaker ones.'
            : 'No defects found.'}
        </p>
      ) : (
        <ul className="mt-1">
          {detections.map((d, i) => {
            const [x1, y1, x2, y2] = d.box
            const covers = imageArea ? ((x2 - x1) * (y2 - y1)) / imageArea : null
            const color = colorFor(d.class)
            return (
              <li
                key={i}
                className="grid grid-cols-[22px_1fr_minmax(60px,120px)_46px] items-center gap-2.5 border-b border-[#f0f1f3] py-2.5 last:border-b-0"
              >
                <span
                  className="grid size-[22px] place-items-center rounded-md text-[11.5px] font-bold text-white"
                  style={{ background: color }}
                >
                  {i + 1}
                </span>
                <span className="text-[13.5px] font-semibold">
                  {displayName(d.class)}
                  {covers != null && (
                    <small className="mt-px block text-[11.5px] font-normal text-mute">
                      covers {pct(covers)} of image
                    </small>
                  )}
                </span>
                <span
                  className="relative h-1.5 overflow-hidden rounded-[3px] bg-[#eef0f3]"
                  role="img"
                  aria-label={`confidence ${pct(d.confidence)}`}
                >
                  <i className="absolute inset-y-0 left-0 rounded-[3px]" style={{ width: pct(d.confidence), background: color }} />
                  <i className="absolute inset-y-0 w-[1.5px] bg-ink" style={{ left: `${cutoff * 100}%` }} />
                </span>
                <span className="text-right font-mono text-[13px] font-semibold">{pct(d.confidence)}</span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
