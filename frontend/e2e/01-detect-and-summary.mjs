// Detection page, AI summary card, tabs and routes, phone layout.
// Uses the real backend. The summary is one small paid Claude call (skipped with E2E_SKIP_PAID=1).
import path from 'node:path'
import { API, BASE, SHOTS_DIR, activeTab, appears, createChecker, launch, newSession, rememberClientId, testApiHeaders, unexpectedProblems, urlBecomes } from './helpers.mjs'

const { check, finish } = createChecker('Detection page, AI summary, routes')
const skipPaid = process.env.E2E_SKIP_PAID === '1'
const browser = await launch()
const { page, problems } = await newSession(browser)

await page.goto(BASE)
await page.getByRole('navigation', { name: 'Pages' }).waitFor({ timeout: 15000 })
check('nav has all three pages', (await page.locator('nav a').allInnerTexts()).join('|') === 'Inspect|Ask AI|Model & data')
check('detection tab active at /', await appears(activeTab(page, 'Inspect')))
check('disclaimer footer is shown', (await page.locator('footer').innerText()).includes('t use either for real quality-inspection decisions'))
const sourceLink = page.locator('footer a')
check('the footer links to the source code (the AGPL asks a network service to offer it)', (await sourceLink.count()) === 1 && (await sourceLink.innerText()).trim() === 'Source code' && /^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(await sourceLink.getAttribute('href')) && (await sourceLink.getAttribute('rel')).includes('noopener'), await sourceLink.getAttribute('href'))
check('the footer sentence ends with the link text, without the license name', (await page.locator('footer').innerText()).trim().endsWith('decisions. Source code'))
check('the header has no status chip', (await page.locator('header').innerText()).includes('Model ready') === false && (await page.locator('header .status-dot').count()) === 0)
check('the active tab is underlined with a 4 px line', (await activeTab(page, 'Inspect').evaluate((el) => getComputedStyle(el).borderBottomWidth)) === '4px')
check('the card at the bottom right is light grey (#8d8d8d)', (await page.getByRole('link', { name: /See how the model performs/ }).evaluate((el) => getComputedStyle(el).backgroundColor)) === 'rgb(141, 141, 141)')

// Start screen: every number on it must equal what the API says
const model = await (await fetch(`${API}/analytics/model`, { headers: testApiHeaders() })).json()
const dataset = await (await fetch(`${API}/analytics/dataset`, { headers: testApiHeaders() })).json()
const all = model.metrics.find((m) => m.class === 'all')
const tiles = page.locator('main button[aria-label$=" example"]')
await tiles.first().waitFor()
check('six example tiles', (await tiles.count()) === 6)
const tags = await page.evaluate(() =>
  [...document.querySelectorAll('main button[title], main button span[title]')].map((e) => e.textContent.trim()),
)
const expectedTags = model.metrics.filter((m) => m.class !== 'all').map((m) => `${Math.round(m.recall * 100)}%`)
check('each tile tag is that class\'s recall from the API', JSON.stringify(tags) === JSON.stringify(expectedTags), `${tags} vs ${expectedTags}`)
const startText = await page.locator('main').innerText()
check('mAP50, precision and recall tiles equal the API', [all.map50, all.precision, all.recall].every((v) => startText.includes(v.toFixed(3))))
const defects = model.outcomes.reduce((s, o) => s + o.total, 0)
check('test-set tile shows the API image and defect counts', startText.includes(String(dataset.images.test)) && startText.includes(`${defects} defects`))
check('"See how the model performs" links to /analytics', (await page.getByRole('link', { name: /See how the model performs/ }).getAttribute('href')) === '/analytics')
await page.screenshot({ path: path.join(SHOTS_DIR, '01_start.png'), fullPage: true })

// An example image: boxes, list, slider
await page.getByRole('button', { name: /crazing/i }).first().click()
await page.getByText(/^Detections \(/).waitFor({ timeout: 30000 })
await page.waitForTimeout(400)
check('AI summary card is there', (await page.getByText('AI summary').count()) === 1)
const boxes = page.locator('[data-testid="box"]')
const rows = page.locator('ul li')
const nBoxes = await boxes.count()
check('there is a box on the image for every row in the list', nBoxes > 0 && nBoxes === (await rows.count()))
// Geometry, not just text: every box must lie inside the picture.
const outside = await page.evaluate(() => {
  const img = document.querySelector('img[alt="Uploaded steel surface"]').getBoundingClientRect()
  return [...document.querySelectorAll('[data-testid="box"]')].filter((b) => {
    const r = b.getBoundingClientRect()
    return r.left < img.left - 1 || r.top < img.top - 1 || r.right > img.right + 1 || r.bottom > img.bottom + 1
  }).length
})
check('every box lies inside the image', outside === 0)
check('result card says how many defects', (await page.getByText(/^\d+ possible defects?: /).count()) === 1)
check('the "often missed" warning shows for crazing, with recall from the API', (await page.getByRole('note').innerText()).includes('of real crazing'))
await page.getByRole('button', { name: 'Original' }).click()
check('"Original" view hides the boxes', (await boxes.count()) === 0)
await page.getByRole('button', { name: 'Boxes + labels' }).click()
check('"Boxes + labels" brings them back', (await boxes.count()) === nBoxes)
await page.screenshot({ path: path.join(SHOTS_DIR, '01_detection.png') })

await page.locator('#conf').fill('0.9')
await page.waitForTimeout(300)
check('slider at 0.90 hides the weak detections', (await page.locator('ul li').count()) === 0)
await page.locator('#conf').fill('0.25')

// AI summary: real Claude (paid) unless skipped; then a mocked failure
if (!skipPaid) {
  await page.getByRole('button', { name: 'Summarize with Claude' }).click()
  check('spinner label while waiting', (await page.getByRole('button', { name: /Asking Claude/ }).count()) === 1)
  await page.locator('p.leading-relaxed').waitFor({ timeout: 60000 })
  check('a summary appears', (await page.locator('p.leading-relaxed').innerText()).length > 40)
  check('button hides after success', (await page.getByRole('button', { name: /Summarize/ }).count()) === 0)
  await page.locator('#conf').fill('0.9')
  await page.waitForTimeout(300)
  check('moving the slider marks the summary outdated', (await page.getByText(/detections changed/i).count()) === 1)
  check('"Summarize again" is offered', (await page.getByRole('button', { name: 'Summarize again' }).count()) === 1)
}

await page.goto(BASE)
await page.getByRole('button', { name: /scratches/i }).first().click()
await page.getByText(/^Detections \(/).waitFor({ timeout: 30000 })
await page.route('**/summarize', (r) =>
  r.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ detail: 'Hourly limit reached for AI summaries. Please try again in about 12 minutes.' }) }),
)
await page.getByRole('button', { name: 'Summarize with Claude' }).click()
await page.getByRole('alert').waitFor()
check('a rate-limit error is shown as a clear message', (await page.getByRole('alert').innerText()).includes('Please try again in about 12 minutes'))
check('the button comes back after an error', (await page.getByRole('button', { name: /Summarize/ }).count()) === 1)
await page.unroute('**/summarize')

// Routes
await page.getByRole('link', { name: 'Ask AI' }).click()
check('clicking Ask AI goes to /chat', await urlBecomes(page, `${BASE}/chat`))
check('Ask AI tab becomes active', await appears(activeTab(page, 'Ask AI')))
await page.goBack()
check('Back returns to /', await urlBecomes(page, `${BASE}/`))
await page.goto(`${BASE}/nonsense`)
await page.waitForURL(`${BASE}/`)
check('an unknown address redirects to /', true)

// Phone
await page.setViewportSize({ width: 390, height: 800 })
await page.goto(BASE)
await page.getByRole('navigation', { name: 'Pages' }).waitFor()
check('no sideways scroll at 390 px', !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)))
await page.screenshot({ path: path.join(SHOTS_DIR, '01_phone.png') })

const unexpected = unexpectedProblems(problems)
check('no unexpected console errors', unexpected.length === 0, unexpected.join(' | '))
// Record the browser id at the END: it is only created at the first request that needs it, so earlier it may not exist yet.
await page.goto(BASE)
check('the browser id was recorded for cleanup', Boolean(await rememberClientId(page)))
await browser.close()
finish()
