import { getClientId } from './clientId'

// The only place that knows where the backend lives.
const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

// Reads an error message out of a failed response (the backend sends {"detail": "..."}).
async function errorMessage(res) {
  try {
    const data = await res.json()
    if (typeof data.detail === 'string') return data.detail
  } catch {
    // fall through to the default
  }
  return `Request failed (${res.status})`
}

// One place for: the address, the browser id header, JSON bodies and error messages.
// timeoutMs: give up after this long (a request that never answers would otherwise wait forever).
// Left off for calls that can be slow on purpose (Claude answers).
async function request(path, { method = 'GET', json, body, timeoutMs } = {}) {
  const headers = { 'X-Client-Id': getClientId() }
  if (json !== undefined) headers['Content-Type'] = 'application/json'

  let res
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: json !== undefined ? JSON.stringify(json) : body,
      signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    })
  } catch (e) {
    if (e?.name === 'TimeoutError') throw new Error('The API did not answer in time.')
    throw new Error('Cannot reach the API. Is the backend running on ' + API_URL + '?')
  }
  if (!res.ok) throw new Error(await errorMessage(res))
  return res.status === 204 ? null : res.json()
}

export async function getHealth() {
  const res = await fetch(`${API_URL}/health`)
  if (!res.ok) throw new Error('API not reachable')
  return res.json()
}

// Sends the image to the backend. We ask for a low threshold (0.05) once and let the
// slider filter on screen, so moving the slider never calls the server again.
// The response includes analysis_id: the saved result, which a chat can be attached to.
export function predict(file, conf = 0.05) {
  const body = new FormData()
  body.append('file', file)
  return request(`/predict?conf=${conf}`, { method: 'POST', body })
}

// Asks Claude to summarize a set of detections.
export function summarize({ detections, conf, width, height }) {
  return request('/summarize', { method: 'POST', json: { detections, conf, width, height } })
}

// Sends one message. Without conversationId a new conversation starts (optionally about an
// analysis). The server keeps the history, so only the new message travels.
export function chat({ message, conversationId, analysisId }) {
  return request('/chat', {
    method: 'POST',
    json: { message, conversation_id: conversationId ?? null, analysis_id: analysisId ?? null },
  })
}

export const listConversations = () => request('/conversations')
export const getConversation = (id) => request(`/conversations/${id}`)
export const renameConversation = (id, title) => request(`/conversations/${id}`, { method: 'PATCH', json: { title } })
export const deleteConversation = (id) => request(`/conversations/${id}`, { method: 'DELETE' })

// Analytics page data: aggregate numbers about the model and the dataset (nothing about visitors).
const ANALYTICS_TIMEOUT_MS = 15_000
export const getModelAnalytics = () => request('/analytics/model', { timeoutMs: ANALYTICS_TIMEOUT_MS })
export const getDatasetAnalytics = () => request('/analytics/dataset', { timeoutMs: ANALYTICS_TIMEOUT_MS })
