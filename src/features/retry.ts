/**
 * Retry logic with exponential backoff
 */

import type { RetryConfig, HttpMethod, InternalRequestConfig, RequestError } from '../types.js'
import { abortableDelay } from '../utils/delay.js'
import { isCancelError, createCancelError } from '../core/error.js'
import { isCallbackError } from '../core/callback.js'

/** Normalized retry configuration used internally */
export type NormalizedRetryConfig = Required<Omit<RetryConfig, 'retryOn'>>

/**
 * Default retry configuration
 */
export const DEFAULT_RETRY_CONFIG: NormalizedRetryConfig = {
  limit: 0,
  methods: ['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE'],
  statusCodes: [408, 429, 500, 502, 503, 504],
  delay: 1000,
  backoff: 'exponential',
  maxDelay: 30000,
  jitter: false,
  retryCondition: () => true,
  onRetry: () => {},
}

/**
 * Normalize retry config
 * Accepts number (limit) or RetryConfig object
 */
export function normalizeRetryConfig(
  config: number | RetryConfig | undefined
): NormalizedRetryConfig {
  if (config === undefined || config === 0) {
    return { ...DEFAULT_RETRY_CONFIG, limit: 0 }
  }

  if (typeof config === 'number') {
    return { ...DEFAULT_RETRY_CONFIG, limit: config }
  }

  const { retryOn, ...rest } = config
  const normalized: NormalizedRetryConfig = { ...DEFAULT_RETRY_CONFIG }
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined) {
      ;(normalized as unknown as Record<string, unknown>)[key] = value
    }
  }
  normalized.methods = (config.methods ?? DEFAULT_RETRY_CONFIG.methods).map(
    (method) => method.toUpperCase() as HttpMethod
  )
  // `retryOn` is the documented alias of `statusCodes`.
  normalized.statusCodes = config.statusCodes ?? retryOn ?? DEFAULT_RETRY_CONFIG.statusCodes
  return normalized
}

/**
 * Calculate delay for retry attempt
 */
export function calculateDelay(
  attempt: number,
  config: Pick<NormalizedRetryConfig, 'delay' | 'backoff' | 'maxDelay'> & { jitter?: boolean }
): number {
  const { delay: baseDelay, backoff, maxDelay } = config

  let calculatedDelay: number

  if (backoff === 'linear') {
    // Linear: delay * attempt (1x, 2x, 3x, ...)
    calculatedDelay = baseDelay * attempt
  } else {
    // Exponential: delay * 2^(attempt-1) (1x, 2x, 4x, 8x, ...)
    calculatedDelay = baseDelay * Math.pow(2, attempt - 1)
  }

  // Apply max delay cap
  const capped = Math.min(calculatedDelay, maxDelay)

  // Full jitter: a random delay between 0 and the computed backoff
  return config.jitter ? Math.round(Math.random() * capped) : capped
}

/**
 * Check if error should trigger a retry
 */
export function shouldRetry(
  error: RequestError,
  attempt: number,
  config: NormalizedRetryConfig,
  method: HttpMethod
): boolean {
  // `attempt` is the number of failed attempts so far; `limit` is the
  // number of retries, so a request runs at most `limit + 1` times.
  if (attempt > config.limit) {
    return false
  }

  // Don't retry cancellations (caller initiated). Timeouts (ERR_TIMEOUT) are
  // not cancellations: they are retried below, like network errors.
  if (isCancelError(error)) {
    return false
  }

  // Check if method is retryable
  if (!config.methods.includes(method.toUpperCase() as HttpMethod)) {
    return false
  }

  // Check status code if available
  if (error.status !== undefined) {
    if (!config.statusCodes.includes(error.status)) {
      return false
    }
  } else if (
    error.code !== undefined &&
    error.code !== 'ERR_NETWORK' &&
    error.code !== 'ERR_TIMEOUT'
  ) {
    // Errors without a response are only retried when the transport failed
    // or timed out, not for configuration or interceptor errors.
    return false
  }

  // Apply custom retry condition
  if (!config.retryCondition(error)) {
    return false
  }

  return true
}

export interface RetryOptions {
  /** Caller signal; aborting it stops the backoff wait immediately */
  signal?: AbortSignal
  /** Return false when the request cannot be sent again (e.g. stream body) */
  canRetry?: () => boolean
}

/**
 * Execute a function with retry logic
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  retryConfig: number | RetryConfig | undefined,
  requestConfig: InternalRequestConfig,
  options: RetryOptions = {}
): Promise<T> {
  const config = normalizeRetryConfig(retryConfig)

  if (config.limit === 0) {
    // No retry configured
    return fn()
  }

  const signal = options.signal ?? requestConfig.signal
  let attempt = 0

  for (;;) {
    try {
      return await fn()
    } catch (error) {
      const requestError = error as RequestError

      attempt++

      // Check if we should retry; a callback's own error is not a request failure
      if (
        isCallbackError(error) ||
        signal?.aborted ||
        !shouldRetry(requestError, attempt, config, requestConfig.method) ||
        (options.canRetry && !options.canRetry())
      ) {
        throw requestError
      }

      // Honor Retry-After (seconds or HTTP date), capped by maxDelay
      const retryAfter = requestError.response
        ? getRetryAfterDelay(requestError.response)
        : undefined
      const retryDelay =
        retryAfter !== undefined
          ? Math.min(retryAfter, config.maxDelay)
          : calculateDelay(attempt, config)

      // Call onRetry callback
      config.onRetry(attempt, requestError, requestConfig)

      // Wait before retrying; an abort ends the wait immediately
      try {
        await abortableDelay(retryDelay, signal)
      } catch (reason) {
        throw createCancelError(reason, requestConfig)
      }
    }
  }
}

/**
 * Get retry delay from Retry-After header
 */
export function getRetryAfterDelay(response: Response): number | undefined {
  const retryAfter = response.headers.get('Retry-After')

  if (!retryAfter) {
    return undefined
  }

  const value = retryAfter.trim()

  // delay-seconds (RFC 9110: 1*DIGIT)
  if (/^\d+$/.test(value)) {
    return Number(value) * 1000 // Convert to milliseconds
  }

  // HTTP-date
  const date = Date.parse(value)
  if (!isNaN(date)) {
    const delay = date - Date.now()
    return delay > 0 ? delay : 0
  }

  return undefined
}
