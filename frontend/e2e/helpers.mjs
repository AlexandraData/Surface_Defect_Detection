// Shared helpers for the browser (end-to-end) tests. See e2e/README.md.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const here = path.dirname(fileURLToPath(import.meta.url))

export const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:5173'
export const API = process.env.E2E_API_URL ?? 'http://localhost:8000'
export const CLIENT_IDS_FILE = path.join(here, '.client_ids.json') // every browser id the tests used, for cleanup
export const SHOTS_DIR = path.join(here, 'screenshots')

export async function launch() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true })
  // Microsoft Edge by default (installed on Windows). Use E2E_BROWSER_CHANNEL=chrome for Chrome.
  return chromium.launch({ channel: process.env.E2E_BROWSER_CHANNEL ?? 'msedge', headless: true })
}

// A fresh browser context = a fresh visitor (its own localStorage, so its own browser id).
export async function newSession(browser, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport })
  const page = await ctx.newPage()
  const problems = []
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) problems.push(`${m.type()}: ${m.text()}`)
  })
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
  page.on('dialog', (d) => d.accept())
  return { ctx, page, problems }
}

// Remember a browser id, so e2e/cleanup.py can delete the data it created. Every request the tests make
// must carry a remembered id (a request without one cannot be cleaned up by id).
export function recordClientId(id) {
  let ids = []
  try {
    ids = JSON.parse(fs.readFileSync(CLIENT_IDS_FILE, 'utf8'))
  } catch {
    // first time
  }
  if (!ids.includes(id)) fs.writeFileSync(CLIENT_IDS_FILE, JSON.stringify([...ids, id]))
  return id
}

// The id the page's own browser is using (it only exists after the first request that needs it).
export async function rememberClientId(page) {
  const id = await page.evaluate(() => localStorage.getItem('surface-defects-client-id'))
  return id ? recordClientId(id) : null
}

// A fresh id for requests the test makes itself (not through the page), already remembered for cleanup.
export function testApiHeaders() {
  return { 'X-Client-Id': recordClientId(crypto.randomUUID()) }
}

// Console errors that are expected because a test provokes them (mocked 4xx/5xx responses).
export function unexpectedProblems(problems, expected = /status of (404|429|502|503)/) {
  return problems.filter((p) => !expected.test(p))
}

// Waiting versions of common checks: true as soon as the condition holds, false after the timeout.
// (Reading the page right after a click can see the old state, so tests must wait, not peek.)
export const appears = (locator, timeout = 5000) => locator.waitFor({ timeout }).then(() => true, () => false)
export const urlBecomes = (page, url, timeout = 5000) => page.waitForURL(url, { timeout }).then(() => true, () => false)
export const activeTab = (page, name) => page.locator('nav a[aria-current="page"]', { hasText: name })

export function createChecker(title) {
  let failed = 0
  console.log(`\n=== ${title}`)
  return {
    check(name, cond, extra = '') {
      if (!cond) failed++
      console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? '  ' + extra : ''}`)
    },
    finish() {
      console.log(failed ? `${failed} FAILED` : 'ALL PASSED')
      process.exitCode = failed ? 1 : 0
    },
  }
}
