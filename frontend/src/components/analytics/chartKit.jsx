// Shared components for the Analytics charts: a legend, a card with a data table underneath, and the hover
// tooltip. Every chart with 2+ series gets a legend, and a table twin so no value depends on hover or colour.
// (Colours and number formats are in chartTheme.js.)

export function Legend({ items }) {
  return (
    <ul className="mb-2 mt-3 flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-ink-2" aria-label="Legend">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span className="inline-block h-2 w-3.5 shrink-0 rounded-sm" style={{ background: item.color }} aria-hidden="true" />
          {item.label}
        </li>
      ))}
    </ul>
  )
}

// The accessible twin of a chart: the same numbers as a table. `hint` sits on the right of the same row.
export function DataTable({ columns, rows, hint }) {
  return (
    <details className="mt-3 border-t border-[#f0f1f3] pt-2.5 text-xs text-ink-2">
      <summary className="flex cursor-pointer select-none items-center justify-between gap-3">
        <span className="font-medium">▸ Show as table</span>
        {hint && <span className="text-right text-mute">{hint}</span>}
      </summary>
      <div className="mt-2 max-h-64 overflow-auto rounded-lg border border-line">
        <table className="w-full border-collapse text-left tabular-nums">
          <thead className="sticky top-0 bg-surface">
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className="px-2 py-1.5 font-medium">
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i} className="border-t border-[#f0f1f3]">
                {columns.map((c) => (
                  <td key={c.key} className="px-2 py-1">
                    {c.format ? c.format(row[c.key], row) : row[c.key]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

// A chart with its title, a one-line takeaway ("caption") and its data table. `id` is the anchor of the section menu.
export function ChartCard({ id, title, caption, legend, children, table, className = '' }) {
  return (
    <section id={id} className={`scroll-mt-4 rounded-xl border border-line bg-white px-5 py-[18px] ${className}`}>
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {caption && <p className="mt-1 text-[12.5px] leading-normal text-ink-2">{caption}</p>}
      {legend && <Legend items={legend} />}
      <div className={legend ? '' : 'mt-3'}>{children}</div>
      {table && <DataTable {...table} />}
    </section>
  )
}

// Hover readout of the Recharts charts: values lead (bold), names follow; a short line key per row.
// Text is always ink, never the series colour.
export function ChartTooltip({ active, payload, label, title, rows }) {
  if (!active || !payload?.length) return null
  const heading = title ? title(label, payload) : label
  const lines = rows ? rows(payload) : payload.map((p) => ({ color: p.color ?? p.fill, name: p.name, value: p.value }))
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2 text-xs shadow-sm">
      {heading != null && <div className="mb-1 font-medium text-ink">{heading}</div>}
      {lines.map((line) => (
        <div key={line.name} className="flex items-center gap-2 py-0.5">
          <span className="inline-block h-0.5 w-3 shrink-0 rounded" style={{ background: line.color }} aria-hidden="true" />
          <span className="font-semibold tabular-nums text-ink">{line.value}</span>
          <span className="text-ink-2">{line.name}</span>
        </div>
      ))}
    </div>
  )
}
