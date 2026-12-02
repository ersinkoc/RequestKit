// Runs the README examples against the installed package and a local server
// (127.0.0.1, random port), for both the ESM and the CommonJS build.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const hits = new Map()

const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://local').pathname
  hits.set(path, (hits.get(path) ?? 0) + 1)
  let body = ''
  req.on('data', (chunk) => {
    body += chunk
  })
  req.on('end', () => {
    const send = (status, value, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers })
      res.end(JSON.stringify(value))
    }
    if (path === '/v1/users' && req.method === 'GET') return send(200, [{ id: 1, name: 'Ada' }])
    if (path === '/v1/users' && req.method === 'POST')
      return send(201, {
        id: 2,
        ...JSON.parse(body),
        auth: req.headers.authorization,
        rid: req.headers['x-request-id'],
      })
    if (path === '/v1/users/999') return send(404, { message: 'User not found' })
    if (path === '/v1/flaky')
      return hits.get(path) < 3
        ? send(503, {}, { 'Retry-After': '0' })
        : send(200, { attempts: hits.get(path) })
    if (path === '/v1/slow')
      return setTimeout(() => {
        if (!res.destroyed) send(200, {})
      }, 2000)
    if (path === '/v1/upload') return send(200, { received: body.length })
    if (path === '/v1/count')
      return send(200, req.method === 'HEAD' ? undefined : [], { 'x-total-count': '42' })
    send(404, {})
  })
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const baseURL = `http://127.0.0.1:${server.address().port}/v1`

test.after(() => {
  server.closeAllConnections()
  server.close()
})

for (const [mode, load] of [
  ['ESM', () => import('@oxog/requestkit')],
  ['CommonJS', async () => require('@oxog/requestkit')],
]) {
  test(`${mode}: README examples`, async () => {
    const { createClient, isRequestError, isCancelError, CancelToken } = await load()
    hits.clear()

    const api = createClient({
      baseURL,
      headers: { Authorization: 'Bearer token' },
      timeout: 10000,
      retry: { limit: 3, delay: 1000, backoff: 'exponential' },
    })
    api.interceptors.request.use((config) => {
      config.headers.set('X-Request-Id', 'rid-1')
      return config
    })
    const seen = []
    api.interceptors.response.use(
      (response) => response,
      (error) => {
        seen.push(error.status)
        return Promise.reject(error)
      }
    )

    // Quick start
    assert.deepEqual(await api.get('/users'), [{ id: 1, name: 'Ada' }])
    assert.deepEqual(await api.post('/users', { name: 'John' }), {
      id: 2,
      name: 'John',
      auth: 'Bearer token',
      rid: 'rid-1',
    })

    // Error handling
    let caught
    try {
      await api.get('/users/999')
    } catch (error) {
      caught = error
    }
    assert.ok(isRequestError(caught))
    assert.equal(caught.status, 404)
    assert.deepEqual(caught.data, { message: 'User not found' })
    assert.deepEqual(seen, [404])
    assert.equal(hits.get('/v1/users/999'), 1, '404 is not retried')

    // Retry with Retry-After: 0 (limit 3 => up to 4 attempts)
    assert.deepEqual(await api.get('/flaky'), { attempts: 3 })

    // Cancellation with CancelToken
    const source = CancelToken.source()
    const pending = api.get('/slow', { cancelToken: source.token })
    setTimeout(() => source.cancel('Operation canceled'), 20)
    await assert.rejects(
      pending,
      (error) => isCancelError(error) && error.message === 'Operation canceled'
    )

    // cancelable: true resolves to { data, cancel }
    const handle = await api.get('/users', { cancelable: true })
    assert.deepEqual(Object.keys(handle).sort(), ['cancel', 'data'])
    assert.deepEqual(await handle.data, [{ id: 1, name: 'Ada' }])
    const slow = await api.get('/slow', { cancelable: true })
    setTimeout(slow.cancel, 20)
    await assert.rejects(slow.data, { code: 'ERR_CANCELED' })

    // head/options resolve to undefined; raw: true gives status and headers
    assert.equal(await api.head('/count'), undefined)
    const head = await api.head('/count', { raw: true })
    assert.equal(head.status, 200)
    assert.equal(head.headers.get('x-total-count'), '42')

    // Timeout
    await assert.rejects(api.get('/slow', { timeout: 50, retry: 0 }), { code: 'ERR_TIMEOUT' })

    // Upload progress
    const events = []
    assert.deepEqual(
      await api.post('/upload', 'x'.repeat(1000), {
        onUploadProgress: (p) => events.push(p.percent),
      }),
      { received: 1000 }
    )
    assert.equal(events.at(-1), 100)
  })
}
