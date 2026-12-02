// @vitest-environment node
/**
 * `cancelable: true` and `raw: true` change what a method resolves to; the
 * declared return types must match the runtime result. Type assertions are
 * checked by `npm run typecheck` (tsconfig.test.json), runtime ones by vitest,
 * against a local HTTP server on 127.0.0.1.
 */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, expectTypeOf, it } from 'vitest'
import {
  createClient,
  type CancelableRequest,
  type RequestClient,
  type RequestOptions,
  type RequestResponse,
} from '../../src/index.js'
import { nativeFetch } from '../setup.js'

interface User {
  id: number
  name: string
}

let server: Server
let api: RequestClient

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/slow') {
      setTimeout(() => {
        if (!res.destroyed) res.end('{}')
      }, 2000)
      return
    }
    res.writeHead(200, { 'content-type': 'application/json', 'x-total-count': '42' })
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ id: 1, name: 'Ada' }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  api = createClient({
    baseURL: `http://127.0.0.1:${port}`,
    transport: (request) => nativeFetch(request),
  })
})

afterAll(() => {
  server.closeAllConnections()
  server.close()
})

describe('cancelable: true', () => {
  it('is typed and resolves as CancelableRequest<T> for every method', async () => {
    const get = await api.get<User>('/user', { cancelable: true })
    expectTypeOf(get).toEqualTypeOf<CancelableRequest<User>>()
    expect(Object.keys(get).sort()).toEqual(['cancel', 'data'])
    expect(await get.data).toEqual({ id: 1, name: 'Ada' })

    const post = await api.post<User>('/user', { name: 'Ada' }, { cancelable: true })
    expectTypeOf(post).toEqualTypeOf<CancelableRequest<User>>()
    expect(await post.data).toEqual({ id: 1, name: 'Ada' })

    expectTypeOf(() =>
      api.put<User>('/user', {}, { cancelable: true })
    ).returns.resolves.toEqualTypeOf<CancelableRequest<User>>()
    expectTypeOf(() =>
      api.patch<User>('/user', {}, { cancelable: true })
    ).returns.resolves.toEqualTypeOf<CancelableRequest<User>>()
    expectTypeOf(() =>
      api.delete<User>('/user', { cancelable: true })
    ).returns.resolves.toEqualTypeOf<CancelableRequest<User>>()
    expectTypeOf(() => api.head('/user', { cancelable: true })).returns.resolves.toEqualTypeOf<
      CancelableRequest<void>
    >()
    expectTypeOf(() => api.options('/user', { cancelable: true })).returns.resolves.toEqualTypeOf<
      CancelableRequest<void>
    >()
    expectTypeOf(() =>
      api.request<User>('/user', { cancelable: true })
    ).returns.resolves.toEqualTypeOf<CancelableRequest<User>>()
    expectTypeOf(() =>
      api.request<User>({ url: '/user', cancelable: true })
    ).returns.resolves.toEqualTypeOf<CancelableRequest<User>>()

    const viaRequest = await api.request<User>({ url: '/user', cancelable: true })
    expect(await viaRequest.data).toEqual({ id: 1, name: 'Ada' })
  })

  it('cancel() rejects data with ERR_CANCELED', async () => {
    const { data, cancel } = await api.get('/slow', { cancelable: true })
    cancel()
    await expect(data).rejects.toMatchObject({ code: 'ERR_CANCELED' })
  })
})

describe('raw: true', () => {
  it('is typed and resolves as RequestResponse<T>', async () => {
    const res = await api.get<User>('/user', { raw: true })
    expectTypeOf(res).toEqualTypeOf<RequestResponse<User>>()
    expect(res.status).toBe(200)
    expect(res.data).toEqual({ id: 1, name: 'Ada' })

    expectTypeOf(() => api.post<User>('/user', {}, { raw: true })).returns.resolves.toEqualTypeOf<
      RequestResponse<User>
    >()
    expectTypeOf(() =>
      api.request<User>({ url: '/user', raw: true })
    ).returns.resolves.toEqualTypeOf<RequestResponse<User>>()

    const head = await api.head('/user', { raw: true })
    expectTypeOf(head).toEqualTypeOf<RequestResponse<void>>()
    expect(head.headers.get('x-total-count')).toBe('42')
    expect(head.data).toBeUndefined()
  })

  it('keeps a RequestResponse type argument as-is (1.2.0 workaround)', async () => {
    const res = await api.get<RequestResponse<User>>('/user', { raw: true })
    expectTypeOf(res).toEqualTypeOf<RequestResponse<User>>()
    expect(res.data.name).toBe('Ada')
  })

  it('combines with cancelable: true', async () => {
    const both = await api.get<User>('/user', { cancelable: true, raw: true })
    expectTypeOf(both).toEqualTypeOf<CancelableRequest<RequestResponse<User>>>()
    const res = await both.data
    expect(res.status).toBe(200)
    expect(res.data).toEqual({ id: 1, name: 'Ada' })
  })
})

describe('plain options', () => {
  it('still resolve to T', async () => {
    expectTypeOf(() => api.get<User>('/user')).returns.resolves.toEqualTypeOf<User>()
    expectTypeOf(() =>
      api.get<User>('/user', { cancelable: false, raw: false })
    ).returns.resolves.toEqualTypeOf<User>()
    const options: RequestOptions = { timeout: 1000 }
    expectTypeOf(() => api.get<User>('/user', options)).returns.resolves.toEqualTypeOf<User>()
    expectTypeOf(() => api.head('/user')).returns.resolves.toEqualTypeOf<void>()
    expect(await api.get<User>('/user', { cancelable: false })).toEqual({ id: 1, name: 'Ada' })
  })

  it('any-typed options keep resolving to T', async () => {
    const options = JSON.parse('{"timeout":1000}')
    const user = await api.get<User>('/user', options)
    expectTypeOf(user).toEqualTypeOf<User>()
    expectTypeOf(() => api.request<User>(options)).returns.resolves.toEqualTypeOf<User>()
    expect(user).toEqual({ id: 1, name: 'Ada' })
  })
})
