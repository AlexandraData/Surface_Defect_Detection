import { useEffect, useState } from 'react'
import { deleteConversation, listConversations, renameConversation } from '../api'
import { CHAT_CONF, colorFor } from '../classes'

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()

// "Today", "Yesterday" or "Earlier", by the chat's last activity in the visitor's own time zone.
function groupOf(iso) {
  const days = Math.round((startOfDay(new Date()) - startOfDay(new Date(iso))) / 86_400_000)
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : 'Earlier'
}

// Time for today's chats, a short date for older ones.
function whenOf(iso) {
  const d = new Date(iso)
  return groupOf(iso) === 'Today'
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString([], { day: 'numeric', month: 'short' })
}

// The tile in front of a chat: tinted with the colour of its most confident defect when it has an image
// (the picture itself is never stored), a speech bubble when it has none.
function Thumb({ item }) {
  const shown = item.detections.filter((d) => d.confidence >= CHAT_CONF)
  const top = shown.reduce((best, d) => (best && best.confidence >= d.confidence ? best : d), null)
  const tint = item.has_image ? (top ? colorFor(top.class) : '#6b7480') : null
  return (
    <span
      className="grid size-9 shrink-0 place-items-center rounded-[7px] bg-[#eef0f3]"
      style={tint ? { background: `${tint}26` } : undefined}
    >
      {item.has_image ? (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={tint} strokeWidth="2" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="2" />
          <circle cx="9" cy="10" r="1.6" />
          <path d="M21 16l-5-5-8 8" />
        </svg>
      ) : (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6b7480" strokeWidth="2" aria-hidden="true">
          <path d="M4 5h16v11H8l-4 4z" />
        </svg>
      )}
    </span>
  )
}

function detailsOf(item) {
  const when = whenOf(item.updated_at)
  if (!item.has_image) return `no image · ${when}`
  const n = item.detections.filter((d) => d.confidence >= CHAT_CONF).length
  return `${n} ${n === 1 ? 'detection' : 'detections'} · ${when}`
}

// The history sidebar: new chat button, the saved chats (newest activity first, grouped by day) and,
// for the open chat, rename and delete.
//   version: changes whenever the list may be out of date, which makes it reload
export default function ConversationList({ activeId, version, onNew, onOpen, onChanged, onDeleted }) {
  const [items, setItems] = useState(null) // null = loading
  const [error, setError] = useState(null)
  const [renaming, setRenaming] = useState(false)
  const [title, setTitle] = useState('')

  useEffect(() => {
    let cancelled = false
    listConversations()
      .then((data) => {
        if (cancelled) return
        setItems(data)
        setError(null)
      })
      .catch((e) => {
        if (!cancelled) setError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [version])

  const saveTitle = async (id) => {
    const next = title.trim()
    setRenaming(false)
    if (!next) return
    try {
      await renameConversation(id, next)
      onChanged()
    } catch (e) {
      setError(e.message)
    }
  }

  const remove = async (id) => {
    if (!window.confirm('Delete this chat? This cannot be undone.')) return
    try {
      await deleteConversation(id)
      onDeleted(id)
    } catch (e) {
      setError(e.message)
    }
  }

  const groups = []
  for (const c of items ?? []) {
    const name = groupOf(c.updated_at)
    const last = groups[groups.length - 1]
    if (last?.name === name) last.items.push(c)
    else groups.push({ name, items: [c] })
  }

  return (
    <div className="flex h-full flex-col gap-1">
      <button
        type="button"
        onClick={onNew}
        className="mb-1.5 flex items-center justify-center gap-2 rounded-lg bg-steel px-3.5 py-[9px] text-[13px] font-medium text-white hover:bg-steel-3"
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.4" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        New chat
      </button>

      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </p>
      )}
      {items === null && !error && <p className="px-3 text-xs text-mute">Loading...</p>}
      {items?.length === 0 && <p className="px-3 text-xs text-mute">No saved chats yet. Your conversations will appear here.</p>}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {groups.map((g) => (
          <section key={g.name}>
            <h3 className="mx-3 mb-1 mt-3.5 text-[11px] font-semibold uppercase tracking-[0.6px] text-[#5e6773]">{g.name}</h3>
            <ul className="space-y-0.5">
              {g.items.map((c) => {
                const active = c.id === activeId
                return (
                  <li key={c.id} className={`rounded-[9px] ${active ? 'bg-[#eef0f3]' : ''}`}>
                    {active && renaming ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault()
                          saveTitle(c.id)
                        }}
                        className="p-2"
                      >
                        <input
                          autoFocus
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          onKeyDown={(e) => e.key === 'Escape' && setRenaming(false)}
                          maxLength={80}
                          aria-label="Chat title"
                          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-sm focus:border-slate-500 focus:outline-none"
                        />
                        <div className="mt-1 flex gap-3 text-xs">
                          <button type="submit" className="font-medium text-ink underline">
                            Save
                          </button>
                          <button type="button" onClick={() => setRenaming(false)} className="text-mute underline">
                            Cancel
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onOpen(c.id)}
                          aria-current={active ? 'true' : undefined}
                          title={c.title}
                          className={`grid w-full grid-cols-[36px_minmax(0,1fr)] items-center gap-2.5 rounded-[9px] px-3 py-2.5 text-left ${active ? '' : 'hover:bg-surface'}`}
                        >
                          <Thumb item={c} />
                          <span className="min-w-0">
                            <b className="block truncate text-[13px] font-semibold">{c.title}</b>
                            <small className="text-[11.5px] text-mute">{detailsOf(c)}</small>
                          </span>
                        </button>
                        {active && (
                          <div className="flex gap-3 px-3 pb-2 pl-[58px] text-xs text-mute">
                            <button
                              type="button"
                              onClick={() => {
                                setTitle(c.title)
                                setRenaming(true)
                              }}
                              className="underline hover:text-ink"
                            >
                              Rename
                            </button>
                            <button type="button" onClick={() => remove(c.id)} className="underline hover:text-red-700">
                              Delete
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>

      <p className="px-2 pt-3 text-[11.5px] leading-[1.45] text-[#5e6773]">
        Chats are kept on the server for 90 days. Don&rsquo;t type personal information.
      </p>
    </div>
  )
}
