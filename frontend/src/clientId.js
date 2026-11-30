// An anonymous id for this browser. The server uses it to show each visitor only their own chats.
// It is not a login: anyone who learns the id could see those chats, so it stays out of the URL.
const KEY = 'surface-defects-client-id'
let fallbackId = null // used when localStorage is blocked (e.g. some private windows)

export function getClientId() {
  try {
    let id = localStorage.getItem(KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(KEY, id)
    }
    return id
  } catch {
    fallbackId ??= crypto.randomUUID()
    return fallbackId
  }
}
