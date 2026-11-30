import { CLASS_COLORS, colorFor, displayName } from '../../classes'

const pct = (v) => `${Math.round(v * 100)}%`
const TOTAL_CLASSES = Object.keys(CLASS_COLORS).length

// Plain-language headline for what is currently shown.
function describe(detections, totalFound, uncertainBelow) {
  const n = detections.length
  if (n === 0) {
    return totalFound > 0
      ? { title: 'No detections at this cut-off', sub: 'Lower the minimum confidence to see weaker ones.' }
      : { title: 'No defects found', sub: 'The model found nothing. It can miss defects, so this is not proof the surface is clean.' }
  }
  const classes = [...new Set(detections.map((d) => d.class))]
  const names = classes.map((c) => displayName(c).toLowerCase())
  const what = classes.length <= 3 ? names.join(', ') : `${classes.length} classes`
  const title = `${n} possible ${n === 1 ? 'defect' : 'defects'}: ${what}`

  const low = detections.filter((d) => d.confidence < uncertainBelow).length
  const limit = pct(uncertainBelow)
  let sub
  if (low === n) {
    sub = `${n === 1 ? 'The detection has' : n === 2 ? 'Both detections have' : 'All detections have'} low confidence (below ${limit}). Worth a human look.`
  } else if (low > 0) {
    sub = `${low} of ${n} detections have low confidence (below ${limit}). Worth a human look.`
  } else {
    sub = `${n === 1 ? 'The detection is' : 'All detections are'} above ${limit} confidence. A human should still check.`
  }
  return { title, sub }
}

// "Result" card: headline plus three key numbers, accented in the colour of the most confident detection.
export default function ResultCard({ detections, totalFound, uncertainBelow }) {
  const { title, sub } = describe(detections, totalFound, uncertainBelow)
  const top = detections.reduce((best, d) => (best && best.confidence >= d.confidence ? best : d), null)
  const classCount = new Set(detections.map((d) => d.class)).size

  return (
    <div
      className="rounded-xl border border-line border-l-4 bg-white px-[18px] pb-4 pt-[18px]"
      style={{ borderLeftColor: top ? colorFor(top.class) : '#c5cbd3' }}
    >
      <div className="h">Result</div>
      <p className="mb-1 mt-1.5 text-[22px] font-bold leading-tight tracking-[-0.2px]">{title}</p>
      <p className="text-[13px] leading-normal text-ink-2">{sub}</p>
      <dl className="mt-3.5 flex gap-[18px] border-t border-line pt-3">
        <Stat label="Defects" value={detections.length} />
        <Stat label="Top confidence" value={top ? pct(top.confidence) : '-'} />
        <Stat label="Classes" value={`${classCount} of ${TOTAL_CLASSES}`} />
      </dl>
    </div>
  )
}

function Stat({ label, value }) {
  return (
    <div>
      <dt className="text-[11.5px] text-mute">{label}</dt>
      <dd className="mt-0.5 font-mono text-[15px] font-semibold">{value}</dd>
    </div>
  )
}
