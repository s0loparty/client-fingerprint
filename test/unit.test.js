import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getGuestFingerprint } from '@s0loparty/client-fingerprint'

test('SSR import and calls are safe and never produce a shared server ID', async () => {
  assert.deepEqual(await getGuestFingerprint(), {
    version: 1, status: 'unavailable', visitorId: null, reason: 'environment',
  })
})

test('invalid namespaces are rejected instead of silently using the default', async () => {
  for (const scope of [null, 1, {}, '', '  ']) {
    await assert.rejects(getGuestFingerprint({ scope }), TypeError)
  }
})

test('opaque origins do not produce a cross-site ID', async t => {
  globalThis.window = { origin: 'null' }
  t.after(() => { delete globalThis.window })
  assert.equal((await getGuestFingerprint()).reason, 'environment')
})

test('locale and hardware alone are insufficient', async t => {
  globalThis.window = { origin: 'https://example.test' }
  t.after(() => { delete globalThis.window })
  assert.deepEqual(await getGuestFingerprint(), {
    version: 1, status: 'unavailable', visitorId: null, reason: 'signals',
  })
})
