import { describe, expect, it } from 'vitest'
import { linkSignals } from '../../../src/features/timeout'
import { abortReasonMessage, createCancelError, isCancelError } from '../../../src/core/error'
import { prepareRequest } from '../../../src/core/request'
import type { InternalRequestConfig } from '../../../src/types'

const config = {
  url: '/x',
  baseURL: 'https://api.example',
  method: 'GET',
  headers: new Headers(),
} as InternalRequestConfig

describe('linkSignals', () => {
  it('returns undefined without signals and the signal itself for one', () => {
    expect(linkSignals().signal).toBeUndefined()
    const controller = new AbortController()
    expect(linkSignals(undefined, controller.signal).signal).toBe(controller.signal)
  })

  it('is aborted immediately when an input is already aborted', () => {
    const first = new AbortController()
    const second = new AbortController()
    second.abort('done')
    const linked = linkSignals(first.signal, second.signal)
    expect(linked.signal?.aborted).toBe(true)
    expect(linked.signal?.reason).toBe('done')
  })

  it('follows the first input to abort and stops listening after cleanup', () => {
    const first = new AbortController()
    const second = new AbortController()
    const linked = linkSignals(first.signal, second.signal)
    second.abort('second')
    expect(linked.signal?.reason).toBe('second')

    const third = new AbortController()
    const fourth = new AbortController()
    const detached = linkSignals(third.signal, fourth.signal)
    detached.cleanup()
    third.abort()
    expect(detached.signal?.aborted).toBe(false)
  })
})

describe('cancel errors', () => {
  it('derives a readable message from the abort reason', () => {
    expect(abortReasonMessage('left')).toBe('left')
    expect(abortReasonMessage({ message: 'Operation canceled' })).toBe('Operation canceled')
    expect(abortReasonMessage(new DOMException('This operation was aborted', 'AbortError'))).toBe(
      'Request canceled'
    )
    expect(abortReasonMessage(undefined)).toBe('Request canceled')
    expect(abortReasonMessage({ message: 42 })).toBe('Request canceled')
  })

  it('creates an ERR_CANCELED RequestError that keeps the reason as cause', () => {
    const error = createCancelError('left', config)
    expect(isCancelError(error)).toBe(true)
    expect(error.message).toBe('left')
    expect((error as Error & { cause?: unknown }).cause).toBe('left')
  })
})

describe('prepareRequest', () => {
  it('accepts plain-object headers assigned by user code', () => {
    const request = prepareRequest({
      ...config,
      method: 'POST',
      json: { a: 1 },
      headers: { 'X-Plain': '1' } as unknown as Headers,
    })
    expect(request.headers.get('x-plain')).toBe('1')
    expect(request.headers.get('content-type')).toBe('application/json;charset=UTF-8')
  })

  it('rejects absolute URLs when allowAbsoluteUrls is false', () => {
    expect(() =>
      prepareRequest({ ...config, url: 'https://other.example/x', allowAbsoluteUrls: false })
    ).toThrow(/not allowed/)
    expect(() =>
      prepareRequest({
        ...config,
        url: '//other.example/x',
        baseURL: 'https://api.example',
        allowAbsoluteUrls: false,
      })
    ).toThrow(/not allowed/)
  })
})
