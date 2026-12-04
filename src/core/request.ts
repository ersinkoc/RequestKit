/**
 * Request execution core
 */

import type {
  ClientConfig,
  RequestOptions,
  RequestTransport,
  InternalRequestConfig,
  HttpMethod,
  TransformFn,
} from '../types.js'
import { combineURLs, buildURL, isAbsoluteURL } from '../utils/url.js'
import { deepMerge } from '../utils/merge.js'
import {
  isFunction,
  isArray,
  isPlainObject,
  isStream,
  isString,
  isBlob,
  isFormData,
  isArrayBuffer,
  isArrayBufferView,
  isURLSearchParams,
} from '../utils/is.js'
import { getContentType, serializeBody, shouldHaveBody } from '../serializers/body.js'
import { mergeHeaders, normalizeHeaders, setHeaderIfMissing } from '../serializers/headers.js'
import { isHeaders } from '../utils/is.js'
import { createError } from './error.js'
import { applyParamsSerializer } from '../serializers/params.js'
import { wrapBodyWithProgress } from '../features/progress.js'
import { guardCallback } from './callback.js'

/**
 * Default configuration
 */
export const DEFAULT_CONFIG: Partial<ClientConfig> = {
  timeout: 0,
  responseType: 'json',
  validateStatus: (status: number) => status >= 200 && status < 300,
}

/**
 * Build the full URL from config
 */
export function buildFullURL(config: InternalRequestConfig): string {
  let url = config.url

  if (config.allowAbsoluteUrls === false && isAbsoluteURL(url)) {
    // Absolute and protocol-relative URLs would send the default headers
    // (e.g. Authorization) to whatever host the URL names.
    throw createError(
      `Absolute URL "${url}" is not allowed (allowAbsoluteUrls: false)`,
      config,
      'ERR_BAD_REQUEST'
    )
  }

  // Combine with base URL if not absolute
  if (config.baseURL && !isAbsoluteURL(url)) {
    url = combineURLs(config.baseURL, url)
  }

  // Add query params
  if (config.params) {
    const serializedParams = applyParamsSerializer(config.params, config.paramsSerializer)
    url = buildURL(url, serializedParams)
  }

  return url
}

/**
 * Apply request transforms to data
 */
export function applyRequestTransform(
  data: unknown,
  transforms: TransformFn | TransformFn[] | undefined,
  headers: Headers
): unknown {
  if (!transforms) {
    return data
  }

  const transformArray = isArray(transforms) ? transforms : [transforms]
  let result = data

  for (const transform of transformArray) {
    if (isFunction(transform)) {
      result = guardCallback(transform)(result, headers)
    }
  }

  return result
}

/** Values fetch accepts as a request body as-is */
function isBodyInit(value: unknown): value is BodyInit {
  return (
    isString(value) ||
    isBlob(value) ||
    isFormData(value) ||
    isArrayBuffer(value) ||
    isArrayBufferView(value) ||
    isURLSearchParams(value) ||
    isStream(value)
  )
}

/**
 * Merge request options with defaults
 */
export function mergeConfig(
  defaults: ClientConfig,
  options: RequestOptions & { url?: string } = {}
): InternalRequestConfig {
  // Start with defaults
  const merged = deepMerge<ClientConfig>(DEFAULT_CONFIG, defaults, options)

  // Merge headers specially
  const headers = mergeHeaders(defaults.headers, options.headers)

  // Build internal config
  const config: InternalRequestConfig = {
    ...merged,
    url: options.url ?? '',
    method: (options.method ?? 'GET').toUpperCase() as HttpMethod,
    headers,
    baseURL: defaults.baseURL,
  }

  return config
}

/**
 * Prepare request for execution
 * Returns Request object ready for fetch
 */
export function prepareRequest(config: InternalRequestConfig): Request {
  // Interceptors may assign a plain object (or array) instead of Headers.
  if (!isHeaders(config.headers)) {
    config.headers = normalizeHeaders(config.headers)
  }

  // Build full URL
  const url = buildFullURL(config)

  // Serialize body
  let body: BodyInit | undefined
  let contentType: string | undefined
  let transformedBody = false

  if (shouldHaveBody(config.method)) {
    const serialized = serializeBody(config)
    body = serialized.body

    // Apply request transform if body is an object
    if (body && config.transformRequest) {
      const transformed = applyRequestTransform(
        isPlainObject(config.body) || isPlainObject(config.json)
          ? (config.json ?? config.body)
          : body,
        config.transformRequest,
        config.headers
      )

      // A new object is sent as JSON; a string or other body type is sent as
      // returned (like axios). Anything else keeps the original body.
      if (transformed !== body) {
        if (isPlainObject(transformed) || isArray(transformed)) {
          body = JSON.stringify(transformed)
          contentType = 'application/json;charset=UTF-8'
        } else if (isBodyInit(transformed)) {
          body = transformed
          // undefined for FormData: fetch sets multipart/form-data with its boundary
          contentType = getContentType(transformed)
          transformedBody = true
        }
      }
    }

    if (!transformedBody) contentType = contentType ?? serialized.contentType
  }

  // Set content type if determined and not already set
  if (contentType) {
    setHeaderIfMissing(config.headers, 'Content-Type', contentType)
  }

  if (body !== undefined && config.onUploadProgress) {
    body = wrapBodyWithProgress(body, guardCallback(config.onUploadProgress))
  }

  // Node requires an explicit duplex mode when the prepared body is a stream.
  const fetchOptions: RequestInit & { duplex?: 'half' } = {
    method: config.method,
    headers: config.headers,
    body,
    signal: config.signal,
    credentials: config.credentials,
    cache: config.cache,
    mode: config.mode,
    redirect: config.redirect,
  }
  if (isStream(body)) {
    fetchOptions.duplex = 'half'
  }

  return new Request(url, fetchOptions)
}

/**
 * Execute the prepared request with the selected transport.
 */
export async function executeFetch(
  request: Request,
  transport?: RequestTransport
): Promise<Response> {
  return transport ? transport(request) : fetch(request)
}
