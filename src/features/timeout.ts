/**
 * Timeout handling utilities
 */

import type { InternalRequestConfig } from '../types.js'
import { createError } from '../core/error.js'

/**
 * Create an AbortSignal that will abort after specified milliseconds
 */
export function createTimeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController()
  setTimeout(() => {
    controller.abort(new DOMException('Request timeout', 'TimeoutError'))
  }, ms)
  return controller.signal
}

/**
 * Combine multiple abort signals into one
 * The combined signal will abort when any of the input signals abort
 */
export function combineSignals(...signals: (AbortSignal | undefined)[]): AbortSignal {
  const controller = new AbortController()

  for (const signal of signals) {
    if (!signal) continue

    if (signal.aborted) {
      controller.abort(signal.reason)
      return controller.signal
    }

    signal.addEventListener(
      'abort',
      () => controller.abort(signal.reason),
      { once: true }
    )
  }

  return controller.signal
}

/**
 * Link several signals into one without leaking listeners.
 * Call `cleanup()` once the operation has settled so long-lived caller
 * signals do not accumulate listeners across requests.
 */
export function linkSignals(...signals: (AbortSignal | undefined)[]): {
  signal: AbortSignal | undefined
  cleanup: () => void
} {
  const present = signals.filter((signal): signal is AbortSignal => signal !== undefined)
  if (present.length === 0) {
    return { signal: undefined, cleanup: () => {} }
  }
  if (present.length === 1) {
    return { signal: present[0], cleanup: () => {} }
  }

  const controller = new AbortController()
  const listeners: Array<[AbortSignal, () => void]> = []
  const cleanup = () => {
    for (const [signal, listener] of listeners) {
      signal.removeEventListener('abort', listener)
    }
    listeners.length = 0
  }

  for (const signal of present) {
    if (signal.aborted) {
      cleanup()
      controller.abort(signal.reason)
      return { signal: controller.signal, cleanup }
    }
    const listener = () => {
      cleanup()
      controller.abort(signal.reason)
    }
    signal.addEventListener('abort', listener, { once: true })
    listeners.push([signal, listener])
  }

  return { signal: controller.signal, cleanup }
}

/**
 * Create a timeout error
 */
export function createTimeoutError(
  config: InternalRequestConfig,
  request?: Request
) {
  return createError(
    `Request timeout after ${config.timeout}ms`,
    config,
    'ERR_TIMEOUT',
    request
  )
}

/**
 * Apply timeout to a fetch operation
 * Returns a new signal that combines user signal with timeout signal
 */
export function applyTimeout(
  timeout: number | undefined,
  userSignal?: AbortSignal
): AbortSignal | undefined {
  if (!timeout || timeout <= 0) {
    return userSignal
  }

  const timeoutSignal = createTimeoutSignal(timeout)

  if (!userSignal) {
    return timeoutSignal
  }

  return combineSignals(timeoutSignal, userSignal)
}

/**
 * Check if an error is a timeout error (from AbortController)
 */
export function isTimeoutAbortError(error: unknown): boolean {
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return true
  }
  if (error instanceof Error && error.name === 'AbortError') {
    const message = error.message.toLowerCase()
    return message.includes('timeout')
  }
  return false
}
