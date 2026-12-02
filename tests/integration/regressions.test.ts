/**
 * Regression tests for defects fixed after 1.3.0.
 * Each block reproduces a bug that existed in 1.3.0.
 */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createClient } from '../../src/index.js'

describe('regressions (1.3.0)', () => {
  afterEach(() => {
    vi.useRealTimers()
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
