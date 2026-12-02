/**
 * Fallback and implicit-else paths that vitest 4's per-node coverage reports
 * separately.
 */
import { describe, it, expect, vi } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'
import React from 'react'
import type { ReactNode } from 'react'
import { RequestProvider } from '../../src/adapters/react/provider'
import { useMutation } from '../../src/adapters/react/hooks/useMutation'
import { useQuery } from '../../src/adapters/react/hooks/useQuery'
import { mergeConfig } from '../../src/core/request'
import { deepMerge } from '../../src/utils/merge'
import { mockFetch } from '../setup'
import { createClient } from '../../src/core/client'
import { createNetworkError } from '../../src/core/error'
import { parseParams, serializeParams } from '../../src/serializers/params'
import { objectToURLSearchParams, serializeBody } from '../../src/serializers/body'
import {
  createProgressStream,
  trackDownloadProgress,
  getBodySize,
} from '../../src/features/progress'
import { abortableDelay } from '../../src/utils/delay'
import type { InternalRequestConfig } from '../../src/types'

const config = {
  url: '/x',
  method: 'GET',
  headers: new Headers(),
} as unknown as InternalRequestConfig

async function drain(stream: ReadableStream<Uint8Array>): Promise<number> {
  const reader = stream.getReader()
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return size
    size += value.byteLength
  }
}

describe('createNetworkError fallbacks', () => {
  it('uses default messages when the error message is empty', () => {
    const abort = new Error('')
    abort.name = 'AbortError'
    expect(createNetworkError(abort, config).message).toBe('Request aborted')
    const timeout = new Error('')
    timeout.name = 'TimeoutError'
    expect(createNetworkError(timeout, config).message).toBe('Request timeout')
    expect(createNetworkError(new Error(''), config).message).toBe('Network error')
  })
})

describe('params', () => {
  it('skips null values in every array format', () => {
    const values = { a: [1, null, undefined, 2] }
    expect(serializeParams(values, { arrayFormat: 'indices' })).toBe('a[0]=1&a[3]=2')
    expect(serializeParams(values, { arrayFormat: 'brackets' })).toBe('a[]=1&a[]=2')
    expect(serializeParams(values, { arrayFormat: 'comma' })).toBe('a=1%2C2')
    expect(serializeParams({ a: [null, undefined] }, { arrayFormat: 'comma' })).toBe('')
  })

  it('adds a plain key to an array built from bracket keys', () => {
    expect(parseParams('a[]=1&a=2')).toEqual({ a: ['1', '2'] })
  })
})

describe('body serializers', () => {
  it('skips null items in arrays', () => {
    expect(objectToURLSearchParams({ a: [1, null, undefined, 2] }).toString()).toBe('a=1&a=2')
  })

  it('reads the content type from Headers and ignores other header keys', () => {
    const fromHeaders = serializeBody({ form: { a: 1 }, headers: new Headers({ 'X-Other': '1' }) })
    expect(fromHeaders.body).toBeInstanceOf(FormData)
    const urlencoded = serializeBody({
      form: { a: 1 },
      headers: { Accept: 'x', 'Content-Type': 'application/x-www-form-urlencoded' },
    })
    // eslint-disable-next-line @typescript-eslint/no-base-to-string -- the body is a URLSearchParams
    expect(String(urlencoded.body)).toBe('a=1')
  })
})

describe('progress', () => {
  it('reports the loaded size as total when the length is unknown', async () => {
    const onProgress = vi.fn()
    const response = trackDownloadProgress(new Response('abcd'), onProgress)
    await response.text()
    expect(onProgress).toHaveBeenLastCalledWith(expect.objectContaining({ loaded: 4, total: 4 }))

    const onStream = vi.fn()
    const source = new Response('xyz').body!
    expect(await drain(createProgressStream(source, 0, onStream))).toBe(3)
    expect(onStream).toHaveBeenLastCalledWith(expect.objectContaining({ loaded: 3, total: 3 }))
  })

  it('ignores FormData entries that are neither strings nor blobs', () => {
    const form = new FormData()
    form.append('a', 'xy')
    const forEach = form.forEach.bind(form)
    // simulate a runtime that yields another value type
    ;(form as unknown as { forEach: unknown }).forEach = (cb: (value: unknown) => void) => {
      forEach((v) => cb(v))
      cb(42)
    }
    expect(getBodySize(form)).toBe(2)
  })
})

describe('abortableDelay without an abort reason', () => {
  it('rejects with an AbortError when the signal has no reason', async () => {
    const aborted = { aborted: true, reason: undefined } as unknown as AbortSignal
    await expect(abortableDelay(10, aborted)).rejects.toMatchObject({ name: 'AbortError' })

    let listener: (() => void) | undefined
    const later = {
      aborted: false,
      reason: undefined,
      addEventListener: (_: string, fn: () => void) => {
        listener = fn
      },
      removeEventListener: () => {},
    } as unknown as AbortSignal
    const pending = abortableDelay(1000, later)
    listener!()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})

describe('useMutation.mutate', () => {
  it('swallows the rejection of a failed mutation', async () => {
    const client = createClient({ baseURL: 'https://api.test' })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <RequestProvider client={client}>{children}</RequestProvider>
    )
    const onError = vi.fn()
    const { result } = renderHook(
      () => useMutation<unknown, number>(() => Promise.reject(new Error('boom')), { onError }),
      { wrapper }
    )
    act(() => {
      result.current.mutate(1)
    })
    await waitFor(() => expect(onError).toHaveBeenCalled())
    expect(React.isValidElement(<span />)).toBe(true)
  })
})

describe('config merging', () => {
  it('defaults the url to an empty string and skips undefined values', () => {
    expect(mergeConfig({}).url).toBe('')
    expect(deepMerge<Record<string, unknown>>({ a: 1 }, { a: undefined, b: 2 })).toEqual({
      a: 1,
      b: 2,
    })
  })
})

describe('useQuery retry flags', () => {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <RequestProvider client={createClient({ baseURL: 'https://api.test' })}>
      {children}
    </RequestProvider>
  )

  it('does not retry with retry: false', async () => {
    mockFetch.mockResolvedValue(new Response('fail', { status: 500 }))
    const { result } = renderHook(() => useQuery('/a', { retry: false as never }), { wrapper })
    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(mockFetch).toHaveBeenCalledTimes(1)
  })

  it('schedules a retry with retry: true', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      mockFetch.mockImplementation(() => Promise.resolve(new Response('fail', { status: 500 })))
      const { unmount } = renderHook(() => useQuery('/b', { retry: true as never }), { wrapper })
      await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(1))
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000)
      })
      await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2))
      unmount()
    } finally {
      vi.useRealTimers()
    }
  })
})
