// @vitest-environment node
/**
 * Behavior checks against a real HTTP server on 127.0.0.1 (no live network).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { inspect } from 'node:util'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CancelToken,
  createClient,
  createParamsSerializer,
  deepClone,
  deepMerge,
  isRequestError,
  type RequestError,
} from '../../src/index.js'
import { mockFetch, nativeFetch } from '../setup.js'

type Handler = (req: IncomingMessage, res: ServerResponse, body: string) => void

interface TestServer {
  server: Server
  origin: string
  hits: Map<string, number>
  last: Map<string, IncomingMessage>
  closed: Map<string, boolean>
  route(path: string, handler: Handler): void
}

async function startServer(host: string): Promise<TestServer> {
  const routes = new Map<string, Handler>()
  const hits = new Map<string, number>()
  const last = new Map<string, IncomingMessage>()
  const closed = new Map<string, boolean>()
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://local').pathname
    hits.set(path, (hits.get(path) ?? 0) + 1)
    last.set(path, req)
    res.on('close', () => closed.set(path, !res.writableFinished))
    let body = ''
    req.on('data', (chunk: Buffer) => {
      body += chunk.toString()
    })
    req.on('end', () => {
      const handler = routes.get(path)
      if (handler) {
        handler(req, res, body)
      } else {
        res.statusCode = 404
        res.end('not found')
      }
    })
  })
  await new Promise<void>((resolve) => server.listen(0, host, resolve))
  const { port } = server.address() as AddressInfo
  return {
    server,
    origin: `http://${host}:${port}`,
    hits,
    last,
    closed,
    route: (path, handler) => {
      routes.set(path, handler)
    },
  }
}

const json = (
  res: ServerResponse,
  status: number,
  value: unknown,
  headers: Record<string, string> = {}
) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers })
  res.end(JSON.stringify(value))
}

/** Track timers armed with `ms` and report the ones never cleared. */
function trackTimers(ms: number) {
  const armed = new Set<unknown>()
  const realSet = globalThis.setTimeout
  const realClear = globalThis.clearTimeout
  const setSpy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
    fn: () => void,
    delay?: number,
    ...args: unknown[]
  ) => {
    const id = realSet(fn, delay, ...args)
    if (delay === ms) armed.add(id)
    return id
  }) as typeof setTimeout)
  const clearSpy = vi
    .spyOn(globalThis, 'clearTimeout')
    .mockImplementation((id?: Parameters<typeof clearTimeout>[0]) => {
      armed.delete(id)
      realClear(id)
    })
  return {
    pending: () => armed.size,
    restore: () => {
      setSpy.mockRestore()
      clearSpy.mockRestore()
    },
  }
}

async function settle<T>(promise: Promise<T>): Promise<{ value?: T; error?: RequestError }> {
  try {
    return { value: await promise }
  } catch (error) {
    return { error: error as RequestError }
  }
}

let a: TestServer
let b: TestServer

beforeAll(async () => {
  a = await startServer('127.0.0.1')
  // A second origin (different port) for cross-origin checks.
  b = await startServer('127.0.0.1')

  a.route('/ok', (_req, res) => json(res, 200, { ok: true }))
  a.route('/echo', (req, res, body) =>
    json(res, 200, { headers: req.headers, url: req.url, method: req.method, body })
  )
  a.route('/slow', (_req, res) => {
    setTimeout(() => {
      if (!res.destroyed) json(res, 200, { late: true })
    }, 400)
  })
  a.route('/hang', () => {
    /* never answers */
  })
  a.route('/503', (_req, res) => json(res, 503, { busy: true }))
  a.route('/503-retry-after', (_req, res) => json(res, 503, { busy: true }, { 'Retry-After': '1' }))
  a.route('/429-date', (_req, res) =>
    json(res, 429, {}, { 'Retry-After': new Date(Date.now() + 1500).toUTCString() })
  )
  a.route('/flaky', (_req, res) => {
    const n = a.hits.get('/flaky') ?? 0
    if (n <= 3) json(res, 503, {})
    else json(res, 200, { attempt: n })
  })
  a.route('/400', (_req, res) => json(res, 400, { message: 'bad' }))
  a.route('/408', (_req, res) => json(res, 408, {}))
  a.route('/500-text', (_req, res) => {
    res.writeHead(500, { 'content-type': 'text/html' })
    res.end('<h1>oops</h1>')
  })
  a.route('/empty-json', (_req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end()
  })
  a.route('/204', (_req, res) => {
    res.writeHead(204)
    res.end()
  })
  a.route('/redirect-cross', (_req, res) => {
    res.writeHead(302, { Location: `${b.origin}/echo` })
    res.end()
  })
  a.route('/redirect-same', (_req, res) => {
    res.writeHead(302, { Location: '/echo' })
    res.end()
  })
  b.route('/echo', (req, res) => json(res, 200, { headers: req.headers }))
})

afterAll(async () => {
  for (const s of [a, b]) {
    s.server.closeAllConnections()
    await new Promise((resolve) => s.server.close(resolve))
  }
})

beforeEach(() => {
  mockFetch.mockImplementation(nativeFetch)
  a.hits.clear()
  b.hits.clear()
})

describe('timeouts', () => {
  it('aborts the in-flight request and reports ERR_TIMEOUT', async () => {
    // 250 ms (was 50 ms): on a loaded machine a 50 ms timeout could fire before the
    // request reached the server, leaving nothing in flight to abort
    const api = createClient({ baseURL: a.origin, timeout: 250 })
    const started = Date.now()
    const { error } = await settle(api.get('/hang'))
    expect(error?.code).toBe('ERR_TIMEOUT')
    expect(error?.message).toBe('Request timeout after 250ms')
    expect(Date.now() - started).toBeLessThan(1000)
    expect(a.hits.get('/hang')).toBe(1)
    // The server sees the aborted connection close shortly after
    await vi.waitFor(() => expect(a.closed.get('/hang')).toBe(true), {
      timeout: 2000,
      interval: 10,
    })
  })

  it('clears its timer once the request succeeds', async () => {
    const api = createClient({ baseURL: a.origin, timeout: 60_000 })
    const tracked = trackTimers(60_000)
    try {
      await expect(api.get('/ok')).resolves.toEqual({ ok: true })
      expect(tracked.pending()).toBe(0)
    } finally {
      tracked.restore()
    }
  })

  it('clears its timer when the request fails', async () => {
    const api = createClient({ baseURL: a.origin, timeout: 60_000 })
    const tracked = trackTimers(60_000)
    try {
      await expect(api.get('/400')).rejects.toMatchObject({ status: 400 })
      expect(tracked.pending()).toBe(0)
    } finally {
      tracked.restore()
    }
  })

  it('applies to every attempt and retries a timed-out idempotent request', async () => {
    let calls = 0
    a.route('/slow-once', (_req, res) => {
      calls++
      if (calls === 1) return // hang the first attempt
      json(res, 200, { attempt: calls })
    })
    const api = createClient({ baseURL: a.origin, timeout: 100, retry: { limit: 1, delay: 1 } })
    await expect(api.get('/slow-once')).resolves.toEqual({ attempt: 2 })
  })

  it('honors a user AbortSignal together with the timeout', async () => {
    const api = createClient({ baseURL: a.origin, timeout: 5_000 })
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 30)
    const { error } = await settle(api.get('/hang', { signal: controller.signal }))
    expect(error?.code).toBe('ERR_CANCELED')
  })

  it('removes its listener from a long-lived user signal', async () => {
    const controller = new AbortController()
    let added = 0
    let removed = 0
    const add = controller.signal.addEventListener.bind(controller.signal)
    const remove = controller.signal.removeEventListener.bind(controller.signal)
    controller.signal.addEventListener = ((
      ...args: Parameters<AbortSignal['addEventListener']>
    ) => {
      added++
      add(...args)
    }) as AbortSignal['addEventListener']
    controller.signal.removeEventListener = ((
      ...args: Parameters<AbortSignal['removeEventListener']>
    ) => {
      removed++
      remove(...args)
    }) as AbortSignal['removeEventListener']
    const api = createClient({ baseURL: a.origin, timeout: 5_000 })
    for (let i = 0; i < 5; i++) await api.get('/ok', { signal: controller.signal })
    expect(added).toBeGreaterThan(0)
    expect(removed).toBe(added)
  })
})

describe('cancellation', () => {
  it('classifies an abort with a custom reason as ERR_CANCELED', async () => {
    const api = createClient({ baseURL: a.origin })
    const controller = new AbortController()
    setTimeout(() => controller.abort('user left'), 30)
    const { error } = await settle(api.get('/hang', { signal: controller.signal }))
    expect(error?.code).toBe('ERR_CANCELED')
    expect(isRequestError(error)).toBe(true)
  })

  it('cancel() of a cancelable request rejects with ERR_CANCELED and is not retried', async () => {
    const api = createClient({ baseURL: a.origin, retry: { limit: 3, delay: 1 } })
    const request = (await api.request('/hang', { cancelable: true })) as unknown as {
      data: Promise<unknown>
      cancel: () => void
    }
    setTimeout(() => request.cancel(), 30)
    const { error } = await settle(request.data)
    expect(error?.code).toBe('ERR_CANCELED')
    expect(a.hits.get('/hang')).toBe(1)
  })

  it('supports the README CancelToken example', async () => {
    const api = createClient({ baseURL: a.origin })
    const source = CancelToken.source()
    const pending = settle(api.get('/hang', { cancelToken: source.token }))
    setTimeout(() => source.cancel('Operation canceled'), 30)
    const { value, error } = await pending
    expect(value).toBeUndefined()
    expect(error?.code).toBe('ERR_CANCELED')
    expect(error?.message).toBe('Operation canceled')
  })

  it('rejects immediately for an already canceled token', async () => {
    const api = createClient({ baseURL: a.origin })
    const source = CancelToken.source()
    source.cancel('too late')
    const { error } = await settle(api.get('/ok', { cancelToken: source.token }))
    expect(error?.code).toBe('ERR_CANCELED')
    expect(a.hits.get('/ok')).toBeUndefined()
  })

  it('rejects promptly when aborted during the retry backoff', async () => {
    const api = createClient({ baseURL: a.origin, retry: { limit: 2, delay: 5_000 } })
    const controller = new AbortController()
    const started = Date.now()
    setTimeout(() => controller.abort(), 100)
    const { error } = await settle(api.get('/503', { signal: controller.signal }))
    expect(Date.now() - started).toBeLessThan(2_000)
    expect(error?.code).toBe('ERR_CANCELED')
    expect(a.hits.get('/503')).toBe(1)
  })

  it('does not leave unhandled rejections behind', async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)
    try {
      const api = createClient({ baseURL: a.origin, timeout: 30, retry: { limit: 1, delay: 1 } })
      const source = CancelToken.source()
      await settle(api.get('/hang'))
      const p = settle(api.get('/hang', { cancelToken: source.token, timeout: 0 }))
      source.cancel()
      await p
      await new Promise((resolve) => setTimeout(resolve, 50))
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
    expect(unhandled).toEqual([])
  })
})

describe('retry', () => {
  it('treats limit as the number of retries', async () => {
    const api = createClient({ baseURL: a.origin, retry: { limit: 3, delay: 1 } })
    await expect(api.get('/flaky')).resolves.toEqual({ attempt: 4 })
    expect(a.hits.get('/flaky')).toBe(4)
  })

  it('lets extend() override the retry config', async () => {
    const api = createClient({ baseURL: a.origin, retry: 0 })
    a.route('/503-fast', (_req, res) => json(res, 503, {}))
    const api2 = api.extend({ retry: { limit: 1, delay: 1 } })
    await settle(api2.get('/503-fast'))
    expect(a.hits.get('/503-fast')).toBe(2)
  })

  it('does not retry non-idempotent methods by default', async () => {
    const api = createClient({ baseURL: a.origin, retry: { limit: 2, delay: 1 } })
    await settle(api.post('/503', { a: 1 }))
    await settle(api.patch('/503', { a: 1 }))
    expect(a.hits.get('/503')).toBe(2)
  })

  it('does not retry 4xx responses other than 408 and 429', async () => {
    const api = createClient({ baseURL: a.origin, retry: { limit: 2, delay: 1 } })
    await settle(api.get('/400'))
    expect(a.hits.get('/400')).toBe(1)
    await settle(api.get('/408'))
    expect(a.hits.get('/408')).toBe(3)
  })

  it('supports the documented retryOn alias', async () => {
    const api = createClient({ baseURL: a.origin, retry: { limit: 2, delay: 1, retryOn: [400] } })
    await settle(api.get('/400'))
    expect(a.hits.get('/400')).toBe(3)
  })

  it('waits for a Retry-After delay given in seconds', async () => {
    const api = createClient({ baseURL: a.origin, retry: { limit: 1, delay: 1 } })
    const started = Date.now()
    await settle(api.get('/503-retry-after'))
    expect(a.hits.get('/503-retry-after')).toBe(2)
    expect(Date.now() - started).toBeGreaterThanOrEqual(900)
  })

  it('waits for a Retry-After delay given as an HTTP date', async () => {
    const api = createClient({ baseURL: a.origin, retry: { limit: 1, delay: 1 } })
    const started = Date.now()
    await settle(api.get('/429-date'))
    expect(a.hits.get('/429-date')).toBe(2)
    expect(Date.now() - started).toBeGreaterThanOrEqual(400)
  })

  it('caps Retry-After with maxDelay', async () => {
    const api = createClient({ baseURL: a.origin, retry: { limit: 1, delay: 1, maxDelay: 50 } })
    const started = Date.now()
    await settle(api.get('/503-retry-after'))
    expect(a.hits.get('/503-retry-after')).toBe(2)
    expect(Date.now() - started).toBeLessThan(800)
  })

  it('does not retry a request whose stream body was already consumed', async () => {
    const api = createClient({
      baseURL: a.origin,
      retry: { limit: 2, delay: 1, methods: ['POST'] },
    })
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('payload'))
        controller.close()
      },
    })
    const { error } = await settle(api.post('/503', body))
    expect(error?.status).toBe(503)
    expect(a.hits.get('/503')).toBe(1)
  })

  it('replays a JSON body on every attempt', async () => {
    let seen: string[] = []
    a.route('/flaky-post', (_req, res, body) => {
      seen.push(body)
      if (seen.length < 2) json(res, 503, {})
      else json(res, 200, { ok: true })
    })
    seen = []
    const api = createClient({
      baseURL: a.origin,
      retry: { limit: 1, delay: 1, methods: ['POST'] },
    })
    await expect(api.post('/flaky-post', { n: 1 })).resolves.toEqual({ ok: true })
    expect(seen).toEqual(['{"n":1}', '{"n":1}'])
  })
})

describe('interceptors', () => {
  it('propagates an error thrown by a response error interceptor', async () => {
    const api = createClient({ baseURL: a.origin })
    api.interceptors.response.use(
      (r) => r,
      (error) => {
        throw new Error(`mapped ${error.status}`)
      }
    )
    const { error } = await settle(api.get('/400'))
    expect(error?.message).toBe('mapped 400')
    expect(isRequestError(error)).toBe(true)
    expect((error as Error & { cause?: unknown }).cause).toBeInstanceOf(Error)
  })

  it('propagates a RequestError returned via Promise.reject unchanged', async () => {
    const api = createClient({ baseURL: a.origin })
    const seen: RequestError[] = []
    api.interceptors.response.use(
      (r) => r,
      (error) => {
        seen.push(error)
        return Promise.reject(error)
      }
    )
    const { error } = await settle(api.get('/400'))
    expect(error).toBe(seen[0])
    expect(error?.status).toBe(400)
  })

  it('rejects with a real Error when a request interceptor throws', async () => {
    const api = createClient({ baseURL: a.origin })
    api.interceptors.request.use(() => {
      throw new Error('no token')
    })
    const { error } = await settle(api.get('/ok'))
    expect(error).toBeInstanceOf(Error)
    expect(isRequestError(error)).toBe(true)
    expect(error?.message).toBe('no token')
    expect((error as Error & { cause?: unknown }).cause).toBeInstanceOf(Error)
    expect(a.hits.get('/ok')).toBeUndefined()
  })

  it('runs request interceptors in insertion order and response interceptors in reverse', async () => {
    const order: string[] = []
    const api = createClient({ baseURL: a.origin })
    api.interceptors.request.use((c) => {
      order.push('req1')
      return c
    })
    api.interceptors.request.use((c) => {
      order.push('req2')
      return c
    })
    api.interceptors.response.use((r) => {
      order.push('res1')
      return r
    })
    api.interceptors.response.use((r) => {
      order.push('res2')
      return r
    })
    await api.get('/ok')
    expect(order).toEqual(['req1', 'req2', 'res2', 'res1'])
  })

  it('README example: headers.set() in a request interceptor keeps default headers', async () => {
    const api = createClient({ baseURL: a.origin, headers: { Authorization: 'Bearer t' } })
    api.interceptors.request.use((config) => {
      config.headers.set('X-Request-Id', 'abc')
      return config
    })
    const result = await api.get<{ headers: Record<string, string> }>('/echo')
    expect(result.headers.authorization).toBe('Bearer t')
    expect(result.headers['x-request-id']).toBe('abc')
  })

  it('accepts a plain header object assigned by an interceptor', async () => {
    const api = createClient({ baseURL: a.origin })
    api.interceptors.request.use((config) => {
      ;(config as unknown as { headers: Record<string, string> }).headers = { 'X-Plain': '1' }
      return config
    })
    const result = await api.post<{ headers: Record<string, string>; body: string }>('/echo', {
      a: 1,
    })
    expect(result.headers['x-plain']).toBe('1')
    expect(result.headers['content-type']).toBe('application/json;charset=UTF-8')
    expect(result.body).toBe('{"a":1}')
  })
})

describe('URLs and headers', () => {
  it.each([
    ['/api', '/users'],
    ['/api/', '/users'],
    ['/api', 'users'],
    ['/api/', 'users'],
  ])('joins baseURL %s with %s', async (prefix, path) => {
    const api = createClient({ baseURL: a.origin + prefix })
    a.route('/api/users', (req, res) => json(res, 200, { url: req.url }))
    await expect(api.get(path)).resolves.toEqual({ url: '/api/users' })
  })

  it('encodes query params once, including arrays and special characters', async () => {
    const api = createClient({ baseURL: a.origin })
    const result = await api.get<{ url: string }>('/echo?pre=%20x', {
      params: { q: 'a&b=c d/é%', tags: ['x', 'y'], skip: undefined, nil: null, filter: { a: 1 } },
    })
    expect(result.url).toBe(
      '/echo?pre=%20x&q=a%26b%3Dc%20d%2F%C3%A9%25&tags=x&tags=y&filter=%7B%22a%22%3A1%7D'
    )
    const query = new URL(result.url, 'http://x').searchParams
    expect(query.get('q')).toBe('a&b=c d/é%')
    expect(query.getAll('tags')).toEqual(['x', 'y'])
  })

  it('lets an absolute URL override baseURL', async () => {
    const api = createClient({ baseURL: `${a.origin}/api` })
    const result = await api.get<{ headers: Record<string, string> }>(`${b.origin}/echo`)
    expect(result.headers.host).toBe(new URL(b.origin).host)
  })

  it('rejects absolute and protocol-relative URLs when allowAbsoluteUrls is false', async () => {
    const api = createClient({
      baseURL: a.origin,
      allowAbsoluteUrls: false,
      headers: { Authorization: 'Bearer secret' },
    })
    for (const url of [`${b.origin}/echo`, `//${new URL(b.origin).host}/echo`]) {
      const { error } = await settle(api.get(url))
      expect(error?.code).toBe('ERR_BAD_REQUEST')
    }
    expect(b.hits.get('/echo')).toBeUndefined()
    await expect(api.get('/ok')).resolves.toEqual({ ok: true })
  })

  it('merges headers case-insensitively', async () => {
    const api = createClient({
      baseURL: a.origin,
      headers: { 'X-Token': 'default', accept: 'text/plain' },
    })
    const result = await api.get<{ headers: Record<string, string> }>('/echo', {
      headers: { 'x-token': 'override', Accept: 'application/json' },
    })
    expect(result.headers['x-token']).toBe('override')
    expect(result.headers.accept).toBe('application/json')
  })

  it('keeps Headers-instance defaults when a client is extended', async () => {
    const api = createClient({
      baseURL: a.origin,
      headers: new Headers({ Authorization: 'Bearer t' }),
    })
    const child = api.extend({ headers: { 'X-Child': '1' } })
    const result = await child.get<{ headers: Record<string, string> }>('/echo')
    expect(result.headers.authorization).toBe('Bearer t')
    expect(result.headers['x-child']).toBe('1')
  })

  it('does not forward Authorization or Cookie on a cross-origin redirect', async () => {
    const api = createClient({
      baseURL: a.origin,
      headers: { Authorization: 'Bearer secret', Cookie: 'sid=1' },
    })
    const cross = await api.get<{ headers: Record<string, string> }>('/redirect-cross')
    expect(cross.headers.authorization).toBeUndefined()
    expect(cross.headers.cookie).toBeUndefined()
    const same = await api.get<{ headers: Record<string, string> }>('/redirect-same')
    expect(same.headers.authorization).toBe('Bearer secret')
  })
})

describe('response parsing and errors', () => {
  it('returns undefined for an empty JSON body and for 204', async () => {
    const api = createClient({ baseURL: a.origin })
    await expect(api.get('/empty-json')).resolves.toBeUndefined()
    await expect(api.get('/204')).resolves.toBeUndefined()
  })

  it('keeps a non-JSON error body as text and parses a JSON error body', async () => {
    const api = createClient({ baseURL: a.origin })
    const text = await settle(api.get('/500-text'))
    expect(text.error?.status).toBe(500)
    expect(text.error?.data).toBe('<h1>oops</h1>')
    const parsed = await settle(api.get('/400'))
    expect(parsed.error?.data).toEqual({ message: 'bad' })
    expect(parsed.error?.response?.status).toBe(400)
  })

  it('does not print request headers when an error is logged or serialized', async () => {
    const api = createClient({
      baseURL: a.origin,
      headers: { Authorization: 'Bearer SECRET-TOKEN' },
    })
    const { error } = await settle(api.get('/400'))
    expect(inspect(error, { depth: 10 })).not.toContain('SECRET-TOKEN')
    expect(JSON.stringify(error)).not.toContain('SECRET-TOKEN')
    // Still available on purpose for interceptors and retries.
    expect(error?.config.headers.get('authorization')).toBe('Bearer SECRET-TOKEN')
    expect(error?.request).toBeInstanceOf(Request)
    expect(error?.response).toBeInstanceOf(Response)
  })
})

describe('progress', () => {
  it('streams an upload with progress events to a real server', async () => {
    const api = createClient({ baseURL: a.origin })
    const events: number[] = []
    const result = await api.post<{ body: string }>('/echo', 'x'.repeat(5000), {
      onUploadProgress: (progress) => events.push(progress.percent),
    })
    expect(result.body).toBe('x'.repeat(5000))
    expect(events[0]).toBe(0)
    expect(events.at(-1)).toBe(100)
  })

  it('rejects with an onUploadProgress error raised while fetch streams the body, once', async () => {
    const api = createClient({ baseURL: a.origin })
    const error = new Error('progress callback failed')
    let calls = 0
    const { error: caught } = await settle(
      api.put('/echo', 'x'.repeat(5000), {
        retry: { limit: 2, delay: 1 },
        onUploadProgress: () => {
          // The first call happens before fetch starts; fail while it reads the body
          if (++calls > 1) throw error
        },
      })
    )
    expect(caught).toBe(error)
    expect(calls).toBe(2)
  })
})

describe('callback errors', () => {
  it('an async onResponse hook that rejects: same error, sent once', async () => {
    const error = new Error('hook failed')
    const api = createClient({
      baseURL: a.origin,
      onResponse: () => Promise.reject(error),
    })
    const { error: caught } = await settle(api.get('/503', { retry: { limit: 2, delay: 1 } }))
    expect(caught).toBe(error)
    expect(a.hits.get('/503')).toBe(1)
  })
})

describe('config merging', () => {
  it('ignores __proto__ and constructor keys', () => {
    const merged = deepMerge<Record<string, unknown>>(
      {},
      JSON.parse(
        '{"__proto__":{"polluted":"yes"},"constructor":{"prototype":{"polluted":"yes"}},"ok":1}'
      )
    )
    expect(Object.getPrototypeOf(merged)).toBe(Object.prototype)
    expect(merged.polluted).toBeUndefined()
    expect(merged.ok).toBe(1)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    const cloned = deepClone(
      JSON.parse('{"__proto__":{"polluted":"yes"}}') as Record<string, unknown>
    )
    expect(Object.getPrototypeOf(cloned)).toBe(Object.prototype)
    expect(cloned.polluted).toBeUndefined()
  })

  it('does not let request options inject a prototype into the client config', async () => {
    const api = createClient({ baseURL: a.origin })
    const options = JSON.parse('{"__proto__":{"method":"DELETE"}}')
    const result = await api.request<{ method: string }>('/echo', options)
    expect(result.method).toBe('GET')
  })

  it('createParamsSerializer() reports the array format it encodes', () => {
    const serializer = createParamsSerializer()
    expect(serializer.arrayFormat).toBe('repeat')
    expect(serializer.encode?.({ a: [1, 2] })).toBe('a=1&a=2')
    const brackets = createParamsSerializer({ arrayFormat: 'brackets' })
    expect(brackets.arrayFormat).toBe('brackets')
    expect(brackets.encode?.({ a: [1, 2] })).toBe('a[]=1&a[]=2')
  })
})
