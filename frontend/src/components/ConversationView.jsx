import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'
import { chat, getConversation } from '../api'
import { CHAT_CONF, colorFor } from '../classes'
import useImageDetection from '../hooks/useImageDetection'
import AttachmentCard from './chat/AttachmentCard'
import ChatPanel from './ChatPanel'
import ExampleStrip from './ExampleStrip'

// One conversation: the image (if any) sits with the first question, the chat fills the page. It is either a
// new chat (attach an image or not, then send a first message) or a saved one, loaded from the server.
// A new chat can start with an image from the Inspect page (its "Ask a follow-up" link passes it in the
// router state), already detected, so nothing is detected twice.
// The parent gives it a `key`, so another chat means a fresh instance.
//   initialId:  id of a saved chat to load, or undefined for a new chat
//   onCreated:  called with the id once a new chat has its first reply
//   onActivity: called after every reply (the sidebar list reorders)
export default function ConversationView({ initialId, onCreated, onActivity, onNewChat }) {
  const location = useLocation()
  const det = useImageDetection(location.state?.image) // image picked in this session (new chats only)
  const [startId] = useState(initialId) // which saved chat to load; fixed for this instance
  const [activeId, setActiveId] = useState(initialId) // set when a new chat gets created
  const [loading, setLoading] = useState(Boolean(initialId))
  const [loadError, setLoadError] = useState(null)
  const [saved, setSaved] = useState(null) // analysis of a saved chat (detections; no picture is stored)
  const [messages, setMessages] = useState([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!startId) return
    let cancelled = false
    getConversation(startId)
      .then((data) => {
        if (cancelled) return
        setMessages(data.messages)
        setSaved(data.analysis)
        setLoading(false)
      })
      .catch((e) => {
        if (cancelled) return
        setLoadError(e.message)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [startId])

  const send = async (text) => {
    const before = messages
    setError(null)
    setSending(true)
    setMessages([...before, { role: 'user', content: text }])
    try {
      const data = await chat({
        message: text,
        conversationId: activeId,
        analysisId: activeId ? null : det.result?.analysis_id,
      })
      setMessages((current) => [...current, { role: 'assistant', content: data.reply }])
      if (!activeId) {
        setActiveId(data.conversation_id)
        onCreated(data.conversation_id)
      }
      onActivity()
      return true
    } catch (e) {
      setMessages(before) // nothing was saved on the server, so nothing stays here either
      setError(e.message)
      return false
    } finally {
      setSending(false)
    }
  }

  if (loadError) {
    return (
      <div className="space-y-3 p-6">
        <p role="alert" className="text-sm text-red-800">
          {loadError}
        </p>
        <button
          type="button"
          onClick={onNewChat}
          className="rounded-lg bg-steel px-4 py-2 text-sm font-medium text-white hover:bg-steel-3"
        >
          Start a new chat
        </button>
      </div>
    )
  }

  const isNew = !activeId
  const started = !isNew || messages.length > 0
  const shown = det.result ? det.result.detections.filter((d) => d.confidence >= CHAT_CONF) : []
  const savedShown = saved ? saved.detections.filter((d) => d.confidence >= CHAT_CONF) : []
  const top = shown.reduce((best, d) => (best && best.confidence >= d.confidence ? best : d), null)
  const waiting = loading ? 'Loading chat...' : det.loading ? 'Analysing the image...' : null

  // The image card: this session's picture with its boxes, or (reloaded chat) a tile with the stored results.
  let attachmentCard = null
  if (det.imageUrl && det.result) {
    attachmentCard = <AttachmentCard imageUrl={det.imageUrl} fileName={det.fileName} image={det.result.image} detections={shown} />
  } else if (saved) {
    attachmentCard = <AttachmentCard imageUrl={null} fileName={null} image={saved} detections={savedShown} />
  }

  return (
    <ChatPanel
      messages={messages}
      sending={sending}
      error={error ?? (isNew ? det.error : null)}
      waiting={waiting}
      hasImage={Boolean(det.result || saved)}
      attachmentCard={attachmentCard}
      attach={{
        onFile: det.handleFile,
        disabledReason: started
          ? 'An image can only be attached when a chat starts. Start a new chat for another image.'
          : det.loading
            ? 'Analysing the image...'
            : null,
      }}
      chip={
        isNew && det.imageUrl && !started
          ? { name: det.fileName, color: top ? colorFor(top.class) : '#6b7480', onRemove: det.reset }
          : null
      }
      emptyExtra={
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[12.5px] text-mute">{det.imageUrl ? 'or try another example' : 'or try an example'}</span>
          <ExampleStrip onPick={det.handleExample} disabled={det.loading} selected={det.fileName} />
        </div>
      }
      onSend={send}
      onNewChat={onNewChat}
    />
  )
}
