import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import ConversationList from '../components/ConversationList'
import ConversationView from '../components/ConversationView'

// Page 2 (Ask AI): chat with Claude about an image's detections (or about the model in general).
// Routes: /chat = a new chat, /chat/<id> = a saved chat (reloading the page keeps it).
export default function ChatPage() {
  const { conversationId } = useParams()
  const navigate = useNavigate()
  const [listVersion, setListVersion] = useState(0) // bump = the sidebar reloads its list
  const [newChatCount, setNewChatCount] = useState(0) // bump = start a fresh empty chat
  const [createdId, setCreatedId] = useState(null) // the chat this page created in this visit
  const [historyOpen, setHistoryOpen] = useState(false) // sidebar toggle on small screens

  // A chat created on this page keeps its view (and the picked image) when the address changes
  // from /chat to /chat/<id>. Any other chat gets its own view, loaded from the server.
  const ownNewChat = !conversationId || conversationId === createdId
  const viewKey = ownNewChat ? `new-${newChatCount}` : conversationId

  const refreshList = () => setListVersion((v) => v + 1)

  const startNewChat = () => {
    setCreatedId(null)
    setNewChatCount((n) => n + 1)
    setHistoryOpen(false)
    navigate('/chat')
  }

  const openChat = (id) => {
    setHistoryOpen(false)
    if (id !== conversationId) navigate(`/chat/${id}`)
  }

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-white lg:grid lg:h-[calc(100vh-10.5rem)] lg:min-h-[560px] lg:grid-cols-[270px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]">
      <aside className="border-line lg:border-r lg:p-3.5">
        <button
          type="button"
          onClick={() => setHistoryOpen((open) => !open)}
          aria-expanded={historyOpen}
          className="w-full border-b border-line bg-white px-4 py-3 text-left text-sm font-medium lg:hidden"
        >
          Chat history {historyOpen ? '▴' : '▾'}
        </button>
        <div className={`${historyOpen ? 'block' : 'hidden lg:block'} max-lg:max-h-[24rem] max-lg:overflow-y-auto max-lg:border-b max-lg:border-line max-lg:p-3.5 lg:h-full`}>
          <ConversationList
            activeId={conversationId}
            version={listVersion}
            onNew={startNewChat}
            onOpen={openChat}
            onChanged={refreshList}
            onDeleted={(id) => {
              if (id === conversationId) startNewChat()
              refreshList()
            }}
          />
        </div>
      </aside>

      <ConversationView
        key={viewKey}
        initialId={conversationId}
        onCreated={(id) => {
          setCreatedId(id)
          navigate(`/chat/${id}`, { replace: true }) // replace: Back should not return to an empty chat
        }}
        onActivity={refreshList}
        onNewChat={startNewChat}
      />
    </div>
  )
}
