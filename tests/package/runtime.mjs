import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)

for (const [mode, load] of [
  ['ESM', (entry) => import(entry)],
  ['CommonJS', async (entry) => require(entry)],
]) {
  test(`${mode} exposes the prepared request and preserves a manual response`, async (t) => {
    const { createClient } = await load('@oxog/requestkit')
    const { RequestProvider, useClient } = await load('@oxog/requestkit/react')
    assert.equal(typeof RequestProvider, 'function')
    assert.equal(typeof useClient, 'function')

    const routes = []
    const server = createServer((request, response) => {
      routes.push(request.url)
      if (request.url === '/start') {
        response.writeHead(307, { Location: '/ready' })
        response.end('Continue')
        return
      }
      response.end('Ready')
    })
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    t.after(
      () =>
        new Promise((resolve) => {
          server.close(resolve)
          server.closeAllConnections?.()
        })
    )

    const baseURL = `http://127.0.0.1:${server.address().port}`
    const client = createClient({
      baseURL,
      redirect: 'manual',
      headers: { 'X-Test': 'requestkit' },
      transport: (request) => {
        assert.ok(request instanceof Request)
        assert.equal(request.url, baseURL + '/start')
        assert.equal(request.headers.get('X-Test'), 'requestkit')
        assert.equal(request.redirect, 'manual')
        assert.equal(request.signal.aborted, false)
        return fetch(request)
      },
    })
    const response = await client.get('/start', {
      responseType: 'raw',
      validateStatus: (status) => status === 307,
    })
    assert.equal(response.status, 307)
    assert.equal(response.headers.get('Location'), '/ready')
    assert.equal(response.bodyUsed, false)
    assert.equal(await response.text(), 'Continue')
    assert.deepEqual(routes, ['/start'])
  })
}
