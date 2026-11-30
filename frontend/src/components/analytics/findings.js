import { WEAK_RECALL, displayName } from '../../classes'
import { num } from './chartTheme'

const percent = (fraction) => `${Math.round(fraction * 100)}%`
const lower = (cls) => displayName(cls).toLowerCase()

// Mistakes of the kind "found, but the wrong class" are rare next to misses when misses are at least this many times more.
const MISS_DOMINATES = 5

// The classes (without the "all" row) from best to worst recall: the order of both per-class charts.
export const byRecall = (metrics) => metrics.filter((m) => m.class !== 'all').sort((a, b) => b.recall - a.recall)

// The point of a threshold curve closest to a confidence (the grid has values like 0.501).
export function nearestPoint(series, target) {
  let best = 0
  series.confidence.forEach((c, i) => {
    if (Math.abs(c - target) < Math.abs(series.confidence[best] - target)) best = i
  })
  return { confidence: series.confidence[best], precision: series.precision[best], recall: series.recall[best], f1: series.f1[best] }
}

// Totals over all classes: real defects, missed, found with the wrong class.
export function outcomeTotals(outcomes) {
  return outcomes.reduce(
    (t, o) => ({ all: t.all + o.total, missed: t.missed + o.missed, wrong: t.wrong + o.wrong }),
    { all: 0, missed: 0, wrong: 0 },
  )
}

// True when almost all errors are misses (not wrong classes). Used by the finding and by the chart's caption.
export const missesDominate = ({ missed, wrong }) => missed >= MISS_DOMINATES * wrong

// Three plain-language findings, worked out from the API data (nothing is typed in):
// the weakest class, misses versus wrong classes, and whether the default cut-off is a good one.
export function computeFindings(model) {
  const perClass = model.metrics.filter((m) => m.class !== 'all')
  const weakest = perClass.reduce((a, b) => (b.recall < a.recall ? b : a))
  const strongest = perClass.reduce((a, b) => (b.recall > a.recall ? b : a))
  const totals = outcomeTotals(model.outcomes)
  const { default_cutoff: cutoff, series, best_f1: bestF1 } = model.thresholds
  const atCutoff = nearestPoint(series.all, cutoff)
  const best = bestF1.all
  const goodCutoff = best.f1 - atCutoff.f1 <= 0.02

  return [
    {
      key: 'weakest',
      tone: weakest.recall < WEAK_RECALL ? 'bad' : 'neutral',
      title: weakest.recall < 0.5 ? `${displayName(weakest.class)} is mostly missed` : `${displayName(weakest.class)} is the weakest class`,
      text: `Only ${percent(weakest.recall)} of real ${lower(weakest.class)} is found. ${displayName(strongest.class)} is found ${percent(strongest.recall)} of the time.`,
    },
    {
      key: 'misses',
      tone: 'neutral',
      title: missesDominate(totals) ? "It misses, it doesn't confuse" : 'It misses, and it confuses classes',
      text: `${totals.missed} of ${totals.all} defects were missed, but ${totals.wrong === 0 ? 'none' : `only ${totals.wrong}`} got the wrong class.`,
    },
    {
      key: 'cutoff',
      tone: goodCutoff ? 'good' : 'warn',
      title: goodCutoff ? `${cutoff} is a good cut-off` : `${num(best.confidence, 2)} would balance better than ${cutoff}`,
      text: goodCutoff
        ? `F1 is ${num(atCutoff.f1, 2)} at ${cutoff}, close to the best possible ${num(best.f1, 2)} (at ${num(best.confidence, 2)}).`
        : `F1 is ${num(atCutoff.f1, 2)} at ${cutoff}; the best possible is ${num(best.f1, 2)} (at ${num(best.confidence, 2)}).`,
    },
  ]
}
