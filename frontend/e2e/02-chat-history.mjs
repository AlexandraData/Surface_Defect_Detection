// Saved chats: create, reload, continue, rename, delete, privacy between browsers, phone layout.
// Needs the real backend AND real Claude: about 5 small paid calls (skipped with E2E_SKIP_PAID=1).
import path from 'node:path'
import { BASE, SHOTS_DIR, activeTab, appears, createChecker, launch, newSession, rememberClientId, unexpectedProblems, urlBecomes } from './helpers.mjs'

const { check, finish } = createChecker('Saved chats (history sidebar)')
if (process.env.E2E_SKIP_PAID === '1') {
  console.log('SKIPPED (E2E_SKIP_PAID=1): this test needs real Claude answers')
  process.exit(0)
}

const browser = await launch()
const { page, problems } = await newSession(browser)
const replies = (p) => p.locator('.chat-markdown')
const userBubbles = (p) => p.locator('[data-testid="user-message"]')

await page.goto(`${BASE}/`)
await page.getByRole('navigation', { name: 'Pages' }).waitFor({ timeout: 15000 })
await page.getByRole('link', { name: 'Ask AI' }).click() // from "/" so that Back has somewhere to go
await page.getByText(/No saved chats yet/).waitFor()
await rememberClientId(page)
check('a new visitor sees an empty history', true)
check('the URL is /chat', page.url() === `${BASE}/chat`)

// A chat about an image
await page.getByRole('button', { name: 'Crazing example' }).click()
await page.getByText(/Ask about this image/).waitFor({ timeout: 30000 })
check('Send is disabled while the box is empty', await page.getByRole('button', { name: 'Send' }).isDisabled())
await page.getByRole('button', { name: 'Where are the defects in this image?' }).click()
check('"Claude is thinking" is shown while waiting', (await page.getByText('Claude is thinking...').count()) === 1)
await replies(page).first().waitFor({ timeout: 90000 })
await page.waitForURL(/\/chat\/[0-9a-f-]{36}$/)
const url1 = page.url()
const id1 = url1.split('/').pop()
check('the chat got its own address', true, url1)
check('the image card stays with the first question after the chat is created', (await page.locator('img[alt="Attached steel surface"]').count()) === 1)
check('the sidebar lists the chat', (await page.locator('aside ul li').count()) === 1)
check('the title is the first question', (await page.locator('aside ul li button').first().innerText()).startsWith('Where are the defects'))
check('the Ask AI tab stays active on /chat/<id>', await appears(activeTab(page, 'Ask AI')))
check('the image cannot be swapped once the chat exists (attach is disabled)', await page.getByRole('button', { name: 'Attach image' }).isDisabled())
check('Rename and Delete are offered for the open chat', (await page.getByRole('button', { name: 'Rename' }).count()) === 1)

await page.goBack()
check('Back leaves the chat page instead of landing on an empty chat', await urlBecomes(page, `${BASE}/`), page.url())
await page.goForward()
await replies(page).first().waitFor({ timeout: 30000 })
check('Forward reloads the saved chat', (await replies(page).count()) === 1)

// Follow-up: the server keeps the history
await page.getByLabel('Your question').fill('What was my first question?')
await page.getByLabel('Your question').press('Enter')
await page.waitForFunction(() => document.querySelectorAll('.chat-markdown').length === 2, null, { timeout: 90000 })
const second = await replies(page).nth(1).innerText()
check('the follow-up shows Claude remembers the first question', /defects/i.test(second), second.slice(0, 80))

// Reload keeps everything
await page.reload()
await replies(page).first().waitFor({ timeout: 30000 })
check('a reload keeps the address', page.url() === url1)
check('a reload restores the whole conversation', (await replies(page).count()) === 2 && (await userBubbles(page).count()) === 2)
check('a reloaded chat explains that the picture is not stored', (await page.getByText(/picture itself is not stored/).count()) === 1)
check('a reloaded chat still shows its detections', (await page.getByText(/Crazing ×\d+ · max \d+%/).count()) === 1)
check('a reloaded chat has no picture', (await page.locator('img[alt="Attached steel surface"]').count()) === 0)
await page.screenshot({ path: path.join(SHOTS_DIR, '02_reloaded_chat.png') })

// A second chat, without an image
await page.getByRole('button', { name: 'New chat' }).click()
check('New chat goes to /chat', await urlBecomes(page, `${BASE}/chat`))
check('the new chat is empty, and an image can be attached', (await replies(page).count()) === 0 && (await page.getByRole('button', { name: 'Attach image' }).isEnabled()))
await page.getByRole('button', { name: 'What is crazing?' }).click()
await replies(page).first().waitFor({ timeout: 90000 })
await page.waitForURL(/\/chat\/[0-9a-f-]{36}$/)
const id2 = page.url().split('/').pop()
check('a second chat was created', id2 !== id1)
await page.waitForFunction(() => document.querySelectorAll('aside ul li').length === 2)
check('the newest chat is first in the sidebar', (await page.locator('aside ul li button').first().innerText()).startsWith('What is crazing'))
check('a chat without an image has no card, and the sidebar says "no image"', (await page.locator('img[alt="Attached steel surface"]').count()) === 0 && (await page.locator('aside ul li button').first().innerText()).includes('no image'))

// Open the older chat from the sidebar, rename it, continue it
await page.locator('aside ul li button', { hasText: 'Where are the defects' }).click()
await page.waitForURL(new RegExp(id1))
await replies(page).first().waitFor({ timeout: 30000 })
check('the sidebar opens the older chat', (await replies(page).count()) === 2)
await page.getByRole('button', { name: 'Rename' }).click()
await page.getByLabel('Chat title').fill('Crazing check')
await page.getByLabel('Chat title').press('Enter')
await page.locator('aside ul li button', { hasText: 'Crazing check' }).waitFor()
check('renaming shows in the sidebar', true)
await page.getByLabel('Your question').fill('One last question: is crazing common in this dataset?')
await page.getByLabel('Your question').press('Enter')
await page.waitForFunction(() => document.querySelectorAll('.chat-markdown').length === 3, null, { timeout: 90000 })
await page.waitForFunction(() => document.querySelector('aside ul li button')?.textContent.startsWith('Crazing check'))
check('continuing an old chat moves it to the top', true)

// A failed send puts the question back (mocked server error)
await page.route('**/chat', (r) =>
  r.request().method() === 'POST'
    ? r.fulfill({ status: 502, contentType: 'application/json', body: JSON.stringify({ detail: "The Claude API rejected the server's API key." }) })
    : r.continue(),
)
await page.getByLabel('Your question').fill('Will this fail?')
await page.getByRole('button', { name: 'Send' }).click()
await page.getByRole('alert').waitFor()
check('a failed send puts the question back in the box', (await page.getByLabel('Your question').inputValue()) === 'Will this fail?')
check('and adds no message to the conversation', (await replies(page).count()) === 3 && (await userBubbles(page).count()) === 3)
await page.unroute('**/chat')

// Delete the open chat
await page.getByRole('button', { name: 'Delete' }).click()
await page.waitForURL(`${BASE}/chat`)
await page.waitForFunction(() => document.querySelectorAll('aside ul li').length === 1)
check('deleting the open chat returns to a new chat; one chat is left', (await page.locator('aside ul li button').first().innerText()).startsWith('What is crazing'))
await page.goto(`${BASE}/chat/${id1}`)
await page.getByText('Conversation not found.').waitFor()
check('a deleted chat is not found', true)

// Another visitor
const other = await newSession(browser)
await other.page.goto(`${BASE}/chat/${id2}`)
await other.page.getByText('Conversation not found.').waitFor({ timeout: 15000 })
await rememberClientId(other.page)
check("another browser cannot open my chat", true)
await other.page.getByRole('button', { name: 'Start a new chat' }).click()
check('and has its own empty history', (await other.page.getByText(/No saved chats yet/).count()) === 1)
await other.ctx.close()

// Phone
const phone = await newSession(browser, { width: 390, height: 800 })
await phone.page.goto(`${BASE}/chat`)
await phone.page.getByRole('button', { name: /Chat history/ }).waitFor()
check('phone: the history is hidden until toggled', !(await phone.page.getByRole('button', { name: 'New chat' }).isVisible()))
await phone.page.getByRole('button', { name: /Chat history/ }).click()
check('phone: the toggle shows the list', await phone.page.getByRole('button', { name: 'New chat' }).isVisible())
check('phone: no sideways scroll', !(await phone.page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)))
await phone.page.screenshot({ path: path.join(SHOTS_DIR, '02_phone_history.png') })
await rememberClientId(phone.page) // at the end, when the id certainly exists
await phone.ctx.close()

const unexpected = unexpectedProblems(problems)
check('no unexpected console errors', unexpected.length === 0, unexpected.join(' | '))
await browser.close()
finish()
