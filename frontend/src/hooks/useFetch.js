import { useCallback, useEffect, useState } from 'react'

// Loads data once when the component appears. `load` must be a stable function (defined outside the component).
// Returns { data, error, loading, retry }: `retry()` loads again (for a "Try again" button).
export default function useFetch(load) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    load()
      .then((data) => {
        if (!cancelled) setState({ data, error: null, loading: false })
      })
      .catch((e) => {
        if (!cancelled) setState({ data: null, error: e.message, loading: false })
      })
    return () => {
      cancelled = true
    }
  }, [load, attempt])

  const retry = useCallback(() => {
    setState({ data: null, error: null, loading: true })
    setAttempt((n) => n + 1)
  }, [])

  return { ...state, retry }
}
