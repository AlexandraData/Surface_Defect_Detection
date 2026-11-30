import { useRef, useState } from 'react'
import { colorFor, displayName } from '../../classes'

const MODES = [
  { id: 'labels', label: 'Boxes + labels' },
  { id: 'boxes', label: 'Boxes' },
  { id: 'original', label: 'Original' },
]

const pct = (v) => `${Math.round(v * 100)}%`

// Image card of the detection screen: file name, view mode, zoom and download on top; the image with boxes below.
// Boxes are HTML elements placed in percent of the image, so the text stays sharp at any size.
// `uncertainBelow`: detections under this confidence are drawn dashed.
export default function DetectionViewer({ imageUrl, fileName, image, inferenceMs, detections, loading, uncertainBelow }) {
  const [mode, setMode] = useState('labels')
  const [zoom, setZoom] = useState(false)
  const imgRef = useRef(null)

  const W = image?.width
  const H = image?.height
  const hasUncertain = detections.some((d) => d.confidence < uncertainBelow)
  const classesShown = [...new Set(detections.map((d) => d.class))]

  // Saves what is on screen (image plus the chosen overlay) as a PNG at the image's own size.
  const download = () => {
    const img = imgRef.current
    if (!img || !W) return
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, W, H)
    if (mode !== 'original') {
      ctx.lineWidth = Math.max(2, W / 200)
      ctx.font = `600 ${Math.max(11, Math.round(W / 40))}px sans-serif`
      ctx.textBaseline = 'top'
      detections.forEach((d, i) => {
        const [x1, y1, x2, y2] = d.box
        const color = colorFor(d.class)
        ctx.strokeStyle = color
        ctx.setLineDash(d.confidence < uncertainBelow ? [6, 4] : [])
        ctx.strokeRect(x1, y1, x2 - x1, y2 - y1)
        ctx.setLineDash([])
        const text = mode === 'labels' ? `${i + 1} ${displayName(d.class)} ${pct(d.confidence)}` : `${i + 1}`
        const w = ctx.measureText(text).width + 8
        const h = Math.max(11, Math.round(W / 40)) + 6
        const ty = y1 - h >= 0 ? y1 - h : y1
        ctx.fillStyle = color
        ctx.fillRect(x1, ty, w, h)
        ctx.fillStyle = '#fff'
        ctx.fillText(text, x1 + 4, ty + 3)
      })
    }
    const link = document.createElement('a')
    link.download = `${(fileName ?? 'image').replace(/\.[^.]+$/, '')}_detections.png`
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-line bg-white">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3.5 py-3">
        <span className="max-w-full truncate text-[13.5px] font-semibold">{fileName}</span>
        {image && (
          <span className="ml-1.5 font-mono text-xs text-mute">
            {W}×{H} px{inferenceMs != null && ` · ${inferenceMs} ms`}
          </span>
        )}
        <div role="group" aria-label="View" className="ml-auto flex overflow-hidden rounded-lg border border-line">
          {MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={mode === m.id}
              onClick={() => setMode(m.id)}
              className={`border-r border-line px-3 py-[7px] text-[12.5px] last:border-r-0 ${
                mode === m.id ? 'bg-[#eef0f3] font-semibold text-ink' : 'text-ink-2 hover:bg-surface'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          title={zoom ? 'Fit to screen' : 'Zoom in'}
          aria-label={zoom ? 'Fit to screen' : 'Zoom in'}
          aria-pressed={zoom}
          onClick={() => setZoom((z) => !z)}
          className={`grid size-[34px] place-items-center rounded-lg border border-line text-ink-2 hover:bg-surface ${zoom ? 'bg-[#eef0f3]' : ''}`}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d={zoom ? 'M21 21l-4-4M8 11h6' : 'M21 21l-4-4M11 8v6M8 11h6'} />
          </svg>
        </button>
        <button
          type="button"
          title="Download image with boxes"
          aria-label="Download image with boxes"
          onClick={download}
          disabled={!image}
          className="grid size-[34px] place-items-center rounded-lg border border-line text-ink-2 hover:bg-surface disabled:opacity-50"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M12 4v12M6 10l6 6 6-6M4 20h16" />
          </svg>
        </button>
      </div>

      <div className="relative grid min-h-[320px] flex-1 place-items-center overflow-auto bg-[#0e1115] p-4 sm:min-h-[480px] sm:p-6">
        <div className={`relative leading-[0] ${zoom ? 'w-full' : 'w-full max-w-[560px]'}`}>
          <img ref={imgRef} src={imageUrl} alt="Uploaded steel surface" className="block h-auto w-full rounded-sm" />

          {image && mode !== 'original' &&
            detections.map((d, i) => {
              const [x1, y1, x2, y2] = d.box
              const color = colorFor(d.class)
              const uncertain = d.confidence < uncertainBelow
              const alignRight = x1 / W > 0.6 // keep the tag inside the image
              const tagInside = y1 / H < 0.08
              // Boxes that start at nearly the same corner would hide each other's tag: stack the tags.
              const stacked = detections.slice(0, i).filter((o) => {
                const sameSide = (o.box[0] / W > 0.6) === alignRight
                return sameSide && Math.abs(o.box[0] - x1) / W < 0.05 && Math.abs(o.box[1] - y1) / H < 0.05
              }).length
              const shift = stacked * 24 * (tagInside ? 1 : -1)
              return (
                <div
                  key={i}
                  data-testid="box"
                  className="absolute rounded-[2px] border-2"
                  style={{
                    left: `${(x1 / W) * 100}%`,
                    top: `${(y1 / H) * 100}%`,
                    width: `${((x2 - x1) / W) * 100}%`,
                    height: `${((y2 - y1) / H) * 100}%`,
                    borderColor: color,
                    borderStyle: uncertain ? 'dashed' : 'solid',
                  }}
                >
                  <div
                    className={`absolute flex gap-1.5 whitespace-nowrap px-[7px] py-[3px] text-[11.5px] font-semibold leading-[1.3] text-white ${
                      alignRight ? 'right-[-2px] rounded-[4px_4px_0_4px]' : 'left-[-2px] rounded-[4px_4px_4px_0]'
                    } ${tagInside ? 'top-[-2px]' : 'top-[-2px] -translate-y-full'}`}
                    style={{ background: color, marginTop: shift }}
                  >
                    <span className="rounded-[3px] bg-white/25 px-[5px]">{i + 1}</span>
                    {mode === 'labels' && (alignRight ? pct(d.confidence) : `${displayName(d.class)} ${pct(d.confidence)}`)}
                  </div>
                </div>
              )
            })}
        </div>

        {mode !== 'original' && (classesShown.length > 0 || hasUncertain) && (
          <div className="absolute bottom-3.5 left-4 flex flex-wrap gap-2">
            {classesShown.map((c) => (
              <span
                key={c}
                className="flex items-center gap-1.5 rounded-md border border-[#333b46] bg-[rgba(20,24,30,.8)] px-[9px] py-[5px] text-[11.5px] text-[#d5dae0]"
              >
                <span className="size-2 rounded-full" style={{ background: colorFor(c) }} />
                {displayName(c)}
              </span>
            ))}
            {hasUncertain && (
              <span className="rounded-md border border-[#333b46] bg-[rgba(20,24,30,.8)] px-[9px] py-[5px] text-[11.5px] text-[#d5dae0]">
                Dashed = below {pct(uncertainBelow)} (uncertain)
              </span>
            )}
          </div>
        )}

        {loading && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-900/50">
            <div className="spinner" />
          </div>
        )}
      </div>
    </div>
  )
}
