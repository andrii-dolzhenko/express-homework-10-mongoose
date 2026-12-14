// Run on the host with the unchanged 20-document seed dataset.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const base = 'http://127.0.0.1:3000'
const source = new URL('../src/controllers/root.mjs', import.meta.url)
const original = readFileSync(source, 'utf8')
const welcome = 'Welcome to Express Studio - Docker and MongoDB'
const changed = `${welcome} - Hot Reload Verified`
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim()
const compose = (...args) => docker('compose', ...args)
const id = service => compose('ps', '-q', service)
const state = container => docker('inspect', '--format', '{{.Id}}|{{.State.StartedAt}}|{{.RestartCount}}', container)

async function waitForWelcome(expected) {
  for (let i = 0; i < 30; i++) {
    try {
      const response = await fetch(base, { signal: AbortSignal.timeout(2000) })
      if (response.status === 200 && await response.text() === expected) return
    } catch {
      // The Node.js child process may be restarting.
    }
    await delay(1000)
  }
  throw new Error(`Welcome response not received: ${expected}`)
}

async function snapshot() {
  const response = await fetch(`${base}/articles/database/paginated?sort=_id&order=asc&limit=100&skip=0`, {
    signal: AbortSignal.timeout(15000)
  })
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(result.count, 20)
  assert.equal(result.documents.length, 20)
  return result
}

assert.equal(original.split(welcome).length, 2)
const appBefore = id('app')
const mongoBefore = id('mongo')
assert.ok(appBefore && mongoBefore)
const initialState = state(appBefore)
await waitForWelcome(welcome)
const before = await snapshot()
try {
  writeFileSync(source, original.replace(welcome, changed))
  await waitForWelcome(changed)
  assert.equal(state(id('app')), initialState)
} finally {
  writeFileSync(source, original)
  await waitForWelcome(welcome)
}
assert.equal(state(id('app')), initialState)
console.log('Hot reload without container restart: PASS')

compose('stop', 'app')
try {
  assert.match(compose('logs', '--tail=50', 'app'), /\[SERVER\] Shutdown complete/)
  assert.equal(docker('inspect', '--format', '{{.State.ExitCode}}|{{.State.OOMKilled}}', appBefore), '0|false')
  console.log('Graceful shutdown: PASS')
} finally {
  compose('up', '-d', '--wait', '--wait-timeout', '180')
}
assert.deepEqual(await snapshot(), before)

// Never remove the named MongoDB volume here.
compose('down')
compose('up', '-d', '--wait', '--wait-timeout', '180')
assert.notEqual(id('app'), appBefore)
assert.notEqual(id('mongo'), mongoBefore)
assert.deepEqual(await snapshot(), before)
console.log('Data persistence after container recreation: PASS')
