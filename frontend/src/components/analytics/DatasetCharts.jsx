import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { displayName } from '../../classes'
import { ChartCard, ChartTooltip } from './chartKit'
import { AXIS_LINE, AXIS_TICK, COLORS, SEQUENTIAL, fadeUnless } from './chartTheme'

// ---- a hover readout for the hand-drawn SVG charts (Recharts brings its own) ----------------------
// `children` is a function that receives show(event, title, rows) and hide().

function HoverArea({ className = '', children }) {
  const [tip, setTip] = useState(null) // { x, y, title, rows }
  const show = (event, title, rows) => {
    const rect = event.currentTarget.closest('[data-hover-area]').getBoundingClientRect() // the area the pointer is in
    setTip({ x: event.clientX - rect.left, y: event.clientY - rect.top, title, rows })
  }
  return (
    <div data-hover-area className={`relative ${className}`}>
      {children(show, () => setTip(null))}
      {tip && (
        <div className="pointer-events-none absolute z-10 rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-sm" style={{ left: tip.x + 12, top: tip.y + 12 }}>
          <div className="mb-1 font-medium text-ink">{tip.title}</div>
          {tip.rows.map((row) => (
            <div key={row.name} className="flex items-center gap-2 py-0.5">
              <span className="font-semibold tabular-nums text-ink">{row.value}</span>
              <span className="text-ink-2">{row.name}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ---- boxes per class and split -------------------------------------------------------------------

const SPLIT_SERIES = [
  { key: 'train', name: 'Training', color: COLORS.s1 },
  { key: 'valid', name: 'Validation', color: COLORS.s2 },
  { key: 'test', name: 'Test', color: COLORS.s3 },
]

export function ClassBalanceChart({ dataset, focus }) {
  const rows = dataset.classes
    .map((name) => ({ class: name, ...dataset.counts[name], total: Object.values(dataset.counts[name]).reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.total - a.total)
  const most = rows[0]
  const fewest = rows[rows.length - 1]
  const total = rows.reduce((t, r) => t + r.total, 0)
  const images = Object.values(dataset.images).reduce((a, b) => a + b, 0)
  return (
    <ChartCard
      id="dataset-classes"
      title="Boxes per class"
      caption={`${total.toLocaleString()} labelled boxes in ${images.toLocaleString()} images. ${displayName(most.class)} has the most (${most.total}), ${displayName(fewest.class)} the fewest (${fewest.total}, ${(fewest.total / most.total).toFixed(2)} times as many). A mild imbalance. ${dataset.multi_class_images} images contain more than one class.`}
      legend={SPLIT_SERIES.map((s) => ({ label: s.name, color: s.color }))}
      table={{
        columns: [
          { key: 'class', label: 'Class' },
          { key: 'train', label: 'Training' },
          { key: 'valid', label: 'Validation' },
          { key: 'test', label: 'Test' },
          { key: 'total', label: 'Total' },
        ],
        rows,
      }}
    >
      <ResponsiveContainer width="100%" height={rows.length * 44 + 36}>
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 44, bottom: 4, left: 0 }} barCategoryGap={10}>
          <CartesianGrid stroke={COLORS.grid} horizontal={false} />
          <XAxis type="number" tick={AXIS_TICK} tickLine={false} axisLine={AXIS_LINE} />
          <YAxis type="category" dataKey="class" width={112} tickFormatter={displayName} tick={AXIS_TICK} tickLine={false} axisLine={AXIS_LINE} />
          <Tooltip
            cursor={{ fill: COLORS.hover }}
            content={<ChartTooltip title={(label, payload) => `${displayName(label)}: ${payload[0].payload.total} boxes`} rows={(payload) => payload.map((p) => ({ color: p.fill, name: p.name, value: p.value }))} />}
          />
          {SPLIT_SERIES.map((s, i) => (
            // The 2px surface-coloured stroke is the gap between segments (not a border).
            <Bar key={s.key} dataKey={s.key} name={s.name} stackId="split" fill={s.color} stroke={COLORS.surface} strokeWidth={2} barSize={24} isAnimationActive={false}>
              {i === SPLIT_SERIES.length - 1 && (
                // The class total at the end of each bar: the one label that is worth printing.
                <LabelList
                  dataKey="test"
                  content={({ x, y, width, height, index }) => (
                    <text x={x + width + 8} y={y + height / 2} dy="0.35em" fill={COLORS.ink2} fontSize={12} fillOpacity={fadeUnless(focus, rows[index].class)}>
                      {rows[index].total}
                    </text>
                  )}
                />
              )}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    </ChartCard>
  )
}

// ---- how big the boxes are -----------------------------------------------------------------------

// The drawing is VIEW_WIDTH units wide and scales to its card, so a narrow drawing keeps the text readable on a phone.
const VIEW_WIDTH = 440
const RANGE = { left: 112, right: 416, rowHeight: 44, top: 8, axis: 28 }
const AREA_DOMAIN = [0.5, 100] // % of the image area, on a log scale (sizes span from about 1% to 99%)
const AREA_TICKS = [1, 2, 5, 10, 20, 50, 100]

function areaX(value) {
  const [lo, hi] = AREA_DOMAIN
  return RANGE.left + ((Math.log10(Math.max(value, lo)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * (RANGE.right - RANGE.left)
}

export function BoxSizeChart({ dataset, focus }) {
  const rows = dataset.classes
    .filter((name) => dataset.box_size[name])
    .map((name) => ({ class: name, ...dataset.box_size[name] }))
    .sort((a, b) => b.area_pct.median - a.area_pct.median)
  const biggest = rows[0]
  const smallest = rows[rows.length - 1]
  const height = RANGE.top + rows.length * RANGE.rowHeight + RANGE.axis
  return (
    <ChartCard
      id="dataset-sizes"
      title="How big the boxes are"
      caption={`Box area as a share of the image. ${displayName(biggest.class)} boxes are the largest (typically ${biggest.area_pct.median}% of the image), ${displayName(smallest.class)} the smallest (${smallest.area_pct.median}%). Size alone does not seem to explain which classes are hard to detect: compare with the recall chart above.`}
      table={{
        columns: [
          { key: 'class', label: 'Class' },
          { key: 'n', label: 'Boxes' },
          { key: 'p5', label: '5th percentile', format: (_, r) => `${r.area_pct.p5}%` },
          { key: 'q1', label: 'Lower quartile', format: (_, r) => `${r.area_pct.q1}%` },
          { key: 'median', label: 'Median', format: (_, r) => `${r.area_pct.median}%` },
          { key: 'q3', label: 'Upper quartile', format: (_, r) => `${r.area_pct.q3}%` },
          { key: 'p95', label: '95th percentile', format: (_, r) => `${r.area_pct.p95}%` },
        ],
        rows,
      }}
    >
      <HoverArea>
        {(show, hide) => (
          <svg viewBox={`0 0 ${VIEW_WIDTH} ${height}`} className="w-full" role="img" aria-label="Box area per class: bar for the middle half, line for the typical spread, white tick for the median">
            {AREA_TICKS.map((t) => (
              <g key={t}>
                <line x1={areaX(t)} x2={areaX(t)} y1={RANGE.top} y2={height - RANGE.axis} stroke={COLORS.grid} />
                <text x={areaX(t)} y={height - 8} textAnchor="middle" fill={COLORS.ink2} fontSize={12}>
                  {t}%
                </text>
              </g>
            ))}
            <line x1={RANGE.left} x2={RANGE.left} y1={RANGE.top} y2={height - RANGE.axis} stroke={COLORS.axis} />
            {rows.map((r, i) => {
              const cy = RANGE.top + i * RANGE.rowHeight + RANGE.rowHeight / 2
              const a = r.area_pct
              return (
                <g key={r.class} opacity={fadeUnless(focus, r.class)}>
                  <text x={RANGE.left - 10} y={cy} dy="0.35em" textAnchor="end" fill={COLORS.ink2} fontSize={12}>
                    {displayName(r.class)}
                  </text>
                  <line x1={areaX(a.p5)} x2={areaX(a.p95)} y1={cy} y2={cy} stroke={COLORS.muted} strokeWidth={2} strokeLinecap="round" />
                  <rect x={areaX(a.q1)} y={cy - 8} width={Math.max(areaX(a.q3) - areaX(a.q1), 2)} height={16} rx={4} fill={COLORS.s1} />
                  <line x1={areaX(a.median)} x2={areaX(a.median)} y1={cy - 8} y2={cy + 8} stroke={COLORS.surface} strokeWidth={2} />
                  {/* A larger invisible target than the mark itself, so the hover is easy to hit. */}
                  <rect
                    x={0}
                    y={cy - RANGE.rowHeight / 2}
                    width={VIEW_WIDTH}
                    height={RANGE.rowHeight}
                    fill="transparent"
                    onPointerMove={(e) =>
                      show(e, `${displayName(r.class)} (${r.n} boxes)`, [
                        { name: 'typical box (median)', value: `${a.median}%` },
                        { name: 'middle half', value: `${a.q1}% to ${a.q3}%` },
                        { name: 'all but the extreme 5%', value: `${a.p5}% to ${a.p95}%` },
                      ])
                    }
                    onPointerLeave={hide}
                  />
                </g>
              )
            })}
          </svg>
        )}
      </HoverArea>
      <p className="mt-2 text-xs text-mute">
        How to read it: the bar holds the middle half of the boxes, the white line is the typical box (the median), and the thin line covers all but the
        smallest and largest 5%. The scale is logarithmic.
      </p>
    </ChartCard>
  )
}

// ---- where the boxes are -------------------------------------------------------------------------

export function CentersHeatmap({ dataset, focus, className }) {
  const grid = focus === 'all' ? dataset.centers.all : dataset.centers.by_class[focus]
  const size = dataset.centers.grid
  const label = focus === 'all' ? 'all classes' : displayName(focus).toLowerCase()
  const total = grid.flat().reduce((a, b) => a + b, 0)
  const max = Math.max(...grid.flat(), 1)
  const quarter = size / 4
  const middle = grid.slice(quarter, size - quarter).reduce((sum, row) => sum + row.slice(quarter, size - quarter).reduce((a, b) => a + b, 0), 0)
  const cell = 26
  const color = (value) => SEQUENTIAL[Math.round((value / max) * (SEQUENTIAL.length - 1))]
  const pctRange = (index) => `${Math.round((100 * index) / size)}% to ${Math.round((100 * (index + 1)) / size)}%`
  return (
    <ChartCard
      id="dataset-positions"
      className={className}
      title="Where the boxes are"
      caption={`Centres of the ${total.toLocaleString()} boxes of ${label}, counted in a ${size} by ${size} grid over the image. ${Math.round((100 * middle) / total)}% of the centres lie in the middle quarter of the image (an even spread would give 25%).`}
      table={{
        columns: [{ key: 'row', label: 'Row \\ column' }, ...Array.from({ length: size }, (_, c) => ({ key: `c${c}`, label: String(c + 1) }))],
        rows: grid.map((row, r) => ({ row: r + 1, ...Object.fromEntries(row.map((v, c) => [`c${c}`, v])) })),
      }}
    >
      <HoverArea className="mx-auto max-w-md">
        {(show, hide) => (
          <>
            <svg viewBox={`0 0 ${size * cell} ${size * cell}`} className="w-full rounded-lg" role="img" aria-label={`Heatmap of box centres for ${label}`}>
              {grid.map((row, r) =>
                row.map((value, c) => (
                  <rect
                    key={`${r}-${c}`}
                    x={c * cell}
                    y={r * cell}
                    width={cell}
                    height={cell}
                    fill={color(value)}
                    stroke={COLORS.surface}
                    strokeWidth={1}
                    onPointerMove={(e) => show(e, `${value} box centre${value === 1 ? '' : 's'}`, [{ name: 'across', value: pctRange(c) }, { name: 'down', value: pctRange(r) }])}
                    onPointerLeave={hide}
                  />
                )),
              )}
            </svg>
            <div className="mt-2 flex items-center gap-2 text-xs text-ink-2" aria-hidden="true">
              <span>0</span>
              <div className="flex h-2.5 flex-1 overflow-hidden rounded-sm">
                {SEQUENTIAL.map((c) => (
                  <span key={c} className="h-full flex-1" style={{ background: c }} />
                ))}
              </div>
              <span>{max} per cell</span>
            </div>
          </>
        )}
      </HoverArea>
    </ChartCard>
  )
}
