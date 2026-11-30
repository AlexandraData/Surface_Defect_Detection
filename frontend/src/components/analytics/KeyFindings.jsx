import { computeFindings } from './findings'

// How each kind of finding looks: tile colour, icon colour and icon.
const TONES = {
  bad: { bg: '#fdecec', fg: '#c62a2f', icon: <path d="M8 8l8 8M12 3a9 9 0 100 18 9 9 0 000-18z" /> },
  neutral: { bg: '#eef0f3', fg: '#3b4450', icon: <path d="M4 12h16M12 4v16" /> },
  warn: { bg: '#fff8e6', fg: '#b07d00', icon: <path d="M12 3l9 16H3zM12 10v4M12 17v.5" /> },
  good: { bg: '#e6f6ee', fg: '#1f8a57', icon: <path d="M5 12l5 5 9-10" /> },
}

// Three short findings above the numbers. The text is worked out from the API data in findings.js.
export default function KeyFindings({ model }) {
  return (
    <ul className="grid gap-3.5 md:grid-cols-3" aria-label="Key findings">
      {computeFindings(model).map((f) => {
        const tone = TONES[f.tone]
        return (
          <li key={f.key} className="grid grid-cols-[38px_1fr] gap-3 rounded-xl border border-line bg-white px-[18px] py-4">
            <span className="grid size-[38px] place-items-center rounded-[10px]" style={{ background: tone.bg }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={tone.fg} strokeWidth="2" aria-hidden="true">
                {tone.icon}
              </svg>
            </span>
            <div>
              <b className="block text-sm">{f.title}</b>
              <p className="mt-1 text-[12.5px] leading-normal text-ink-2">{f.text}</p>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
