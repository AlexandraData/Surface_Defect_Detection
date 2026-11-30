import { useState } from 'react'
import { colorFor, displayName } from '../../classes'
import { ChartCard } from './chartKit'
import { OUTCOME_COLORS, fadeUnless, num } from './chartTheme'
import { byRecall, missesDominate, outcomeTotals } from './findings'

// The two per-class charts of the Model & data page. They are plain HTML rows (not Recharts): one row per
// class, in the class's own colour, in the same order in both charts (best recall first).

const ROW = 'grid grid-cols-[112px_1fr_40px] items-center gap-2.5 sm:grid-cols-[130px_1fr_44px]'

function ClassName({ name }) {
  return (
    <span className="flex items-center gap-2 text-[13px] text-ink">
      <span className="size-2 shrink-0 rounded-full" style={{ background: colorFor(name) }} />
      {displayName(name)}
    </span>
  )
}

function Axis({ labels }) {
  return (
    <div className={`${ROW} font-mono text-[11px] text-mute`} aria-hidden="true">
      <span />
      <div className="flex justify-between">
        {labels.map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
      <span />
    </div>
  )
}

// ---- recall per class (bar) with precision (marker) ------------------------------------------------------

// `dataset` is optional: it only adds "N boxes in dataset" to the hover readout.
export function RecallChart({ metrics, dataset, focus }) {
  const rows = byRecall(metrics)
  const [tip, setTip] = useState(null) // { x, y, row }
  const boxesOf = (cls) => (dataset?.counts?.[cls] ? Object.values(dataset.counts[cls]).reduce((a, b) => a + b, 0) : null)

  return (
    <ChartCard
      id="per-class"
      title="Recall per class"
      caption="Share of real defects the model finds, sorted from best to worst."
      legend={[
        { label: 'Recall (bar, in class colour)', color: '#9aa3ae' },
        { label: 'Precision (marker)', color: '#0f1419' },
      ]}
      table={{
        hint: 'Hover a bar for precision, recall and mAP50',
        columns: [
          { key: 'class', label: 'Class', format: (v) => displayName(v) },
          { key: 'precision', label: 'Precision', format: (v) => num(v) },
          { key: 'recall', label: 'Recall', format: (v) => num(v) },
          { key: 'map50', label: 'mAP50', format: (v) => num(v) },
          { key: 'map50_95', label: 'mAP50-95', format: (v) => num(v) },
        ],
        rows,
      }}
    >
      <div className="relative" onPointerLeave={() => setTip(null)}>
        {rows.map((r) => (
          <div
            key={r.class}
            data-testid="recall-row"
            role="img"
            aria-label={`${displayName(r.class)}: recall ${num(r.recall, 2)}, precision ${num(r.precision, 2)}`}
            className={`${ROW} h-[38px]`}
            style={{ opacity: fadeUnless(focus, r.class) }}
            onPointerMove={(e) => {
              const box = e.currentTarget.parentElement.getBoundingClientRect()
              setTip({ x: e.clientX - box.left, y: e.clientY - box.top, row: r })
            }}
          >
            <ClassName name={r.class} />
            <span className="relative h-3.5">
              <span className="absolute inset-x-0 inset-y-1 rounded-[3px] bg-[#f0f1f3]" />
              <span
                data-testid="recall-bar"
                className="absolute left-0 top-0.5 h-2.5 rounded-r-[4px]"
                style={{ width: `${r.recall * 100}%`, background: colorFor(r.class) }}
              />
              <span
                data-testid="precision-mark"
                className="absolute -top-0.5 h-[18px] w-[3px] rounded-[1px] bg-ink shadow-[0_0_0_2px_#fff]"
                style={{ left: `calc(${r.precision * 100}% - 1.5px)` }}
              />
            </span>
            <span className="text-right font-mono text-[12.5px] font-semibold">{num(r.recall, 2)}</span>
          </div>
        ))}
        <Axis labels={['0', '0.25', '0.50', '0.75', '1.0']} />
        {tip && (
          <div
            data-testid="recall-tip"
            className="pointer-events-none absolute z-10 rounded-lg bg-steel px-[11px] py-[9px] text-xs leading-[1.55] text-white shadow-[0_6px_20px_rgba(0,0,0,.18)]"
            style={{ left: Math.min(tip.x + 12, 9999), top: tip.y + 12 }}
          >
            <div className="mb-0.5 font-semibold">{displayName(tip.row.class)}</div>
            Recall <b className="font-mono">{num(tip.row.recall)}</b> · Precision <b className="font-mono">{num(tip.row.precision)}</b>
            <br />
            mAP50 <b className="font-mono">{num(tip.row.map50)}</b>
            {boxesOf(tip.row.class) != null && (
              <>
                {' '}
                · <b className="font-mono">{boxesOf(tip.row.class)}</b> boxes in dataset
              </>
            )}
          </div>
        )}
      </div>
    </ChartCard>
  )
}

// ---- what happened to each real defect (stacked bar) -----------------------------------------------------

const WRONG_MIN_WIDTH = 1.5 // a wrong-class sliver is kept visible, even when it is one in a hundred

export function OutcomesChart({ outcomes, metrics, cutoff, focus }) {
  const order = byRecall(metrics).map((m) => m.class) // same order as the recall chart
  const rows = order.map((cls) => outcomes.find((o) => o.class === cls)).filter(Boolean)
  const totals = outcomeTotals(outcomes)
  const verdict = missesDominate(totals) ? 'The problem is missed defects, not wrong classes.' : 'Missed defects and wrong classes both matter.'

  return (
    <ChartCard
      id="misses"
      title="What happened to each real defect"
      caption={`At cut-off ${cutoff}. ${verdict}`}
      legend={[
        { label: 'Found, right class', color: OUTCOME_COLORS.found },
        { label: 'Missed', color: OUTCOME_COLORS.missed },
        { label: `Wrong class (${totals.wrong})`, color: OUTCOME_COLORS.wrong },
      ]}
      table={{
        hint: 'Same class order as the left chart',
        columns: [
          { key: 'class', label: 'Class', format: (v) => displayName(v) },
          { key: 'total', label: 'Real defects' },
          { key: 'detected', label: 'Found, right class' },
          { key: 'missed', label: 'Missed' },
          { key: 'wrong', label: 'Found, wrong class' },
        ],
        rows,
      }}
    >
      <div>
        <div className="-mt-0.5 mb-0.5 text-right text-[11px] text-mute" aria-hidden="true">
          missed
        </div>
        {rows.map((o) => (
          <div
            key={o.class}
            data-testid="outcome-row"
            role="img"
            aria-label={`${displayName(o.class)}: ${o.detected} found with the right class, ${o.missed} missed, ${o.wrong} found with the wrong class, of ${o.total}`}
            className={`${ROW} h-[38px]`}
            style={{ opacity: fadeUnless(focus, o.class) }}
          >
            <ClassName name={o.class} />
            <span className="flex h-3.5 gap-0.5 overflow-hidden rounded-r-[4px]" data-testid="outcome-stack">
              <i data-part="found" className="block h-full" style={{ width: `${(o.detected / o.total) * 100}%`, background: OUTCOME_COLORS.found }} />
              {o.wrong > 0 && (
                <i data-part="wrong" className="block h-full" style={{ width: `${Math.max((o.wrong / o.total) * 100, WRONG_MIN_WIDTH)}%`, background: OUTCOME_COLORS.wrong }} />
              )}
              <i data-part="missed" className="block h-full flex-1" style={{ background: OUTCOME_COLORS.missed }} />
            </span>
            <span className="text-right font-mono text-[12.5px] font-semibold">{Math.round((o.missed / o.total) * 100)}%</span>
          </div>
        ))}
        <Axis labels={['0%', '25%', '50%', '75%', '100%']} />
      </div>
    </ChartCard>
  )
}
