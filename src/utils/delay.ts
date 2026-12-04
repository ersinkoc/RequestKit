/**
 * Async delay utilities
 */

/** Longest delay timers honour; longer ones (and Infinity) would fire at once. */
export const MAX_TIMER_DELAY = 2 ** 31 - 1

/**
 * Create a promise that resolves after specified milliseconds
 */
export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.min(ms, MAX_TIMER_DELAY)))
}

/**
 * Create an abortable delay
 * Returns a promise that resolves after ms, or rejects if signal is aborted
 */
export function abortableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- forwards the signal's own abort reason, like fetch does
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      return
    }

    // Timers fire at once for delays above 2^31-1 ms (e.g. a far Retry-After
    // with maxDelay: Infinity); cap them instead.
    const timeoutId = setTimeout(
      () => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      },
      Math.min(ms, 2 ** 31 - 1)
    )

    const onAbort = () => {
      clearTimeout(timeoutId)
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- forwards the signal's own abort reason, like fetch does
      reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
    }

    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Create a timeout promise that rejects after specified milliseconds
 */
export function timeout(ms: number, message = 'Timeout'): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => reject(new Error(message)), ms)
  })
}

/**
 * Race a promise against a timeout
 */
export function withTimeout<T>(promise: Promise<T>, ms: number, message = 'Timeout'): Promise<T> {
  if (ms <= 0) {
    return promise
  }

  return Promise.race([promise, timeout(ms, message)])
}
