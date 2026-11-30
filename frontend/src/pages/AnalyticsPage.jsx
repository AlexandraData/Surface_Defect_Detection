import { useState } from 'react'
import { getDatasetAnalytics, getModelAnalytics } from '../api'
import { CLASS_COLORS } from '../classes'
import useFetch from '../hooks/useFetch'
import ClassFilter from '../components/analytics/ClassFilter'
import { BoxSizeChart, CentersHeatmap, ClassBalanceChart } from '../components/analytics/DatasetCharts'
import KeyFindings from '../components/analytics/KeyFindings'
import { KpiRow, ThresholdChart, TrainingCharts } from '../components/analytics/ModelCharts'
import { OutcomesChart, RecallChart } from '../components/analytics/ClassRows'
import SectionMenu from '../components/analytics/SectionMenu'
import { outcomeTotals } from '../components/analytics/findings'

const CLASSES = Object.keys(CLASS_COLORS)

// The menu: each id is the id of a card (or of the top of the page) below.
const MENU = [
  {
    name: 'Model',
    items: [
      { id: 'overview', label: 'Overview' },
      { id: 'per-class', label: 'Per-class results' },
      { id: 'misses', label: 'What it misses' },
      { id: 'cutoff', label: 'Confidence cut-off' },
      { id: 'training', label: 'Training' },
    ],
  },
  {
    name: 'Dataset',
    items: [
      { id: 'dataset-classes', label: 'Boxes per class' },
      { id: 'dataset-sizes', label: 'Box sizes' },
      { id: 'dataset-positions', label: 'Box positions' },
    ],
  },
]

// What to show while a part of the page loads, and when it could not be loaded (with a way to try again).
function Status({ state, what }) {
  if (state.loading) return <p className="text-sm text-mute">Loading {what}...</p>
  if (state.error) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
        <span>{state.error}</span>
        <button
          type="button"
          onClick={state.retry}
          className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-[13px] font-medium text-red-800 hover:bg-red-100"
        >
          Try again
        </button>
      </div>
    )
  }
  return null
}

// Page 3 (Model & data): how well the model works, and what the dataset looks like. Aggregate numbers only.
export default function AnalyticsPage() {
  const model = useFetch(getModelAnalytics)
  const dataset = useFetch(getDatasetAnalytics)
  const [focus, setFocus] = useState('all')

  const testImages = dataset.data?.images?.test
  const defects = model.data ? outcomeTotals(model.data.outcomes).all : null

  return (
    <div className="gap-6 lg:grid lg:grid-cols-[230px_minmax(0,1fr)]">
      <aside className="mb-4 lg:sticky lg:top-4 lg:mb-0 lg:self-start">
        <SectionMenu groups={MENU} />
      </aside>

      <div className="min-w-0 space-y-3.5">
        <div id="overview" className="scroll-mt-4">
          <h2 className="text-[22px] font-bold tracking-[-0.2px]">How good is the model?</h2>
          <p className="mt-1 text-[13.5px] text-ink-2">
            Measured on {testImages ?? ''} test images the model never saw during training
            {defects != null && ` (${defects} real defects)`}. Every chart has a data table.
          </p>
        </div>

        <div className="py-2">
          <ClassFilter classes={CLASSES} value={focus} onChange={setFocus} />
        </div>

        <Status state={model} what="model results" />
        {model.data && (
          <>
            <KeyFindings model={model.data} />
            <KpiRow metrics={model.data.metrics} />
            <div className="grid gap-3.5 xl:grid-cols-2">
              <RecallChart metrics={model.data.metrics} dataset={dataset.data} focus={focus} />
              <OutcomesChart outcomes={model.data.outcomes} metrics={model.data.metrics} cutoff={model.data.thresholds.default_cutoff} focus={focus} />
            </div>
            <ThresholdChart thresholds={model.data.thresholds} focus={focus} />
            <TrainingCharts training={model.data.training} bestEpoch={model.data.best_epoch} />
          </>
        )}

        <section aria-labelledby="dataset-heading" className="space-y-3.5 pt-4">
          <div>
            <h2 id="dataset-heading" className="text-lg font-bold tracking-[-0.2px]">
              The dataset
            </h2>
            <p className="mt-1 text-[13.5px] text-ink-2">The NEU-DET steel surface images the model learned from.</p>
          </div>
          <Status state={dataset} what="dataset statistics" />
          {dataset.data && (
            <div className="grid gap-3.5 xl:grid-cols-2">
              <ClassBalanceChart dataset={dataset.data} focus={focus} />
              <BoxSizeChart dataset={dataset.data} focus={focus} />
              <CentersHeatmap dataset={dataset.data} focus={focus} className="xl:col-span-2" />
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
