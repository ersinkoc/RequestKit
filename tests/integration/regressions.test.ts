/**
 * Regression tests for defects fixed after 1.3.0.
 * Each block reproduces a bug (or axios-incompatible behaviour) that existed in 1.3.0 or 1.3.1.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createClient, delay } from '../../src/index.js'

describe('regressions (1.3.0)', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  describe('delay() above the timer maximum', () => {
    for (const ms of [Infinity, 2 ** 31]) {
      it(`delay(${ms}) does not resolve at once`, async () => {
        vi.useFakeTimers()
        let resolved = false
        void delay(ms).then(() => (resolved = true))
        await vi.advanceTimersByTimeAsync(10)
        expect(resolved).toBe(false)
      })
    }
  })

  describe('timeout above the timer maximum', () => {
    for (const timeout of [Infinity, 2 ** 31]) {
      it(`timeout ${timeout} does not abort the request at once`, async () => {
        vi.useFakeTimers()
        let release!: () => void
        let signal!: AbortSignal
        const transport = (request: Request) =>
          new Promise<Response>((resolve, reject) => {
            signal = request.signal
            release = () => resolve(new Response('{"ok":true}'))
            request.signal.addEventListener('abort', () => reject(new Error('aborted')))
          })
        const client = createClient({ transport })
        const pending = client.get('http://example.test/', { timeout })
        await vi.advanceTimersByTimeAsync(1000)
        expect(signal.aborted).toBe(false)
        release()
        await expect(pending).resolves.toEqual({ ok: true })
      })
    }
  })

  describe('response interceptors and failed statuses', () => {
    it('runs only the rejected handlers for a response that fails validateStatus', async () => {
      const client = createClient({ transport: async () => new Response('{}', { status: 500 }) })
      const calls: string[] = []
      client.interceptors.response.use(
        (response) => {
          calls.push(`fulfilled ${response.status}`)
          return response
        },
        (error) => {
          calls.push(`rejected ${error.status ?? ''}`)
          throw error
        }
      )
      await expect(client.get('http://example.test/')).rejects.toMatchObject({ status: 500 })
      expect(calls).toEqual(['rejected 500'])
    })
  })

  describe('transformRequest returning a body', () => {
    it('sends a returned string or URLSearchParams as the body', async () => {
      const bodies: string[] = []
      const client = createClient({
        transport: async (request) => {
          bodies.push(await request.text())
          return new Response(null, { status: 204 })
        },
      })
      await client.post('http://example.test/', { a: 1 }, { transformRequest: () => 'a=1' })
      await client.post(
        'http://example.test/',
        { a: 1 },
        {
          transformRequest: () => new URLSearchParams({ x: '1' }),
        }
      )
      expect(bodies).toEqual(['a=1', 'x=1'])
    })
  })

  describe('response interceptor whose fulfilled handler throws', () => {
    it('calls each rejected handler once', async () => {
      const client = createClient({ transport: async () => new Response('{}') })
      const calls: string[] = []
      client.interceptors.response.use(undefined, (error) => {
        calls.push('outer')
        throw error
      })
      client.interceptors.response.use(
        () => {
          throw new Error('bad payload')
        },
        (error) => {
          calls.push('inner')
          throw error
        }
      )
      await expect(client.get('http://example.test/')).rejects.toThrow('bad payload')
      expect(calls).toEqual(['inner', 'outer'])
    })
  })
})
