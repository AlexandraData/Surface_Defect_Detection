import { CHAT_CONF, UNCERTAIN_BELOW, colorFor, displayName } from '../../classes'

const THUMB = 84 // px, longest side of the small picture

// "Class ×n · max p%" for each class in the list, in order of first appearance.
function summarizeByClass(detections) {
  const groups = new Map()
  for (const d of detections) {
    const g = groups.get(d.class) ?? { cls: d.class, n: 0, max: 0 }
    g.n += 1
    g.max = Math.max(g.max, d.confidence)
    groups.set(d.class, g)
  }
  return [...groups.values()]
}

// The image a chat is about, shown with the first question: small picture with its boxes,
// file name, the cut-off, and what was found. In a chat that was reloaded the picture is gone
// (it is never stored), so a plain tile is shown instead and the card says so.
//   imageUrl: the picture of this session, or null
//   detections: the detections to show (already at the chat cut-off)
export default function AttachmentCard({ imageUrl, fileName, image, detections }) {
  const groups = summarizeByClass(detections)
  const W = image?.width
  const H = image?.height
  const thumbW = W && H ? (W >= H ? THUMB : (THUMB * W) / H) : THUMB
  const thumbH = W && H ? (W >= H ? (THUMB * H) / W : THUMB) : THUMB

  return (
    <div className="flex w-full max-w-[360px] items-center gap-3 rounded-xl border border-line bg-white p-2 text-left text-ink">
      <div className="grid size-[84px] shrink-0 place-items-center overflow-hidden rounded-lg bg-[#eef0f3]">
        {imageUrl && W ? (
          <div className="relative" style={{ width: thumbW, height: thumbH }}>
            <img src={imageUrl} alt="Attached steel surface" className="size-full object-cover" />
            {detections.map((d, i) => {
              const [x1, y1, x2, y2] = d.box
              return (
                <span
                  key={i}
                  className="absolute border-[1.5px]"
                  style={{
                    left: `${(x1 / W) * 100}%`,
                    top: `${(y1 / H) * 100}%`,
                    width: `${((x2 - x1) / W) * 100}%`,
                    height: `${((y2 - y1) / H) * 100}%`,
                    borderColor: colorFor(d.class),
                    borderStyle: d.confidence < UNCERTAIN_BELOW ? 'dashed' : 'solid',
                  }}
                />
              )
            })}
          </div>
        ) : (
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#6b7480" strokeWidth="1.8" aria-hidden="true">
            <rect x="3" y="4" width="18" height="16" rx="2" />
            <circle cx="9" cy="10" r="1.6" />
            <path d="M21 16l-5-5-8 8" />
          </svg>
        )}
      </div>
      <div className="min-w-0">
        <b className="block truncate text-[13px]">{fileName ?? 'Attached image'}</b>
        <small className="mt-[3px] block text-xs text-mute">
          {imageUrl ? `Detected with confidence ≥ ${CHAT_CONF.toFixed(2)}` : 'The picture itself is not stored, only the detector’s results.'}
        </small>
        <div className="mt-1.5 flex flex-wrap gap-1">
          {groups.length === 0 && <span className="rounded-full bg-[#f0f1f3] px-2 py-[3px] text-xs font-semibold text-ink-2">No detections</span>}
          {groups.map((g) => (
            <span
              key={g.cls}
              className="inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-xs font-semibold text-ink"
              style={{ background: `${colorFor(g.cls)}1f` }}
            >
              <span className="size-2 rounded-full" style={{ background: colorFor(g.cls) }} />
              {displayName(g.cls)} ×{g.n} · max {Math.round(g.max * 100)}%
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
