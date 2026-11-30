// Runs all browser tests, then removes the data they created. Usage: npm run e2e  (from frontend/)
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { API, BASE } from './helpers.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')

async function reachable(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(4000) })).ok
  } catch {
    return false
  }
}

if (!(await reachable(`${API}/health`)) || !(await reachable(BASE))) {
  console.error(
    `The browser tests need the running app.\n  backend:  ${API}  (uvicorn backend.main:app --reload)\n  frontend: ${BASE}  (npm run dev)\nStart both and try again.`,
  )
  process.exit(2)
}

// Not removed here: ids left behind by an earlier direct run of a single test are cleaned up too.
const tests = fs.readdirSync(here).filter((f) => /^\d\d-.*\.mjs$/.test(f)).sort()
const failed = []
for (const test of tests) {
  const result = spawnSync(process.execPath, [path.join(here, test)], { stdio: 'inherit' })
  if (result.status !== 0) failed.push(test)
}

// Remove what the tests wrote into the local database.
const python = ['.venv/Scripts/python.exe', '.venv/bin/python'].map((p) => path.join(root, p)).find((p) => fs.existsSync(p)) ?? 'python'
console.log('\n=== cleanup')
spawnSync(python, [path.join(here, 'cleanup.py')], { stdio: 'inherit', cwd: root })

console.log(failed.length ? `\nFAILED: ${failed.join(', ')}` : `\nAll ${tests.length} browser test files passed.`)
process.exit(failed.length ? 1 : 0)
