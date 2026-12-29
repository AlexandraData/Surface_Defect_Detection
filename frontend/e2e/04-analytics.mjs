// Model & data page: tab, section menu, findings, charts, numbers match the API, class focus, cut-off slider,
// hover, tables, phone layout. Free: no Claude calls, nothing written.
import path from 'node:path'
import { API, BASE, SHOTS_DIR, activeTab, appears, createChecker, launch, newSession, rememberClientId, testApiHeaders, unexpectedProblems, urlBecomes } from './helpers.mjs'

const { check, finish } = createChecker('Model & data page')
const model = await (await fetch(`${API}/analytics/model`, { headers: testApiHeaders() })).json() // what the page should show
const dataset = await (await fetch(`${API}/analytics/dataset`, { headers: testApiHeaders() })).json()
const all = model.metrics.find((m) => m.class === 'all')
const perClass = model.metrics.filter((m) => m.class !== 'all')
const crazing = model.thresholds.series.crazing
// The curve's confidence grid has values like 0.501, so (like the page) take the nearest point.
const at = (series, key, confidence) => {
  const nearest = series.confidence.reduce((best, c, i) => (Math.abs(c - confidence) < Math.abs(series.confidence[best] - confidence) ? i : best), 0)
  return series[key][nearest]
}

const browser = await launch()
const { page, problems } = await newSession(browser, { width: 1280, height: 900 })
const requested = []
page.on('request', (r) => requested.push(r.url()))

await page.goto(BASE)
await page.getByRole('navigation', { name: 'Pages' }).waitFor({ timeout: 15000 })
check('three tabs', (await page.locator('nav a').allInnerTexts()).join('|') === 'Inspect|Ask AI|Model & data')
check('the charts code is not downloaded until the tab is opened', !requested.some((u) => /AnalyticsPage|recharts/i.test(u)))

await page.getByRole('link', { name: 'Model & data' }).click()
check('the tab goes to /analytics', await urlBecomes(page, `${BASE}/analytics`))
check('the Model & data tab is active', await appears(activeTab(page, 'Model & data')))
// The headline appears at once; the charts only after their data has loaded, so wait for those.
await page.locator('ul[aria-label="Test results, all classes"]').waitFor({ timeout: 15000 })
await page.getByRole('heading', { name: 'Boxes per class' }).waitFor({ timeout: 15000 })
check('the charts code is downloaded when the tab is opened', requested.some((u) => /AnalyticsPage/i.test(u)))

// Headline and lead: worked out from the API
const defects = model.outcomes.reduce((n, o) => n + o.total, 0)
const lead = await page.locator('#overview p').innerText()
check('the lead gives the API test-image and defect counts', lead.includes(`${dataset.images.test} test images`) && lead.includes(`${defects} real defects`), lead)

// Key findings: expected text worked out here from the raw API data, independently of the page's code
const weakest = perClass.reduce((a, b) => (b.recall < a.recall ? b : a))
const strongest = perClass.reduce((a, b) => (b.recall > a.recall ? b : a))
const missed = model.outcomes.reduce((n, o) => n + o.missed, 0)
const wrong = model.outcomes.reduce((n, o) => n + o.wrong, 0)
const f1 = at(model.thresholds.series.all, 'f1', model.thresholds.default_cutoff)
const findings = await page.locator('ul[aria-label="Key findings"] li').allInnerTexts()
check('three findings', findings.length === 3)
check('finding 1 names the weakest class and its recall', findings[0].includes(`Only ${Math.round(weakest.recall * 100)}% of real ${weakest.class} is found`) && findings[0].toLowerCase().includes(strongest.class), findings[0].replace(/\n/g, ' '))
check('finding 2 has the API missed and wrong counts', findings[1].includes(`${missed} of ${defects} defects were missed`) && findings[1].includes(`only ${wrong} got the wrong class`), findings[1].replace(/\n/g, ' '))
check('finding 3 has the API F1 at the default cut-off and the best F1', findings[2].includes(`F1 is ${f1.toFixed(2)} at ${model.thresholds.default_cutoff}`) && findings[2].includes(model.thresholds.best_f1.all.f1.toFixed(2)), findings[2].replace(/\n/g, ' '))

// Headline numbers = the API's numbers, and the meter bars are drawn to scale
const tiles = await page.locator('ul[aria-label="Test results, all classes"] li').allInnerTexts()
check('four headline tiles', tiles.length === 4)
check('mAP50 tile equals the API value', tiles[0].includes(all.map50.toFixed(3)), tiles[0].replace(/\n/g, ' '))
check('recall tile equals the API value', tiles[3].includes(all.recall.toFixed(3)))
const meters = await page.evaluate(() =>
  [...document.querySelectorAll('ul[aria-label="Test results, all classes"] li')].map((li) => {
    const track = li.querySelector('div.relative').getBoundingClientRect()
    return li.querySelector('i').getBoundingClientRect().width / track.width
  }),
)
const expectedMeters = [all.map50, all.map50_95, all.precision, all.recall]
check('each meter bar is as long as its value (0 to 1)', meters.every((m, i) => Math.abs(m - expectedMeters[i]) < 0.01), meters.map((m) => m.toFixed(3)).join(', '))

// Every chart is there, with its table twin
const titles = await page.locator('section h3').allInnerTexts()
for (const expected of ['Recall per class', 'What happened to each real defect', 'Choosing the confidence cut-off', 'How training went', 'Boxes per class', 'How big the boxes are', 'Where the boxes are']) {
  check(`chart: ${expected}`, titles.includes(expected))
}
check('Recharts drew its charts (6: cut-off, 4 training panels, boxes per class)', (await page.locator('svg.recharts-surface').count()) === 6)
check('every chart has a data table', (await page.getByText('Show as table').count()) === 7)
await page.getByText('Show as table').first().click()
const rows = await page.locator('details[open] tbody tr').count()
check('a table opens with one row per class', rows === 6, `${rows} rows`)

// The recall rows must be DRAWN right, not just labelled right (a past bug drew counts on a percentage axis)
const recallRows = await page.evaluate(() =>
  [...document.querySelectorAll('[data-testid="recall-row"]')].map((row) => {
    const bar = row.querySelector('[data-testid="recall-bar"]')
    const track = bar.parentElement.getBoundingClientRect()
    const mark = row.querySelector('[data-testid="precision-mark"]').getBoundingClientRect()
    return {
      label: row.getAttribute('aria-label'),
      bar: bar.getBoundingClientRect().width / track.width,
      mark: (mark.left + mark.width / 2 - track.left) / track.width,
      color: getComputedStyle(bar).backgroundColor,
    }
  }),
)
const byRecall = [...perClass].sort((a, b) => b.recall - a.recall)
check('six recall rows, best recall first', recallRows.length === 6 && recallRows[0].label.startsWith('Scratches') && recallRows[5].label.startsWith('Crazing'), recallRows.map((r) => r.label.split(':')[0]).join(', '))
check('every bar is as long as the API recall', recallRows.every((r, i) => Math.abs(r.bar - byRecall[i].recall) < 0.01), recallRows.map((r) => r.bar.toFixed(2)).join(', '))
check('every precision marker sits at the API precision', recallRows.every((r, i) => Math.abs(r.mark - byRecall[i].precision) < 0.01), recallRows.map((r) => r.mark.toFixed(2)).join(', '))
check('the bars use the six different class colours', new Set(recallRows.map((r) => r.color)).size === 6)

// The outcome stacks: found + wrong + missed fill the same length for every class
const stacks = await page.evaluate(() =>
  [...document.querySelectorAll('[data-testid="outcome-row"]')].map((row) => {
    const parts = Object.fromEntries([...row.querySelectorAll('[data-part]')].map((i) => [i.dataset.part, i.getBoundingClientRect().width]))
    const total = row.querySelector('[data-testid="outcome-stack"]').getBoundingClientRect().width
    return { found: parts.found, wrong: parts.wrong ?? 0, missed: parts.missed, total }
  }),
)
check('six outcome rows; every stack is full length', stacks.length === 6 && stacks.every((s) => Math.abs(s.found + s.wrong + s.missed + (s.wrong ? 2 : 0) + 2 - s.total) < 3), stacks.map((s) => Math.round(s.total)).join(', '))
const crazingOutcome = model.outcomes.find((o) => o.class === 'crazing')
const crazingStack = stacks[5] // same order as the recall chart: crazing is last
check('the crazing bar shows the right share found (about 29%)', Math.abs(crazingStack.found / crazingStack.total - crazingOutcome.detected / crazingOutcome.total) < 0.02, `${(100 * crazingStack.found / crazingStack.total).toFixed(0)}%`)
const pitted = model.outcomes.find((o) => o.class === 'pitted_surface')
check('a wrong-class sliver is drawn for the class that has one (and only that class)', pitted.wrong > 0 && stacks.filter((s) => s.wrong > 0).length === model.outcomes.filter((o) => o.wrong > 0).length)
await page.screenshot({ path: path.join(SHOTS_DIR, '04_analytics_full.png'), fullPage: true })

// Section menu: links scroll to their card, and the card in view is marked
check('the section menu has the eight links', (await page.locator('nav[aria-label="Sections"] a').count()) === 8)
const gapAboveDataset = await page.evaluate(() => {
  const nav = document.querySelector('nav[aria-label="Sections"]')
  const training = [...nav.querySelectorAll('a')].find((a) => a.textContent === 'Training').getBoundingClientRect()
  const heading = [...nav.querySelectorAll('div')].find((d) => d.textContent === 'Dataset').getBoundingClientRect()
  return heading.top - training.bottom
})
check('the DATASET heading has a clear gap above it (it is not stuck to "Training")', gapAboveDataset >= 16, `${gapAboveDataset}px`)
check('Overview is marked at the top', (await page.locator('nav[aria-label="Sections"] a[aria-current]').innerText()) === 'Overview')
await page.getByRole('link', { name: 'Training' }).click()
await page.waitForFunction(() => document.getElementById('training').getBoundingClientRect().top < 200, null, { timeout: 5000 }).catch(() => {})
const trainingTop = await page.evaluate(() => document.getElementById('training').getBoundingClientRect().top)
check('clicking Training scrolls to the training card', trainingTop >= -5 && trainingTop < 300, `${Math.round(trainingTop)} px from the top`)
check('and marks Training as the current section', await appears(page.locator('nav[aria-label="Sections"] a[aria-current]', { hasText: 'Training' })))
check('the address did not change', page.url() === `${BASE}/analytics`)
await page.getByRole('link', { name: 'Overview' }).click()

// Threshold slider: the readout follows the API curve
await page.locator('#threshold-slider').fill('0.5')
const readout = await page.locator('ul[aria-label^="Results for all classes at confidence"] li div:first-child').allInnerTexts()
check('the slider readout shows the API precision at 0.50', readout[0] === at(model.thresholds.series.all, 'precision', 0.5).toFixed(2), readout.join(' / '))
check('and the API recall at 0.50', readout[1] === at(model.thresholds.series.all, 'recall', 0.5).toFixed(2))

// Class focus: switches the class-specific charts and fades the others
await page.getByRole('button', { name: 'Crazing', exact: true }).click()
check('the focus button shows it is pressed', (await page.getByRole('button', { name: 'Crazing', exact: true }).getAttribute('aria-pressed')) === 'true')
const opacities = await page.evaluate(() => [...document.querySelectorAll('[data-testid="recall-row"]')].map((r) => Number(r.style.opacity)))
check('the other classes fade in the recall chart, crazing stays', opacities.slice(0, 5).every((o) => o < 0.5) && opacities[5] === 1, opacities.join(', '))
await page.locator('#threshold-slider').fill('0.25')
const crazingReadout = await page.locator('ul[aria-label^="Results for crazing at confidence"] li div:first-child').allInnerTexts()
check('crazing recall at the default cut-off equals the API (about 0.29)', crazingReadout[1] === at(crazing, 'recall', 0.25).toFixed(2), crazingReadout.join(' / '))
check('the cut-off caption now talks about crazing', (await page.getByText(/For crazing, F1 peaks at/).count()) === 1)
check('the heatmap caption now talks about crazing', (await page.getByText(/boxes of crazing, counted in a 16 by 16 grid/).count()) === 1)
const crazingBoxes = Object.values(dataset.counts.crazing).reduce((a, b) => a + b, 0)
check('and counts exactly the crazing boxes from the API', (await page.getByText(new RegExp(`Centres of the ${crazingBoxes} boxes`)).count()) === 1)
await page.getByRole('button', { name: 'All classes' }).click()

// Hover readouts: a hand-drawn heatmap cell and a recall row
await page.locator('svg[aria-label^="Heatmap"] rect').nth(8 * 16 + 8).hover()
check('hovering a heatmap cell shows a readout', await appears(page.getByText(/box centres?$/).first()))
const row = page.locator('[data-testid="recall-row"]').nth(5) // crazing
await row.scrollIntoViewIfNeeded()
await row.hover()
const tip = page.locator('[data-testid="recall-tip"]')
await tip.waitFor({ timeout: 5000 })
const tipText = await tip.innerText()
check('hovering a bar names the class and shows the API recall, precision and mAP50', tipText.includes('Crazing') && [weakest.recall, weakest.precision, weakest.map50].every((v) => tipText.includes(v.toFixed(3))), tipText.replace(/\n/g, ' | '))
check('the readout also gives the class\'s box count from the dataset', tipText.includes(`${crazingBoxes} boxes in dataset`), tipText.replace(/\n/g, ' | '))

// Phone
await page.setViewportSize({ width: 390, height: 800 })
await page.waitForTimeout(500)
check('no sideways scroll at 390 px', !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)))
await page.screenshot({ path: path.join(SHOTS_DIR, '04_analytics_phone.png'), fullPage: true })

const unexpected = unexpectedProblems(problems)
check('no unexpected console errors or warnings', unexpected.length === 0, unexpected.join(' | '))
await rememberClientId(page)
await browser.close()
finish()
