import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import { ALLOWED_TYPES } from '../classes'

const MAX_MESSAGES = 200 // same limit as the backend
const MAX_CHARS = 2000
const SUGGESTIONS_WITH_IMAGE = ['Where are the defects in this image?', 'How reliable is this result?', 'Which defect types does this model miss most?']
const SUGGESTIONS_NO_IMAGE = ['Which defect types is this model worst at?', 'What do precision and recall mean here?', 'What is crazing?']
const MORE_WITH_IMAGE = ['What should an inspector check?', 'What do precision and recall mean here?']
const MORE_NO_IMAGE = ['How is crazing different from scratches?', 'What should an inspector check?']

// Claude's answers are shown as Markdown, but never as anything that can load or run something:
// no images (a known way to leak data to another site), no clickable links (the text stays,
// the address is dropped) and no raw HTML. The model is also told not to write any of these.
const SAFE_MARKDOWN = {
  skipHtml: true,
  disallowedElements: ['img'],
  components: { a: ({ children }) => <span>{children}</span> },
}

const chipClass =
  'rounded-full border border-line bg-white px-3 py-1.5 text-left text-[12.5px] text-ink-2 hover:bg-surface disabled:opacity-60'

// The conversation: messages, suggestions and the message box. It only displays; the parent
// (ConversationView) owns the messages and talks to the server.
//   waiting: a text like "Loading chat..." while the chat cannot be used yet, or null
//   onSend(text): returns true when the message was sent (false puts the text back in the box)
//   attachmentCard: the image card, shown with the first question (or as a preview before it)
//   attach: { onFile, disabledReason } for the paperclip; disabledReason is a text when it cannot be used
//   chip: { name, color, onRemove } for the image attached to the next message, or null
//   emptyExtra: shown in an empty chat (the example images)
export default function ChatPanel({ messages, sending, error, waiting, hasImage, attachmentCard, attach, chip, emptyExtra, onSend, onNewChat }) {
  const [input, setInput] = useState('')
  const endRef = useRef(null)
  const fileInput = useRef(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' })
  }, [messages, sending])

  const full = messages.length >= MAX_MESSAGES

  const submit = async (text) => {
    const question = text.trim()
    if (!question || sending || waiting || full) return
    setInput('')
    const sent = await onSend(question)
    if (!sent) setInput(question) // take the question back so it can be edited and sent again
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit(input)
    }
  }

  const starters = hasImage ? SUGGESTIONS_WITH_IMAGE : SUGGESTIONS_NO_IMAGE
  // After an answer: suggestions that were not asked yet.
  const asked = new Set(messages.filter((m) => m.role === 'user').map((m) => m.content))
  const followUps = [...starters, ...(hasImage ? MORE_WITH_IMAGE : MORE_NO_IMAGE)].filter((s) => !asked.has(s)).slice(0, 3)
  const sources = hasImage ? ['Based on: detector output', 'Model metrics (test set)'] : ['Model metrics (test set)']
  const lastIsAnswer = messages.length > 0 && messages[messages.length - 1].role === 'assistant'
  const firstUser = messages.findIndex((m) => m.role === 'user')

  return (
    <div className="flex h-[32rem] min-h-0 min-w-0 flex-col lg:h-full">
      <div className="flex-1 overflow-y-auto" aria-live="polite">
        <div className="mx-auto flex w-full max-w-[780px] flex-col gap-5 px-4 py-6">
          {messages.length === 0 && (
            <div className="space-y-4">
              {attachmentCard}
              <p className="text-sm text-mute">
                {waiting ??
                  (hasImage
                    ? 'Ask about this image. Claude answers from the detector’s output, it does not see the picture.'
                    : 'No image attached. You can ask about the model in general, or attach an image with the paperclip.')}
              </p>
              {!waiting && (
                <div className="flex flex-wrap gap-2">
                  {starters.map((s) => (
                    <button key={s} type="button" onClick={() => submit(s)} disabled={sending} className={chipClass}>
                      {s}
                    </button>
                  ))}
                </div>
              )}
              {!waiting && emptyExtra}
            </div>
          )}

          {messages.map((m, i) =>
            m.role === 'user' ? (
              <div key={i} className="flex max-w-[520px] flex-col items-end gap-2 self-end">
                {i === firstUser && attachmentCard}
                <div
                  data-testid="user-message"
                  className="whitespace-pre-wrap rounded-[14px_14px_4px_14px] bg-steel px-[15px] py-[11px] text-sm leading-normal text-white"
                >
                  {m.content}
                </div>
              </div>
            ) : (
              <div key={i} className="grid grid-cols-[30px_minmax(0,1fr)] gap-3">
                <span className="grid size-[30px] place-items-center rounded-lg bg-[#eef0f3] text-xs font-bold text-ink-2">AI</span>
                <div>
                  <div className="chat-markdown text-sm leading-[1.6] text-ink">
                    <Markdown {...SAFE_MARKDOWN}>{m.content}</Markdown>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {sources.map((s) => (
                      <span key={s} className="rounded-md border border-line bg-white px-2 py-1 text-[11.5px] text-ink-2">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ),
          )}

          {sending && (
            <div className="grid grid-cols-[30px_minmax(0,1fr)] items-center gap-3 text-sm text-mute">
              <span className="grid size-[30px] place-items-center rounded-lg bg-[#eef0f3] text-xs font-bold text-ink-2">AI</span>
              <span className="flex items-center gap-2">
                <span className="spinner-sm !border-slate-300 !border-t-slate-600" aria-hidden="true" />
                Claude is thinking...
              </span>
            </div>
          )}

          {lastIsAnswer && !sending && followUps.length > 0 && !full && (
            <div className="flex flex-wrap gap-2 pl-[42px]">
              {followUps.map((s) => (
                <button key={s} type="button" onClick={() => submit(s)} className={chipClass}>
                  {s}
                </button>
              ))}
            </div>
          )}
          <div ref={endRef} />
        </div>
      </div>

      {error && (
        <p role="alert" className="mx-auto mb-2 w-full max-w-[780px] rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      <div className="mx-auto w-full max-w-[780px] px-4 pb-3">
        {full ? (
          <div className="flex items-center justify-between gap-3 rounded-[14px] border border-line p-3 text-sm text-ink-2">
            <span>This conversation reached its length limit.</span>
            <button
              type="button"
              onClick={onNewChat}
              className="rounded-lg border border-line bg-white px-3 py-1.5 font-medium hover:bg-surface"
            >
              New chat
            </button>
          </div>
        ) : (
          <div className="rounded-[14px] border border-[#d3d8de] bg-white py-3 pl-4 pr-3 shadow-[0_4px_18px_rgba(15,20,25,.06)]">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              maxLength={MAX_CHARS}
              rows={2}
              placeholder="Ask about this image or the model…"
              aria-label="Your question"
              className="block w-full resize-none bg-transparent pb-2 pt-1 text-sm placeholder:text-[#8a929c] focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInput}
                type="file"
                accept={ALLOWED_TYPES.join(',')}
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0]
                  if (picked) attach.onFile(picked)
                  e.target.value = '' // allow choosing the same file again
                }}
              />
              <button
                type="button"
                aria-label="Attach image"
                title={attach.disabledReason ?? 'Attach image'}
                disabled={Boolean(attach.disabledReason)}
                onClick={() => fileInput.current?.click()}
                className="grid size-[34px] place-items-center rounded-lg border border-line text-ink-2 hover:bg-surface disabled:opacity-40"
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M21 12.5l-8.5 8.5a5 5 0 01-7-7l9-9a3.3 3.3 0 014.7 4.7l-9 9a1.7 1.7 0 01-2.4-2.4l8.3-8.3" />
                </svg>
              </button>
              {chip && (
                <span className="inline-flex max-w-[16rem] items-center gap-[7px] rounded-full border border-line bg-white px-2.5 py-[5px] text-[12.5px] text-ink-2">
                  <span className="size-2 shrink-0 rounded-full" style={{ background: chip.color }} />
                  <span className="truncate">{chip.name}</span>
                  {chip.onRemove && (
                    <button type="button" aria-label="Remove image" onClick={chip.onRemove} className="text-mute hover:text-ink">
                      ✕
                    </button>
                  )}
                </span>
              )}
              <span className="ml-1.5 hidden text-[11.5px] text-mute sm:inline">Enter to send · Shift+Enter for new line</span>
              <button
                type="button"
                aria-label="Send"
                onClick={() => submit(input)}
                disabled={sending || Boolean(waiting) || !input.trim()}
                className="ml-auto grid size-9 place-items-center rounded-[9px] bg-steel hover:bg-steel-3 disabled:opacity-40"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" aria-hidden="true">
                  <path d="M12 19V5M5 12l7-7 7 7" />
                </svg>
              </button>
            </div>
          </div>
        )}
        <p className="mt-2.5 text-center text-[11.5px] text-[#5e6773]">
          Written by Claude from the detector&rsquo;s output, not the image itself. It can be wrong.
        </p>
      </div>
    </div>
  )
}
