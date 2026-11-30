// Ask AI screen, without spending anything: the replies of Claude are mocked, the detector and the
// database are real. Covers the sidebar (groups, counts), the hand-off from Inspect, the message layout,
// follow-up suggestions, the attach button and the phone layout. The paid test (02) covers real answers.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BASE, SHOTS_DIR, appears, createChecker, launch, newSession, rememberClientId, unexpectedProblems, urlBecomes } from './helpers.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const { check, finish } = createChecker('Ask AI screen (Claude replies mocked)')
const browser = await launch()
const { page, problems } = await newSession(browser)
const attached = page.locator('img[alt="Attached steel surface"]')

// --- sidebar: fake list with fixed times, so groups and counts can be checked exactly -------------------
const startToday = new Date()
startToday.setHours(0, 0, 0, 0)
const sideItems = [
  { id: 'aaaaaaaa-0000-4000-8000-000000000001', title: 'Is this crazing serious?', updated_at: new Date().toISOString(), has_image: true,
    detections: [{ class: 'crazing', confidence: 0.32 }, { class: 'crazing', confidence: 0.27 }, { class: 'crazing', confidence: 0.1 }] },
  { id: 'aaaaaaaa-0000-4000-8000-000000000002', title: 'Precision vs recall here', updated_at: new Date().toISOString(), has_image: false, detections: [] },
  { id: 'aaaaaaaa-0000-4000-8000-000000000003', title: 'Scratch on the left edge', updated_at: new Date(startToday - 3600e3).toISOString(), has_image: true,
    detections: [{ class: 'scratches', confidence: 0.7 }] },
  { id: 'aaaaaaaa-0000-4000-8000-000000000004', title: 'Old chat', updated_at: new Date(Date.now() - 5 * 86400e3).toISOString(), has_image: true,
    detections: [{ class: 'patches', confidence: 0.2 }] },
]
await page.route(/\/conversations$/, (r) => r.fulfill({ json: sideItems }))
await page.goto(`${BASE}/chat`)
await page.getByText('Scratch on the left edge').waitFor({ timeout: 15000 })
check('chats are grouped Today / Yesterday / Earlier', JSON.stringify(await page.locator('aside h3').allTextContents()) === JSON.stringify(['Today', 'Yesterday', 'Earlier']))
const details = await page.locator('aside ul li button small').allTextContents()
check('image chats count detections at the 0.25 cut-off (the 0.10 one is not counted)', details[0].startsWith('2 detections ·'), details[0])
check('a chat without an image says so', details[1].startsWith('no image ·'), details[1])
check('one detection is singular', details[2].startsWith('1 detection ·'), details[2])
check('zero is counted too', details[3].startsWith('0 detections ·'), details[3])
check('the privacy note is under the list', (await page.locator('aside').innerText()).includes('Don’t type personal information'))
await page.unroute(/\/conversations$/)

// --- hand-off from Inspect: same image, same analysis, no second detection ------------------------------
let analysisId = null
let predictCalls = 0
page.on('request', (r) => { if (r.url().includes('/predict')) predictCalls++ })
page.on('response', async (r) => { if (r.url().includes('/predict')) analysisId = (await r.json()).analysis_id })
await page.goto(BASE)
await page.getByRole('button', { name: /crazing/i }).first().click()
await page.getByText(/^Detections \(/).waitFor({ timeout: 30000 })
await page.route(/\/summarize$/, (r) => r.fulfill({ json: { summary: 'Two overlapping areas of fine cracking.' } }))
await page.getByRole('button', { name: 'Summarize with Claude' }).click()
await page.getByRole('link', { name: 'Ask a follow-up' }).click()
check('"Ask a follow-up" opens the chat', await urlBecomes(page, `${BASE}/chat`))
await attached.waitFor({ timeout: 10000 })
check('the picture came along and loads', await attached.evaluate((i) => i.complete && i.naturalWidth > 0))
check('file name is on the card and on the attach chip', (await page.getByText('crazing.jpg').count()) === 2)
check('the detector ran once, not again in the chat', predictCalls === 1, `${predictCalls}`)
const badge = await page.locator('main').innerText()
const shownCount = [...badge.matchAll(/×(\d+) · max/g)].reduce((n, m) => n + Number(m[1]), 0)
const boxCount = await page.locator('img[alt="Attached steel surface"] ~ span').count()
check('the card draws one box per detection it counts', shownCount > 0 && boxCount === shownCount, `${boxCount} vs ${shownCount}`)
const outside = await page.evaluate(() => {
  const img = document.querySelector('img[alt="Attached steel surface"]').getBoundingClientRect()
  return [...document.querySelectorAll('img[alt="Attached steel surface"] ~ span')].filter((b) => {
    const r = b.getBoundingClientRect()
    return r.left < img.left - 1 || r.top < img.top - 1 || r.right > img.right + 1 || r.bottom > img.bottom + 1
  }).length
})
check('every box on the card lies inside the picture', outside === 0)
check('the paperclip works before the first question', await page.getByRole('button', { name: 'Attach image' }).isEnabled())

// --- sending: mocked reply -------------------------------------------------------------------------------
const bodies = []
await page.route(/\/chat$/, (r) => {
  if (r.request().method() !== 'POST') return r.continue()
  bodies.push(r.request().postDataJSON())
  return r.fulfill({ json: { conversation_id: crypto.randomUUID(), title: 'x', reply: 'The model marked **two areas**.\n\n- point one\n- point two', model: 'mock' } })
})
await page.getByRole('button', { name: 'Where are the defects in this image?' }).click()
await page.locator('.chat-markdown').first().waitFor({ timeout: 15000 })
check('the chat is about the analysis made on Inspect', bodies[0]?.analysis_id === analysisId && Boolean(analysisId), `${bodies[0]?.analysis_id} vs ${analysisId}`)
const firstMessage = page.locator('[data-testid="user-message"]').first()
check('the image card sits inside the first question', (await firstMessage.locator('xpath=..').locator('img[alt="Attached steel surface"]').count()) === 1)
check('the answer has the AI avatar and Markdown works', (await page.getByText('AI', { exact: true }).count()) >= 1 && (await page.locator('.chat-markdown li').count()) === 2)
check('the answer lists what it is based on', (await page.getByText('Based on: detector output').count()) === 1 && (await page.getByText('Model metrics (test set)').count()) === 1)
check('follow-up suggestions appear, without the question already asked',
  (await page.getByRole('button', { name: 'How reliable is this result?' }).count()) === 1 && (await page.getByRole('button', { name: 'Where are the defects in this image?' }).count()) === 0)
check('the paperclip is disabled once the chat has started, with a reason', await page.getByRole('button', { name: 'Attach image' }).isDisabled())
check('the attach chip is gone (the image was sent)', (await page.getByRole('button', { name: 'Remove image' }).count()) === 0)
await page.getByRole('button', { name: 'How reliable is this result?' }).click()
await page.waitForFunction(() => document.querySelectorAll('.chat-markdown').length === 2)
check('a follow-up adds a second question without a second image card', (await attached.count()) === 1)
await page.screenshot({ path: path.join(SHOTS_DIR, '05_chat.png') })
await page.unroute(/\/chat$/)

// --- attach from the paperclip, remove with the cross ---------------------------------------------------
await page.goto(`${BASE}/chat`)
await page.getByRole('button', { name: 'Attach image' }).waitFor()
check('a new chat starts empty, without a card', (await attached.count()) === 0)
await page.locator('main input[type=file]').setInputFiles(path.resolve(here, '../public/examples/scratches.jpg'))
await attached.waitFor({ timeout: 30000 })
check('attaching shows the card and the chip', (await page.getByText('scratches.jpg').count()) === 2)
check('the card says what was found', (await page.locator('main').innerText()).includes('Scratches ×'))
await page.screenshot({ path: path.join(SHOTS_DIR, '05_chat_attached.png') })
await page.getByRole('button', { name: 'Remove image' }).click()
check('the cross removes the image again', await appears(page.getByText('No image attached.')) && (await attached.count()) === 0)

// --- phone ------------------------------------------------------------------------------------------------
await page.setViewportSize({ width: 390, height: 800 })
await page.goto(`${BASE}/chat`)
await page.getByRole('button', { name: 'Send' }).waitFor()
check('phone: no sideways scroll', !(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)))
check('phone: the message box is visible', await page.getByLabel('Your question').isVisible())
await page.screenshot({ path: path.join(SHOTS_DIR, '05_chat_phone.png'), fullPage: true })

const unexpected = unexpectedProblems(problems)
check('no unexpected console errors', unexpected.length === 0, unexpected.join(' | '))
await rememberClientId(page)
await browser.close()
finish()
