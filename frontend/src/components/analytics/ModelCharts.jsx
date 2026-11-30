import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { displayName } from '../../classes'
import { ChartCard, ChartTooltip, DataTable, Legend } from './chartKit'
import { AXIS_LINE, AXIS_TICK, COLORS, num } from './chartTheme'

// ---- headline numbers ----------------------------------------------------------------------------

export function KpiRow({ metrics }) {
  const all = metrics.find((m) => m.class === 'all')
  const tiles = [
    { label: 'mAP50', value: all.map50, hint: 'main score, 50% box overlap' },
    { label: 'mAP50-95', value: all.map50_95, hint: 'stricter overlap limits' },
    { label: 'Precision', value: all.precision, hint: 'detections that were real' },
    { label: 'Recall', value: all.recall, hint: 'real defects that were found' },
  ]
  return (
    <ul className="grid grid-cols-2 gap-3.5 lg:grid-cols-4" aria-label="Test results, all classes">
      {tiles.map((t) => (
        <li key={t.label} className="rounded-xl border border-line bg-white px-[18px] py-3.5">
          <div className="h normal-case tracking-[0.2px]">{t.label}</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold">{num(t.value)}</div>
          <small className="text-xs text-mute">{t.hint}</small>
          {/* A meter from 0 to 1: the value as a share of the full width. */}
          <div className="relative mt-2.5 h-1 rounded-sm bg-[#eef0f3]" aria-hidden="true">
            <i className="absolute inset-y-0 left-0 rounded-sm bg-steel" style={{ width: `${t.value * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  )
}

// ---- the confidence threshold --------------------------------------------------------------------

const THRESHOLD_SERIES = [
  { key: 'precision', name: 'Precision', color: COLORS.s1 },
  { key: 'recall', name: 'Recall', color: COLORS.s2 },
  { key: 'f1', name: 'F1 (balance of the two)', color: COLORS.s3 },
]
const TICKS_TENTHS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]
const ACTIVE_DOT = { r: 4, stroke: COLORS.surface, strokeWidth: 2 }

export function ThresholdChart({ thresholds, focus }) {
  const [conf, setConf] = useState(thresholds.default_cutoff)
  const key = focus === 'all' ? 'all' : focus
  const label = focus === 'all' ? 'all classes' : displayName(focus).toLowerCase()
  const s = thresholds.series[key]
  const data = s.confidence.map((c, i) => ({ confidence: c, precision: s.precision[i], recall: s.recall[i], f1: s.f1[i] }))
  const nearest = (target) => data.reduce((best, d) => (Math.abs(d.confidence - target) < Math.abs(best.confidence - target) ? d : best))
  const chosen = nearest(conf)
  const atDefault = nearest(thresholds.default_cutoff)
  const best = thresholds.best_f1[key]
  const gap = best.f1 - atDefault.f1
  const verdict = gap <= 0.02 ? `close to the best balance, so the default cut-off of ${thresholds.default_cutoff} is a good choice` : `${gap.toFixed(2)} below the best, so another cut-off would balance this class better`
  return (
    <ChartCard
      id="cutoff"
      title="Choosing the confidence cut-off"
      caption={`A higher cut-off keeps only confident detections (precision rises) but misses more real defects (recall falls). For ${label}, F1 peaks at ${num(best.confidence, 2)} (F1 ${num(best.f1, 2)}); at the default ${thresholds.default_cutoff} it is ${num(atDefault.f1, 2)}, ${verdict}.`}
      legend={THRESHOLD_SERIES.map((x) => ({ label: x.name, color: x.color }))}
      table={{
        columns: [
          { key: 'confidence', label: 'Confidence', format: (v) => num(v, 2) },
          { key: 'precision', label: 'Precision', format: (v) => num(v) },
          { key: 'recall', label: 'Recall', format: (v) => num(v) },
          { key: 'f1', label: 'F1', format: (v) => num(v) },
        ],
        rows: data.filter((_, i) => i % 5 === 0), // every 0.05
      }}
    >
      <ResponsiveContainer width="100%" height={300}>
        <LineChart data={data} margin={{ top: 24, right: 16, bottom: 4, left: 0 }}>
          <CartesianGrid stroke={COLORS.grid} vertical={false} />
          <XAxis type="number" dataKey="confidence" domain={[0, 1]} ticks={TICKS_TENTHS} tickFormatter={(v) => v.toFixed(1)} tick={AXIS_TICK} tickLine={false} axisLine={AXIS_LINE} />
          <YAxis domain={[0, 1]} ticks={[0, 0.25, 0.5, 0.75, 1]} tickFormatter={(v) => v.toFixed(2)} tick={AXIS_TICK} tickLine={false} axisLine={AXIS_LINE} width={40} />
          <Tooltip
            cursor={{ stroke: COLORS.axis }}
            content={<ChartTooltip title={(l) => `Confidence ${num(l, 2)}`} rows={(payload) => payload.map((p) => ({ color: p.stroke, name: p.name, value: num(p.value) }))} />}
          />
          <ReferenceLine x={thresholds.default_cutoff} stroke={COLORS.muted} label={{ value: `default ${thresholds.default_cutoff}`, position: 'top', fill: COLORS.ink2, fontSize: 11 }} />
          <ReferenceLine x={chosen.confidence} stroke={COLORS.ink} strokeWidth={2} />
          {THRESHOLD_SERIES.map((x) => (
            <Line key={x.key} type="monotone" dataKey={x.key} name={x.name} stroke={x.color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" dot={false} activeDot={ACTIVE_DOT} isAnimationActive={false} />
          ))}
          <ReferenceDot x={best.confidence} y={best.f1} r={5} fill={COLORS.s3} stroke={COLORS.surface} strokeWidth={2} label={{ value: `best F1 ${num(best.f1, 2)}`, position: 'top', fill: COLORS.ink2, fontSize: 11 }} />
        </LineChart>
      </ResponsiveContainer>
      <p className="mt-1 text-xs text-mute">
        At very high cut-offs almost nothing is detected, so the flat precision of 1.0 at the far right is not meaningful.
      </p>

      <div className="mt-3 rounded-lg bg-surface p-3">
        <label className="flex items-center gap-3 text-sm text-ink-2" htmlFor="threshold-slider">
          <span className="shrink-0 font-medium">Try a cut-off</span>
          <input
            id="threshold-slider"
            type="range"
            min="0"
            max="0.95"
            step="0.01"
            value={conf}
            onChange={(e) => setConf(Number(e.target.value))}
            aria-valuetext={`confidence ${num(conf, 2)}`}
            className="h-2 w-full cursor-pointer accent-steel"
          />
          <span className="w-10 shrink-0 text-right tabular-nums font-semibold text-ink">{num(conf, 2)}</span>
        </label>
        <ul className="mt-2 grid grid-cols-3 gap-2 text-center text-sm" aria-label={`Results for ${label} at confidence ${num(conf, 2)}`} aria-live="polite">
          {THRESHOLD_SERIES.map((x) => (
            <li key={x.key}>
              <div className="text-xl font-semibold tabular-nums text-ink">{num(chosen[x.key], 2)}</div>
              <div className="text-xs text-ink-2">{x.key === 'f1' ? 'F1' : x.name}</div>
            </li>
          ))}
        </ul>
      </div>
    </ChartCard>
  )
}

// ---- training history ----------------------------------------------------------------------------

const TRAINING_PANELS = [
  { title: 'Box loss (how well the boxes fit)', series: [{ key: 'train_box_loss', name: 'Training', color: COLORS.s1 }, { key: 'val_box_loss', name: 'Validation', color: COLORS.s2 }] },
  { title: 'Class loss (how well the classes are told apart)', series: [{ key: 'train_cls_loss', name: 'Training', color: COLORS.s1 }, { key: 'val_cls_loss', name: 'Validation', color: COLORS.s2 }] },
  { title: 'DFL loss (box edge precision)', series: [{ key: 'train_dfl_loss', name: 'Training', color: COLORS.s1 }, { key: 'val_dfl_loss', name: 'Validation', color: COLORS.s2 }] },
  { title: 'Accuracy on the validation images (higher is better)', series: [{ key: 'map50', name: 'mAP50', color: COLORS.s1 }, { key: 'map50_95', name: 'mAP50-95', color: COLORS.s2 }], accuracy: true },
]

export function TrainingCharts({ training, bestEpoch }) {
  const last = training[training.length - 1]
  const earlier = training[Math.max(0, training.length - 11)]
  const rise = last.map50_95 - earlier.map50_95
  const ending = rise > 0.002 ? `Validation mAP50-95 was still rising at the end (+${rise.toFixed(3)} over the last 10 epochs), so training longer might help a little.` : 'Validation mAP50-95 had flattened by the end.'
  const maxEpoch = last.epoch
  const ticks = [0, 25, 50, 75, 100].filter((t) => t <= maxEpoch)
  return (
    <ChartCard id="training" title="How training went" caption={`${training.length} epochs on the training images. The best epoch (the weights we kept) was ${bestEpoch}. ${ending}`}>
      <div className="grid gap-6 md:grid-cols-2">
        {TRAINING_PANELS.map((panel) => (
          <div key={panel.title}>
            <h4 className="mb-1 text-xs font-medium text-ink-2">{panel.title}</h4>
            <Legend items={panel.series.map((s) => ({ label: s.name, color: s.color }))} />
            <ResponsiveContainer width="100%" height={190}>
              <LineChart data={training} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
                <CartesianGrid stroke={COLORS.grid} vertical={false} />
                <XAxis type="number" dataKey="epoch" domain={[0, maxEpoch]} ticks={ticks} tick={AXIS_TICK} tickLine={false} axisLine={AXIS_LINE} />
                {/* Fixed round ticks for accuracy; two decimals for the losses (one decimal would round 1.95 to "1.9"). */}
                <YAxis
                  domain={panel.accuracy ? [0, 1] : ['auto', 'auto']}
                  ticks={panel.accuracy ? [0, 0.2, 0.4, 0.6, 0.8, 1] : undefined}
                  tickFormatter={(v) => Number(v).toFixed(panel.accuracy ? 1 : 2)}
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={AXIS_LINE}
                  width={40}
                />
                <Tooltip
                  cursor={{ stroke: COLORS.axis }}
                  content={<ChartTooltip title={(l) => `Epoch ${l}`} rows={(payload) => payload.map((p) => ({ color: p.stroke, name: p.name, value: num(p.value) }))} />}
                />
                <ReferenceLine x={bestEpoch} stroke={COLORS.muted} label={panel.accuracy ? { value: `best epoch ${bestEpoch}`, position: 'insideBottomRight', fill: COLORS.ink2, fontSize: 11, textAnchor: 'end', dx: -6 } : undefined} />
                {panel.series.map((s) => (
                  <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" dot={false} activeDot={ACTIVE_DOT} isAnimationActive={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        ))}
      </div>
      <DataTable
        columns={[
          { key: 'epoch', label: 'Epoch' },
          { key: 'train_box_loss', label: 'Train box loss', format: (v) => num(v) },
          { key: 'val_box_loss', label: 'Val box loss', format: (v) => num(v) },
          { key: 'train_cls_loss', label: 'Train class loss', format: (v) => num(v) },
          { key: 'val_cls_loss', label: 'Val class loss', format: (v) => num(v) },
          { key: 'train_dfl_loss', label: 'Train DFL loss', format: (v) => num(v) },
          { key: 'val_dfl_loss', label: 'Val DFL loss', format: (v) => num(v) },
          { key: 'map50', label: 'mAP50', format: (v) => num(v) },
          { key: 'map50_95', label: 'mAP50-95', format: (v) => num(v) },
        ]}
        rows={training.filter((r) => r.epoch % 5 === 0 || r.epoch === 1)}
      />
    </ChartCard>
  )
}
