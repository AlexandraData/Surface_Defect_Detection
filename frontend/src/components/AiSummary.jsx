import { useState } from 'react'
import { Link } from 'react-router'
import { summarize } from '../api'

const outline =
  'rounded-lg border border-line bg-white px-3.5 py-[9px] text-[13px] font-medium text-ink hover:bg-surface'

// "AI summary" card: Claude explains the detections currently shown.
// It runs only when the button is pressed (each run is a paid API call).
// `chatState`: handed to the chat page by "Ask a follow-up", so the chat opens with this image.
export default function AiSummary({ detections, conf, image, chatState }) {
  const [summary, setSummary] = useState(null)
  const [summarizedFor, setSummarizedFor] = useState(null) // which detections the text is about
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [copied, setCopied] = useState(false)

  // A fingerprint of what is on screen. If it changes after summarizing (the slider moved),
  // the old text no longer matches the detections list, so we say so.
  const current = JSON.stringify([conf, detections])
  const stale = summary !== null && summarizedFor !== current

  const run = async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await summarize({ detections, conf, width: image.width, height: image.height })
      setSummary(data.summary)
      setSummarizedFor(current)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summary)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setError('Could not copy. Select the text and copy it by hand.')
    }
  }

  return (
    <div className="rounded-xl border border-line bg-white px-[18px] py-4">
      <div className="flex items-center justify-between">
        <h2 className="h">AI summary</h2>
        <span className="rounded-full border border-line px-[9px] py-[3px] text-[11.5px] text-ink-2">Claude</span>
      </div>

      {summary && (
        <p className={`mb-3 mt-2 text-[13px] leading-relaxed ${stale ? 'text-slate-400' : 'text-ink-2'}`}>{summary}</p>
      )}
      {stale && <p className="mb-2 text-xs text-amber-700">The detections changed. Summarize again to update.</p>}
      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {(summary === null || stale || error) && (
          <button
            type="button"
            onClick={run}
            disabled={loading}
            className="flex items-center gap-2 rounded-lg bg-steel px-3.5 py-[9px] text-[13px] font-medium text-white hover:bg-steel-3 disabled:opacity-60"
          >
            {loading && <span className="spinner-sm" aria-hidden="true" />}
            {loading ? 'Asking Claude...' : summary === null ? 'Summarize with Claude' : 'Summarize again'}
          </button>
        )}
        {summary && !stale && (
          <>
            <Link to="/chat" state={chatState} className={outline}>
              Ask a follow-up
            </Link>
            <button type="button" onClick={copy} className={outline}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </>
        )}
      </div>

      <p className="mt-3 text-xs text-mute">
        Written by Claude from the detections above, not from the image itself. It can be wrong.
      </p>
    </div>
  )
}
