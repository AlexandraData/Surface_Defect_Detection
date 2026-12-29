import { Link } from 'react-router'
import { getDatasetAnalytics } from '../../api'
import { CLASS_DESCRIPTIONS, EXAMPLES, colorFor, displayName } from '../../classes'
import useFetch from '../../hooks/useFetch'
import Dropzone from '../Dropzone'

const STEPS = [
  { title: 'Upload a surface image', text: 'Or pick one of the six examples below.' },
  { title: 'YOLO11 finds defects', text: 'Each defect gets a box, a type and a confidence score, in a fraction of a second.' },
  { title: 'Review and ask', text: 'Adjust the confidence cut-off, then ask Claude to explain the result.' },
]

// Start screen (no image yet): upload, how it works, examples, and the model's headline numbers.
// `analytics` = response of /analytics/model (or null). Everything shown from it is optional:
// if it is missing, the tags and the numbers row are simply left out.
export default function StartScreen({ onFile, onPick, disabled, analytics }) {
  const recallOf = (cls) => analytics?.metrics.find((m) => m.class === cls)?.recall

  return (
    <div className="space-y-6">
      <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
        <Dropzone onFile={onFile} disabled={disabled} />
        <div className="rounded-xl border border-line bg-white px-[22px] pb-[18px] pt-[22px]">
          <h2 className="h">How it works</h2>
          <ol>
            {STEPS.map((s, i) => (
              <li key={s.title} className="grid grid-cols-[34px_1fr] items-start gap-3 border-t border-[#f0f1f3] py-3 first:border-t-0">
                <span className="grid size-[34px] place-items-center rounded-[9px] bg-steel text-[13px] font-bold text-white">{i + 1}</span>
                <div>
                  <b className="text-sm">{s.title}</b>
                  <p className="mt-[3px] text-[12.5px] leading-[1.45] text-ink-2">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <section>
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h2 className="h">Try an example</h2>
          {analytics && (
            <span className="text-xs text-mute">one per defect type · tag shows how often the model finds that type</span>
          )}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
          {EXAMPLES.map((ex) => {
            const recall = recallOf(ex.name)
            return (
              <button
                key={ex.name}
                type="button"
                disabled={disabled}
                onClick={() => onPick(ex)}
                aria-label={`${displayName(ex.name)} example`}
                className="flex flex-col overflow-hidden rounded-xl border border-line bg-white text-left transition hover:border-slate-400 disabled:opacity-50"
              >
                <img src={ex.url} alt="" className="h-[150px] w-full shrink-0 object-cover" />
                <span className="block px-3 pb-3 pt-2.5">
                  <span className="flex items-center gap-2 text-[13.5px] font-semibold">
                    <span className="size-2 shrink-0 rounded-full" style={{ background: colorFor(ex.name) }} />
                    {displayName(ex.name)}
                    {recall != null && (
                      <span
                        title="Share of real defects of this type the model finds on test images"
                        className="ml-auto rounded bg-[#f0f1f3] px-1.5 py-0.5 font-mono text-[11px] font-normal text-ink-2"
                      >
                        {Math.round(recall * 100)}%
                      </span>
                    )}
                  </span>
                  <small className="mt-1 block text-[11.5px] leading-[1.4] text-mute">{CLASS_DESCRIPTIONS[ex.name]}</small>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <KeyMetrics analytics={analytics} />
    </div>
  )
}

// Four headline tiles plus a link to the Model & data page. Nothing is shown until the numbers are there.
function KeyMetrics({ analytics }) {
  const { data: dataset } = useFetch(getDatasetAnalytics)
  const all = analytics?.metrics.find((m) => m.class === 'all')
  if (!all) return null
  const defects = analytics.outcomes.reduce((sum, o) => sum + o.total, 0)
  const testImages = dataset?.images?.test

  return (
    <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-[repeat(4,1fr)_1.3fr]">
      <Tile label="mAP50" value={all.map50.toFixed(3)} note="overall detection score" />
      <Tile label="Precision" value={all.precision.toFixed(3)} note="detections that were real" />
      <Tile label="Recall" value={all.recall.toFixed(3)} note="real defects found" />
      <Tile
        label="Test set"
        value={testImages ?? '-'}
        note={`unseen images · ${defects} defects`}
      />
      <Link to="/analytics" className="col-span-2 flex flex-col justify-center rounded-xl border border-[#8d8d8d] lg:col-span-1 bg-[#8d8d8d] px-[18px] py-4 text-white hover:bg-[#7d7d7d]">
        <b className="text-[14.5px]">See how the model performs →</b>
        <small className="mt-1 text-xs text-white">Per-class results, cut-off, training and dataset</small>
      </Link>
    </div>
  )
}

function Tile({ label, value, note }) {
  return (
    <div className="rounded-xl border border-line bg-white px-[18px] py-4">
      <div className="h normal-case tracking-[0.2px]">{label}</div>
      <div className="mb-0.5 mt-1.5 font-mono text-2xl font-semibold">{value}</div>
      <small className="text-xs text-mute">{note}</small>
    </div>
  )
}
