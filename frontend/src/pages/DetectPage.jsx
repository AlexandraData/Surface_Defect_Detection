import { useRef, useState } from 'react'
import useImageDetection from '../hooks/useImageDetection'
import useFetch from '../hooks/useFetch'
import { getModelAnalytics } from '../api'
import { ALLOWED_TYPES, UNCERTAIN_BELOW, WEAK_RECALL } from '../classes'
import StartScreen from '../components/start/StartScreen'
import ExampleStrip from '../components/ExampleStrip'
import ConfidenceSlider from '../components/ConfidenceSlider'
import AiSummary from '../components/AiSummary'
import DetectionViewer from '../components/detect/DetectionViewer'
import ResultCard from '../components/detect/ResultCard'
import DetectionRows from '../components/detect/DetectionRows'
import WeakClassNote from '../components/detect/WeakClassNote'

// Page 1 (Inspect): upload an image, see the detections drawn on it, filter by confidence.
export default function DetectPage() {
  const { imageUrl, file, fileName, result, loading, error, handleFile, handleExample } = useImageDetection()
  const [conf, setConf] = useState(0.25) // slider value (filters on screen)
  const fileInput = useRef(null)
  // Per-class test results, only used for the "often missed" warning. If they fail to load, the warning is simply not shown.
  const { data: analytics } = useFetch(getModelAnalytics)

  const visible = result ? result.detections.filter((d) => d.confidence >= conf) : []
  const shownClasses = [...new Set(visible.map((d) => d.class))]

  return (
    <>
      {error && (
        <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {!imageUrl ? (
        <StartScreen onFile={handleFile} onPick={handleExample} disabled={loading} analytics={analytics} />
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={() => fileInput.current?.click()}
              className="flex items-center gap-2 rounded-lg bg-steel px-3.5 py-[9px] text-[13px] font-medium text-white hover:bg-steel-3 disabled:opacity-60"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true">
                <path d="M12 16V4M6 10l6-6 6 6M4 20h16" />
              </svg>
              Upload image
            </button>
            <input
              ref={fileInput}
              type="file"
              accept={ALLOWED_TYPES.join(',')}
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0]
                if (picked) handleFile(picked)
                e.target.value = '' // allow choosing the same file again
              }}
            />
            <span className="ml-2 text-[12.5px] text-mute">or try an example</span>
            <ExampleStrip onPick={handleExample} disabled={loading} selected={fileName} />
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
            {/* key: a new image gets a fresh viewer (view mode and zoom reset) */}
            <DetectionViewer
              key={imageUrl}
              imageUrl={imageUrl}
              fileName={fileName}
              image={result?.image}
              inferenceMs={result?.inference_ms}
              detections={visible}
              loading={loading}
              uncertainBelow={UNCERTAIN_BELOW}
            />

            <div className="flex flex-col gap-3.5">
              {result && (
                <>
                  <ResultCard detections={visible} totalFound={result.count} uncertainBelow={UNCERTAIN_BELOW} />
                  <div className="rounded-xl border border-line bg-white px-[18px] py-4">
                    <DetectionRows detections={visible} totalFound={result.count} image={result.image} cutoff={conf} />
                    <ConfidenceSlider value={conf} onChange={setConf} confidences={result.detections.map((d) => d.confidence)} />
                    <WeakClassNote metrics={analytics?.metrics} shownClasses={shownClasses} weakBelow={WEAK_RECALL} />
                  </div>
                  {/* key: a new image starts without the previous image's summary */}
                  <AiSummary
                    key={imageUrl}
                    detections={visible}
                    conf={conf}
                    image={result.image}
                    chatState={{ image: { file, result } }}
                  />
                </>
              )}
            </div>
          </div>
        </>
      )}
    </>
  )
}
