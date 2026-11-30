import { Component, Suspense, useEffect, useState } from 'react'

const SLOW_AFTER_MS = 10_000

function TryAgain({ children }) {
  return (
    <div role="alert" className="max-w-xl space-y-3 rounded-xl border border-line bg-white p-5">
      <p className="text-sm text-ink-2">{children}</p>
      {/* A reload: a browser remembers a failed or stuck module download, so asking again in place would not help. */}
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-lg bg-steel px-3.5 py-[9px] text-[13px] font-medium text-white hover:bg-steel-3"
      >
        Try again
      </button>
    </div>
  )
}

// Shown while the page's code downloads. If that takes too long it says so and offers a retry,
// instead of showing "Loading..." forever.
function Loading({ what }) {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), SLOW_AFTER_MS)
    return () => clearTimeout(t)
  }, [])
  if (slow) return <TryAgain>Loading the {what} is taking longer than expected. The connection may be down.</TryAgain>
  return <p className="text-sm text-mute">Loading {what}...</p>
}

// Catches a failed download of the page's code (otherwise React removes the whole app and the screen goes blank).
class FailedDownload extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed) return <TryAgain>The {this.props.what} could not be loaded. Check the connection and try again.</TryAgain>
    return this.props.children
  }
}

// Wraps a lazy-loaded page: a loading text, a "taking long" notice, and an error with a retry button.
export default function LazyPage({ what, children }) {
  return (
    <FailedDownload what={what}>
      <Suspense fallback={<Loading what={what} />}>{children}</Suspense>
    </FailedDownload>
  )
}
