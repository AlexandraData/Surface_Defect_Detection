// Model & data page when things go wrong: the API refuses, the API never answers, the charts code cannot be
// downloaded, the charts code hangs. Each must end in a clear message with a way to try again, never in a blank
// page or a "Loading..." that never ends. Free: every failure is simulated in the browser.
import { BASE, createChecker, launch, newSession, rememberClientId, unexpectedProblems } from './helpers.mjs'

const { check, finish } = createChecker('Model & data page, failures')
const browser = await launch()
const API_CALLS = /\/analytics\/(model|dataset)$/ // the API only (the page's own source files also live under .../analytics/)
const CHUNK = /AnalyticsPage/
const expectedNoise = /ERR_|Failed to load|Failed to fetch|dynamically imported module|status of/

// 1. The API refuses the connection
{
  const { page, problems } = await newSession(browser)
  await page.route(API_CALLS, (r) => r.abort('connectionrefused'))
  await page.goto(`${BASE}/analytics`)
  await page.getByRole('button', { name: 'Try again' }).first().waitFor({ timeout: 15000 })
  check('API refused: the page still shows its headline and menu', (await page.getByRole('heading', { name: 'How good is the model?' }).count()) === 1 && (await page.locator('nav[aria-label="Sections"]').count()) === 1)
  check('API refused: both parts say it, each with its own Try again', (await page.getByRole('alert').filter({ hasText: 'Cannot reach the API' }).count()) === 2 && (await page.getByRole('button', { name: 'Try again' }).count()) === 2)
  await page.unroute(API_CALLS) // the API is back
  await page.getByRole('button', { name: 'Try again' }).first().click()
  await page.locator('ul[aria-label="Test results, all classes"]').waitFor({ timeout: 15000 })
  check('API refused: Try again loads the model part', (await page.locator('[data-testid="recall-row"]').count()) === 6)
  check('API refused: the dataset part still shows its message until retried', (await page.getByRole('alert').filter({ hasText: 'Cannot reach the API' }).count()) === 1)
  await page.getByRole('button', { name: 'Try again' }).click()
  await page.getByRole('heading', { name: 'Boxes per class' }).waitFor({ timeout: 15000 })
  check('API refused: and then the dataset part loads too', (await page.getByRole('alert').count()) === 0)
  check('API refused: no unexpected console errors', unexpectedProblems(problems, expectedNoise).length === 0, unexpectedProblems(problems, expectedNoise).join(' | '))
  await rememberClientId(page)
  await page.close()
}

// 2. The API never answers: it must give up instead of waiting forever
{
  const { page } = await newSession(browser)
  await page.route(API_CALLS, () => {}) // never answered
  await page.goto(`${BASE}/analytics`)
  check('API silent: shows "Loading" at first', await page.getByText('Loading model results...').waitFor({ timeout: 5000 }).then(() => true, () => false))
  await page.getByText('The API did not answer in time.').first().waitFor({ timeout: 25000 })
  check('API silent: gives up with a message and a Try again button', (await page.getByRole('button', { name: 'Try again' }).count()) >= 1)
  await page.close()
}

// 3. The charts code cannot be downloaded: used to blank the whole app
{
  const { page, problems } = await newSession(browser)
  await page.route(CHUNK, (r) => r.abort('connectionrefused'))
  await page.goto(BASE)
  await page.getByRole('navigation', { name: 'Pages' }).waitFor({ timeout: 15000 })
  await page.getByRole('link', { name: 'Model & data' }).click()
  await page.getByRole('alert').filter({ hasText: 'could not be loaded' }).waitFor({ timeout: 15000 })
  check('charts code blocked: a message, and the header and tabs are still there (no blank page)', (await page.locator('header nav a').count()) === 3)
  check('charts code blocked: the other tabs still work', await (async () => {
    await page.getByRole('link', { name: 'Inspect' }).click()
    return (await page.getByText('Drop a steel surface image').count()) === 1
  })())
  await page.getByRole('link', { name: 'Model & data' }).click()
  await page.getByRole('button', { name: 'Try again' }).waitFor()
  await page.unroute(CHUNK) // the connection is back
  await page.getByRole('button', { name: 'Try again' }).click() // reloads the page
  await page.getByRole('heading', { name: 'How good is the model?' }).waitFor({ timeout: 20000 })
  check('charts code blocked: Try again, once the connection is back, shows the page', true)
  check('charts code blocked: no unexpected console errors', unexpectedProblems(problems, expectedNoise).length === 0, unexpectedProblems(problems, expectedNoise).join(' | '))
  await rememberClientId(page)
  await page.close()
}

// 4. The charts code hangs: used to say "Loading charts..." forever (the reported bug)
{
  const { page } = await newSession(browser)
  await page.route(CHUNK, () => {}) // never answered
  await page.goto(BASE)
  await page.getByRole('navigation', { name: 'Pages' }).waitFor({ timeout: 15000 })
  await page.getByRole('link', { name: 'Model & data' }).click()
  check('charts code stuck: shows "Loading charts..." at first', await page.getByText('Loading charts...').waitFor({ timeout: 3000 }).then(() => true, () => false))
  await page.getByText('taking longer than expected').waitFor({ timeout: 20000 })
  check('charts code stuck: after a while it says so and offers Try again', (await page.getByRole('button', { name: 'Try again' }).count()) === 1)
  await rememberClientId(page)
  await page.close()
}

await browser.close()
finish()
