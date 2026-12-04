/**
 * RequestKit Client Factory
 */

import type {
  ClientConfig,
  RequestOptions,
  RequestClient,
  Interceptors,
  InternalRequestConfig,
  RequestResponse,
  CancelableRequest,
  RequestError,
} from '../types.js'
import { deepMerge, deepClone } from '../utils/merge.js'
import { createInterceptorManager } from '../interceptors/manager.js'
import { applyRequestInterceptors } from '../interceptors/request.js'
import { applyResponseInterceptors, applyErrorInterceptors } from '../interceptors/response.js'
import { mergeConfig, prepareRequest, executeFetch, DEFAULT_CONFIG } from './request.js'
import { processResponse, isSuccessStatus } from './response.js'
import {
  createCancelError,
  createError,
  createNetworkError,
  createResponseError,
  isRequestError,
} from './error.js'
import { guardCallback, isCallbackError } from './callback.js'
import { isTimeoutAbortError, linkSignals } from '../features/timeout.js'
import { withRetry } from '../features/retry.js'
import { trackDownloadProgress } from '../features/progress.js'
import { cancelTokenToAbortController, makeCancelable } from '../features/cancel.js'
import { isHeaders, isPlainObject, isStream } from '../utils/is.js'
import { mergeHeaders, normalizeHeaders } from '../serializers/headers.js'

/** Largest delay timers accept; longer ones (or Infinity) would fire at once */
const MAX_TIMER_DELAY = 2 ** 31 - 1

/**
 * Create a new RequestKit client
 */
export function createClient(config: ClientConfig = {}): RequestClient {
  // Merge with defaults
  const defaults: ClientConfig = deepMerge(DEFAULT_CONFIG, config)

  // Create interceptor managers
  const requestInterceptors = createInterceptorManager<InternalRequestConfig>()
  const responseInterceptors = createInterceptorManager<Response>()

  // Interceptors object
  const interceptors: Interceptors = {
    request: requestInterceptors,
    response: responseInterceptors,
  }

  /**
   * Main request function
   */
  async function request<T = unknown>(
    urlOrOptions: string | (RequestOptions & { url: string }),
    options?: RequestOptions
  ): Promise<T | RequestResponse<T> | CancelableRequest<T>> {
    // Normalize arguments
    let mergedOptions: RequestOptions & { url?: string }

    if (typeof urlOrOptions === 'string') {
      mergedOptions = { ...options, url: urlOrOptions }
    } else {
      mergedOptions = urlOrOptions
    }

    // Create internal config
    let internalConfig = mergeConfig(defaults, mergedOptions)

    // Apply onRequest hook from config
    if (defaults.onRequest) {
      const result = defaults.onRequest(internalConfig)
      internalConfig = result instanceof Promise ? await result : result
    }

    // Apply request interceptors
    try {
      internalConfig = await applyRequestInterceptors(internalConfig, requestInterceptors)
    } catch (error) {
      defaults.onError?.(error as RequestError)
      throw error
    }

    // Interceptors may assign a plain object instead of a Headers instance
    if (!isHeaders(internalConfig.headers)) {
      internalConfig.headers = normalizeHeaders(internalConfig.headers)
    }

    // Caller-side cancellation: user signal, `cancelable` handle, cancel token
    const cancelable = mergedOptions.cancelable
    const abortController = cancelable ? new AbortController() : undefined
    const tokenController = internalConfig.cancelToken
      ? cancelTokenToAbortController(internalConfig.cancelToken)
      : undefined
    const caller = linkSignals(
      internalConfig.signal,
      abortController?.signal,
      tokenController?.signal
    )
    const callerSignal = caller.signal
    internalConfig.signal = callerSignal

    const timeout = internalConfig.timeout
    // Streaming results are read after the request settles, so the caller's
    // signal must stay linked to the body for those response types.
    const responseType = internalConfig.responseType
    const keepLinked = responseType === 'stream' || responseType === 'raw'

    // Run one attempt; each attempt gets its own timeout
    const executeRequest = async (): Promise<T | RequestResponse<T>> => {
      let fetchRequest: Request | undefined
      let timer: ReturnType<typeof setTimeout> | undefined
      let timeoutController: AbortController | undefined

      // Infinity means no timeout; longer finite values are capped at the timer maximum
      if (timeout && timeout > 0 && timeout !== Infinity) {
        const controller = new AbortController()
        timeoutController = controller
        timer = setTimeout(
          () => {
            controller.abort(new DOMException(`Request timeout after ${timeout}ms`, 'TimeoutError'))
          },
          Math.min(timeout, MAX_TIMER_DELAY)
        )
      }
      const attemptSignal = linkSignals(callerSignal, timeoutController?.signal)
      const attemptConfig: InternalRequestConfig = {
        ...internalConfig,
        signal: attemptSignal.signal,
      }

      try {
        try {
          if (callerSignal?.aborted) {
            throw callerSignal.reason
          }

          fetchRequest = prepareRequest(attemptConfig)

          let response = await executeFetch(fetchRequest, attemptConfig.transport)

          // Handle download progress
          if (attemptConfig.onDownloadProgress) {
            response = trackDownloadProgress(
              response,
              guardCallback(attemptConfig.onDownloadProgress)
            )
          }

          // Apply onResponse hook from config
          if (defaults.onResponse) {
            const result = guardCallback(defaults.onResponse)(response)
            response = result instanceof Promise ? await result : result
          }

          // Validate status first: like axios, a failed status goes to the
          // error handlers only, success handlers see accepted responses.
          const validateStatus = attemptConfig.validateStatus ?? DEFAULT_CONFIG.validateStatus
          if (!isSuccessStatus(response.status, validateStatus && guardCallback(validateStatus))) {
            throw await createResponseError(response, attemptConfig, fetchRequest)
          }

          // Apply response interceptors
          response = await applyResponseInterceptors(response, responseInterceptors, attemptConfig)

          // Process response (body is read while the timeout still applies)
          return await processResponse<T>(response, attemptConfig, fetchRequest)
        } catch (caught) {
          // A callback's own error rejects the request unchanged (see callback.ts);
          // fetch reports one thrown while sending a streamed body as the cause.
          if (isCallbackError(caught)) {
            throw caught
          }
          const cause = (caught as { cause?: unknown } | null)?.cause
          if (isCallbackError(cause)) {
            throw cause
          }

          let error: RequestError
          if (isRequestError(caught)) {
            error = caught
          } else if (timeoutController?.signal.aborted && !callerSignal?.aborted) {
            error = createError(
              `Request timeout after ${timeout}ms`,
              attemptConfig,
              'ERR_TIMEOUT',
              fetchRequest,
              undefined,
              undefined,
              caught
            )
          } else if (callerSignal?.aborted) {
            error = createCancelError(callerSignal.reason, attemptConfig, fetchRequest)
          } else {
            error = createNetworkError(caught as Error, attemptConfig, fetchRequest)
            if (isTimeoutAbortError(caught)) {
              error.code = 'ERR_TIMEOUT'
              if (timeout && timeout > 0) {
                error.message = `Request timeout after ${timeout}ms`
              }
            }
          }

          if (defaults.onError) {
            guardCallback(defaults.onError)(error)
          }

          // Error interceptors may recover with a Response or replace the error
          const recovered = await applyErrorInterceptors(error, responseInterceptors, attemptConfig)
          return await processResponse<T>(recovered, attemptConfig, fetchRequest)
        }
      } finally {
        clearTimeout(timer)
        if (!keepLinked) {
          attemptSignal.cleanup()
        }
      }
    }

    // Apply retry logic; a stream body cannot be sent twice
    const retryConfig = internalConfig.retry
    const resultPromise = withRetry(executeRequest, retryConfig, internalConfig, {
      signal: callerSignal,
      canRetry: () => !isStream(internalConfig.body),
    })
    if (!keepLinked) {
      resultPromise.then(caller.cleanup, caller.cleanup)
    }

    // Return cancelable if requested
    if (cancelable && abortController) {
      return makeCancelable(resultPromise as Promise<T>, abortController)
    }

    return resultPromise
  }

  /**
   * HTTP method shortcuts
   */
  function get<T = unknown>(url: string, options?: RequestOptions): Promise<T> {
    return request<T>(url, { ...options, method: 'GET' }) as Promise<T>
  }

  function post<T = unknown>(url: string, body?: unknown, options?: RequestOptions): Promise<T> {
    const opts: RequestOptions = { ...options, method: 'POST' }
    if (body !== undefined) {
      if (isPlainObject(body)) {
        opts.json = body
      } else {
        opts.body = body as BodyInit
      }
    }
    return request<T>(url, opts) as Promise<T>
  }

  function put<T = unknown>(url: string, body?: unknown, options?: RequestOptions): Promise<T> {
    const opts: RequestOptions = { ...options, method: 'PUT' }
    if (body !== undefined) {
      if (isPlainObject(body)) {
        opts.json = body
      } else {
        opts.body = body as BodyInit
      }
    }
    return request<T>(url, opts) as Promise<T>
  }

  function patch<T = unknown>(url: string, body?: unknown, options?: RequestOptions): Promise<T> {
    const opts: RequestOptions = { ...options, method: 'PATCH' }
    if (body !== undefined) {
      if (isPlainObject(body)) {
        opts.json = body
      } else {
        opts.body = body as BodyInit
      }
    }
    return request<T>(url, opts) as Promise<T>
  }

  function del<T = unknown>(url: string, options?: RequestOptions): Promise<T> {
    return request<T>(url, { ...options, method: 'DELETE' }) as Promise<T>
  }

  function head(url: string, options?: RequestOptions): Promise<void> {
    return request<void>(url, { ...options, method: 'HEAD' }) as Promise<void>
  }

  function options_(url: string, options?: RequestOptions): Promise<void> {
    return request<void>(url, { ...options, method: 'OPTIONS' }) as Promise<void>
  }

  /**
   * Create an extended client with merged config
   */
  function extend(extendConfig: ClientConfig): RequestClient {
    const mergedConfig = deepMerge<ClientConfig>(defaults, extendConfig)
    // Headers may be Headers instances, which deepMerge would replace wholesale
    if (defaults.headers || extendConfig.headers) {
      mergedConfig.headers = mergeHeaders(defaults.headers, extendConfig.headers)
    }
    const extendedClient = createClient(mergedConfig)

    // Copy interceptors
    requestInterceptors.forEach((handler) => {
      extendedClient.interceptors.request.use(handler.fulfilled, handler.rejected)
    })
    responseInterceptors.forEach((handler) => {
      extendedClient.interceptors.response.use(handler.fulfilled, handler.rejected)
    })

    return extendedClient
  }

  /**
   * Clone the client
   */
  function clone(): RequestClient {
    const clonedConfig = deepClone(defaults)
    const clonedClient = createClient(clonedConfig)

    // Copy interceptors
    requestInterceptors.forEach((handler) => {
      clonedClient.interceptors.request.use(handler.fulfilled, handler.rejected)
    })
    responseInterceptors.forEach((handler) => {
      clonedClient.interceptors.response.use(handler.fulfilled, handler.rejected)
    })

    return clonedClient
  }

  // Build and return client
  const client: RequestClient = {
    request,
    get,
    post,
    put,
    patch,
    delete: del,
    // Runtime results follow `cancelable`/`raw`; the overloads in RequestClient describe them
    head: head as RequestClient['head'],
    options: options_ as RequestClient['options'],
    interceptors,
    defaults,
    extend,
    clone,
  }

  return client
}
