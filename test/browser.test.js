import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'

let browser
const source = await readFile(new URL('../dist/index.js', import.meta.url), 'utf8')
before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  })
})
after(async () => { await browser?.close() })

async function open(t, setup) {
  const page = await browser.newPage()
  t.after(() => page.close())
  if (setup) await page.addInitScript(setup)
  const unexpected = []
  await page.route('**/*', route => {
    const { pathname, host } = new URL(route.request().url())
    if (['a.test', 'b.test'].includes(host)) {
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' })
      if (pathname === '/index.js') return route.fulfill({ contentType: 'text/javascript', body: source })
    }
    unexpected.push(route.request().url())
    return route.abort()
  })
  t.after(() => assert.deepEqual(unexpected, []))
  await page.goto('https://a.test/')
  return page
}

function identify(page, scope) {
  return page.evaluate(async scope => {
    const { getGuestFingerprint } = await import('/index.js')
    return getGuestFingerprint({ scope })
  }, scope)
}

test('all five signals, stable across reloads without storage or network calls', async t => {
  const page = await open(t)
  const first = await identify(page)
  assert.equal(first.status, 'complete', JSON.stringify(first.missing))
  assert.match(first.visitorId, /^[0-9a-f]{64}$/)
  assert.deepEqual(first.missing, [])
  assert.deepEqual(Object.keys(first).sort(), ['missing', 'status', 'version', 'visitorId'])
  await page.setViewportSize({ width: 420, height: 640 })
  await page.reload()
  assert.deepEqual(await identify(page), first)
  assert.deepEqual(await page.evaluate(() => [document.cookie, localStorage.length, sessionStorage.length]), ['', 0, 0])
})

test('namespaces and origins are isolated', async t => {
  const page = await open(t)
  const first = await identify(page, 'poll:42')
  assert.ok(first.visitorId)
  assert.deepEqual(await identify(page, 'poll:42'), first)
  assert.notEqual((await identify(page, 'poll:43')).visitorId, first.visitorId)
  assert.notEqual((await identify(page)).visitorId, first.visitorId)
  await page.goto('https://b.test/')
  const other = await identify(page, 'poll:42')
  assert.ok(other.visitorId)
  assert.notEqual(other.visitorId, first.visitorId)
})

test('blocked graphics APIs do not suppress available signals', async t => {
  const page = await open(t, () => {
    HTMLCanvasElement.prototype.getContext = () => { throw new Error('disabled') }
  })
  const result = await identify(page)
  assert.equal(result.status, 'partial')
  assert.deepEqual(result.missing, ['canvas', 'webgl'])
  assert.match(result.visitorId, /^[0-9a-f]{64}$/)
})

test('stalled offline audio times out', { timeout: 10000 }, async t => {
  const page = await open(t, () => {
    OfflineAudioContext.prototype.startRendering = () => new Promise(() => {})
  })
  const result = await identify(page)
  assert.equal(result.status, 'partial')
  assert.deepEqual(result.missing, ['audio'])
})

test('no generic ID when all rendering is blocked', async t => {
  const page = await open(t, () => {
    HTMLCanvasElement.prototype.getContext = () => null
    window.OfflineAudioContext = undefined
  })
  assert.deepEqual(await identify(page), {
    version: 1, status: 'unavailable', visitorId: null, reason: 'signals',
  })
})

test('no weak fallback when Web Crypto is unavailable', async t => {
  const page = await open(t, () => Object.defineProperty(window, 'crypto', { value: {} }))
  assert.deepEqual(await identify(page), {
    version: 1, status: 'unavailable', visitorId: null, reason: 'crypto',
  })
})
