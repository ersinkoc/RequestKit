// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { createClient } from '../../src/index.js'
import type { CancelableRequest } from '../../src/index.js'
import { mockFetch } from '../setup.js'

const origin = 'https://service.example.test'

function waitForAbort(request: Request): Promise<Response> {
  const { signal } = request
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(signal.reason as unknown)
      return
    }
    signal.addEventListener('abort', () => reject(signal.reason as unknown), { once: true })
  })
}

describe('request transport', () => {
  it('passes an unread intermediate response and the original URL to a custom transport', async () => {
    const redirect = new Response('Move', { status: 307, headers: { Location: '/second' } })
    const transport = vi.fn(async (request: Request) => {
      expect(request.url).toBe(origin + '/first')
      expect(request.redirect).toBe('manual')
      expect(request.headers.get('X-Fixture')).toBe('original')
      return redirect
    })
    const client = createClient({
      baseURL: origin,
      headers: { 'X-Fixture': 'original' },
      transport,
      redirect: 'manual',
    })

    const result = await client.get<Response>('/first', {
      responseType: 'raw',
      validateStatus: () => true,
    })
    expect(result).toBe(redirect)
    expect(result.headers.get('Location')).toBe('/second')
    expect(result.bodyUsed).toBe(false)
    expect(await result.text()).toBe('Move')
    expect(transport).toHaveBeenCalledTimes(1)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('keeps transport and redirect overrides local to a request', async () => {
    const inherited = vi.fn(async (request: Request) => new Response(request.redirect))
    const override = vi.fn(async (request: Request) => new Response(request.redirect))
    const client = createClient({ transport: inherited, redirect: 'manual', responseType: 'text' })

    const results = await Promise.all([
      client.get(origin, { transport: override, redirect: 'error' }),
      client.clone().get(origin),
    ])
    expect(results).toEqual(['error', 'manual'])
    expect(inherited).toHaveBeenCalledTimes(1)
    expect(override).toHaveBeenCalledTimes(1)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('keeps the native fetch redirect default and forwards explicit modes', async () => {
    mockFetch.mockImplementation(async (request: Request) => new Response(request.redirect))
    const client = createClient({ responseType: 'text' })

    expect(await client.get(origin)).toBe('follow')
    expect(await client.get(origin, { redirect: 'manual' })).toBe('manual')
    expect(await client.get(origin, { redirect: 'error' })).toBe('error')
  })

  it('does not switch transports after a transport rejects', async () => {
    const transport = vi.fn(async () => {
      throw new Error('Transport unavailable')
    })
    const client = createClient({ transport })

    await expect(client.get(origin)).rejects.toMatchObject({
      code: 'ERR_NETWORK',
      message: 'Transport unavailable',
    })
    expect(transport).toHaveBeenCalledTimes(1)
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('passes redirect and the final transformed body for uploads with progress', async () => {
    const progress = vi.fn()
    const transport = vi.fn(async (request: Request) => {
      expect(request.redirect).toBe('manual')
      expect(request.headers.get('Content-Type')).toBe('application/json;charset=UTF-8')
      expect(await request.json()).toEqual({ value: 2 })
      return new Response(null, { status: 204 })
    })
    const client = createClient({ transport, redirect: 'manual' })

    await client.post(
      origin,
      { value: 1 },
      {
        onUploadProgress: progress,
        transformRequest: () => ({ value: 2 }),
      }
    )
    expect(transport).toHaveBeenCalledTimes(1)
    expect(progress).toHaveBeenLastCalledWith({ loaded: 11, total: 11, percent: 100 })
  })

  it('delivers the caller abort signal to the selected transport', async () => {
    const controller = new AbortController()
    const transport = vi.fn(waitForAbort)
    const client = createClient({ transport })
    const cancelable = await client.get<CancelableRequest<unknown>>(origin, {
      signal: controller.signal,
      cancelable: true,
    })
    const rejected = expect(cancelable.data).rejects.toMatchObject({ code: 'ERR_CANCELED' })
    controller.abort()
    await rejected
    expect(transport.mock.calls[0]?.[0].signal.aborted).toBe(true)
  })

  it('delivers the timeout abort signal to a custom transport', async () => {
    const transport = vi.fn(waitForAbort)
    const client = createClient({ transport, timeout: 10 })

    await expect(client.get(origin)).rejects.toMatchObject({ code: 'ERR_TIMEOUT' })
    expect(transport.mock.calls[0]?.[0].signal.aborted).toBe(true)
    expect(mockFetch).not.toHaveBeenCalled()
  })
})
