import { useRef, useState } from 'react'
import { MAX_BYTES } from '../classes'

// Drag-and-drop area (also clickable) for choosing an image.
export default function Dropzone({ onFile, disabled }) {
  const inputRef = useRef(null)
  const [isOver, setIsOver] = useState(false)

  const handleDrop = (e) => {
    e.preventDefault()
    setIsOver(false)
    if (disabled) return
    const file = e.dataTransfer.files?.[0]
    if (file) onFile(file)
  }

  return (
    <div
      className={`dropzone flex min-h-72 cursor-pointer flex-col items-center justify-center gap-2.5 rounded-[14px] bg-white p-8 text-center ${isOver ? 'is-over' : ''}`}
      onClick={() => !disabled && inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault()
        setIsOver(true)
      }}
      onDragLeave={() => setIsOver(false)}
      onDrop={handleDrop}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') inputRef.current?.click()
      }}
    >
      <div className="mb-1 grid size-14 place-items-center rounded-[14px] bg-[#eef0f3]">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#3b4450" strokeWidth="1.8" aria-hidden="true">
          <path d="M12 16V4M6 10l6-6 6 6" />
          <path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" />
        </svg>
      </div>
      <p className="text-[19px] font-semibold">Drop a steel surface image</p>
      <p className="text-[13px] text-mute">
        or <u className="font-semibold text-ink">browse your files</u> · JPEG, PNG or BMP, up to{' '}
        {Math.round(MAX_BYTES / 1024 / 1024)} MB
      </p>
      <p className="mt-1.5 text-xs text-mute">Grayscale close-ups work best (the model was trained on NEU-DET steel images)</p>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/bmp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) onFile(file)
          e.target.value = '' // allow choosing the same file again
        }}
      />
    </div>
  )
}
