import CodeBlock from '../../components/CodeBlock'

const createClientApi = `// Factory function to create an HTTP client
function createClient(config?: ClientConfig): RequestClient

interface ClientConfig {
  baseURL?: string
  allowAbsoluteUrls?: boolean // default: true
  headers?: HeadersInit | Record<string, string>
  timeout?: number            // per attempt, ms (0 = none)
  retry?: number | RetryConfig
  responseType?: 'json' | 'text' | 'blob' | 'arrayBuffer' | 'stream' | 'raw'
  credentials?: RequestCredentials
  cache?: RequestCache
  mode?: RequestMode
  redirect?: RequestRedirect
  transport?: (request: Request) => Promise<Response>
  paramsSerializer?: {
    encode?: (params: Record<string, unknown>) => string
    arrayFormat?: 'indices' | 'brackets' | 'repeat' | 'comma'
  }
  validateStatus?: (status: number) => boolean
  transformRequest?: TransformFn | TransformFn[]
  transformResponse?: TransformFn | TransformFn[]
  onRequest?: RequestHook
  onResponse?: ResponseHook
  onError?: ErrorHook
}`

const requestClientApi = `interface RequestClient {
  // HTTP methods: resolve to the parsed response body.
  // cancelable: true and raw: true change the result, and the return type
  // follows them (simplified here; the overloads cover every method):
  //   { cancelable: true }            -> Promise<CancelableRequest<T>>
  //   { raw: true }                   -> Promise<RequestResponse<T>>
  //   { cancelable: true, raw: true } -> Promise<CancelableRequest<RequestResponse<T>>>
  get<T = unknown>(url: string, options?: RequestOptions): Promise<T>
  post<T = unknown>(url: string, body?: unknown, options?: RequestOptions): Promise<T>
  put<T = unknown>(url: string, body?: unknown, options?: RequestOptions): Promise<T>
  patch<T = unknown>(url: string, body?: unknown, options?: RequestOptions): Promise<T>
  delete<T = unknown>(url: string, options?: RequestOptions): Promise<T>
  head(url: string, options?: RequestOptions): Promise<void>    // resolves to undefined
  options(url: string, options?: RequestOptions): Promise<void> // undefined for an empty body

  // Generic request
  request<T = unknown>(url: string, options?: RequestOptions): Promise<T>
  request<T = unknown>(options: RequestOptions & { url: string }): Promise<T>

  // Interceptors
  interceptors: {
    request: InterceptorManager<InternalRequestConfig>
    response: InterceptorManager<Response>
  }

  // Configuration (read on every request)
  defaults: ClientConfig

  // New client with merged config and copied interceptors
  extend(config: ClientConfig): RequestClient
  clone(): RequestClient
}`

const requestOptionsApi = `// All ClientConfig options except baseURL, plus:
interface RequestOptions extends Omit<ClientConfig, 'baseURL'> {
  method?: HttpMethod
  params?: Record<string, unknown> | URLSearchParams

  // Body (post/put/patch send plain objects as json automatically)
  body?: BodyInit | Record<string, unknown>
  json?: Record<string, unknown>
  form?: Record<string, unknown> | FormData

  // Cancellation
  signal?: AbortSignal
  cancelToken?: CancelToken // from CancelToken.source()

  // Progress tracking
  onUploadProgress?: (progress: Progress) => void
  onDownloadProgress?: (progress: Progress) => void

  // Resolve to { data, status, statusText, headers, config, ok } instead of data
  raw?: boolean

  // Resolve to { data: Promise<T>, cancel() } (CancelableRequest<T>)
  cancelable?: boolean
}`

const retryConfigApi = `interface RetryConfig {
  limit: number                // retries after the first attempt
  delay?: number               // default: 1000
  backoff?: 'linear' | 'exponential' // default: 'exponential'
  maxDelay?: number            // default: 30000, also caps Retry-After
  jitter?: boolean             // default: false
  methods?: HttpMethod[]       // default: GET, HEAD, OPTIONS, PUT, DELETE
  statusCodes?: number[]       // default: 408, 429, 500, 502, 503, 504
  retryOn?: number[]           // alias of statusCodes
  retryCondition?: (error: RequestError) => boolean
  onRetry?: (attempt: number, error: RequestError, config: InternalRequestConfig) => void
}`

const progressApi = `interface Progress {
  loaded: number
  total: number
  percent: number
}`

const cancelTokenApi = `import { CancelToken, isCancelError } from '@oxog/requestkit'

// Create a cancel token
const source = CancelToken.source()

// Use the token
api.get('/data', { cancelToken: source.token }).catch((error) => {
  if (isCancelError(error)) console.log('canceled') // code: 'ERR_CANCELED'
})

// Cancel the request
source.cancel('Operation canceled')

// Check if the token was canceled
source.token.reason?.message // 'Operation canceled'`

const interceptorApi = `interface InterceptorManager<T> {
  // Add interceptor, returns ID
  use(
    onFulfilled?: (value: T) => T | Promise<T>,
    // Return a Response to recover; throw to replace the error
    onRejected?: (error: RequestError) => unknown
  ): number

  // Remove interceptor by ID
  eject(id: number): void

  // Remove all interceptors
  clear(): void
}`

const requestErrorApi = `interface RequestError extends Error {
  name: 'RequestError'
  message: string
  status?: number
  statusText?: string
  data?: unknown
  code?: 'ERR_NETWORK' | 'ERR_TIMEOUT' | 'ERR_CANCELED' | 'ERR_BAD_REQUEST' | 'ERR_BAD_RESPONSE'
  config: InternalRequestConfig // non-enumerable
  request?: Request             // non-enumerable
  response?: Response           // non-enumerable
}

// Type guards / helpers
function isRequestError(error: unknown): error is RequestError
function isNetworkError(error: unknown): boolean // ERR_NETWORK
function isTimeoutError(error: unknown): boolean // ERR_TIMEOUT
function isCancelError(error: unknown): boolean  // ERR_CANCELED
function isClientError(error: unknown): boolean  // ERR_BAD_REQUEST
function isServerError(error: unknown): boolean  // ERR_BAD_RESPONSE`

const reactHooksApi = `// Provider
function RequestProvider(props: {
  client: RequestClient
  children: ReactNode
}): JSX.Element

// Hooks (must be used inside RequestProvider)
function useClient(): RequestClient

function useQuery<T = unknown>(
  url: string | (() => string | null),
  options?: RequestOptions & UseQueryOptions<T>
): UseQueryResult<T>

function useMutation<T = unknown, V = void>(
  mutationFn: (variables: V) => Promise<T>,
  options?: UseMutationOptions<T, V>
): UseMutationResult<T, V>

function useInfiniteQuery<T = unknown>(
  getUrl: (pageParam: unknown) => string, // undefined for the first page
  options: RequestOptions & UseInfiniteQueryOptions<T>
): UseInfiniteQueryResult<T>

function useRequest<T = unknown>(
  url: string,
  options?: RequestOptions & UseRequestOptions<T>
): UseRequestResult<T>`

const useQueryOptionsApi = `interface UseQueryOptions<T> {
  enabled?: boolean              // default: true
  staleTime?: number             // ms; stale data is refetched on focus/reconnect
  refetchOnWindowFocus?: boolean // default: false
  refetchOnReconnect?: boolean   // default: false
  refetchInterval?: number       // polling interval (ms)
  retry?: number | boolean       // default: 0
  onSuccess?: (data: T) => void
  onError?: (error: RequestError) => void
  /** @deprecated not implemented */
  cacheTime?: number
}

interface UseQueryResult<T> {
  data: T | undefined
  loading: boolean
  error: RequestError | null
  isStale: boolean
  isFetching: boolean
  refetch: () => Promise<void>
}`

const useMutationOptionsApi = `interface UseMutationOptions<T, V> {
  onSuccess?: (data: T, variables: V) => void
  onError?: (error: RequestError, variables: V) => void
  onSettled?: (data: T | undefined, error: RequestError | null, variables: V) => void
}

interface UseMutationResult<T, V> {
  data: T | undefined
  loading: boolean
  error: RequestError | null
  mutate: (variables: V) => void
  mutateAsync: (variables: V) => Promise<T>
  reset: () => void
}`

const useInfiniteQueryOptionsApi = `interface UseInfiniteQueryOptions<T> {
  getNextPageParam: (lastPage: T, pages: T[]) => unknown | undefined
  getPreviousPageParam?: (firstPage: T, pages: T[]) => unknown | undefined
  enabled?: boolean
  onSuccess?: (data: T[]) => void
  onError?: (error: RequestError) => void
  /** @deprecated not implemented */
  staleTime?: number
}

interface UseInfiniteQueryResult<T> {
  data: T[] | undefined
  loading: boolean
  error: RequestError | null
  isFetchingNextPage: boolean
  isFetchingPreviousPage: boolean
  hasNextPage: boolean
  hasPreviousPage: boolean
  fetchNextPage: () => Promise<void>
  fetchPreviousPage: () => Promise<void>
  refetch: () => Promise<void>
}`

export default function ApiReference() {
  return (
    <div className="p-8">
      <h1 className="text-3xl font-bold text-white">API Reference</h1>
      <p className="mt-4 text-slate-400">
        Complete API reference for RequestKit core and React adapter.
      </p>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Core API</h2>

        <h3 className="mt-8 text-xl font-semibold text-white">createClient</h3>
        <CodeBlock code={createClientApi} language="typescript" />

        <h3 className="mt-8 text-xl font-semibold text-white">RequestClient</h3>
        <CodeBlock code={requestClientApi} language="typescript" />

        <h3 className="mt-8 text-xl font-semibold text-white">RequestOptions</h3>
        <CodeBlock code={requestOptionsApi} language="typescript" />

        <h3 className="mt-8 text-xl font-semibold text-white">RetryConfig</h3>
        <CodeBlock code={retryConfigApi} language="typescript" />

        <h3 className="mt-8 text-xl font-semibold text-white">Progress</h3>
        <CodeBlock code={progressApi} language="typescript" />

        <h3 className="mt-8 text-xl font-semibold text-white">CancelToken</h3>
        <CodeBlock code={cancelTokenApi} language="typescript" />

        <h3 className="mt-8 text-xl font-semibold text-white">InterceptorManager</h3>
        <CodeBlock code={interceptorApi} language="typescript" />

        <h3 className="mt-8 text-xl font-semibold text-white">RequestError</h3>
        <CodeBlock code={requestErrorApi} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">React API</h2>

        <h3 className="mt-8 text-xl font-semibold text-white">Components & Hooks</h3>
        <CodeBlock code={reactHooksApi} language="typescript" />

        <h3 className="mt-8 text-xl font-semibold text-white">UseQueryOptions</h3>
        <CodeBlock code={useQueryOptionsApi} language="typescript" />

        <h3 className="mt-8 text-xl font-semibold text-white">UseMutationOptions</h3>
        <CodeBlock code={useMutationOptionsApi} language="typescript" />

        <h3 className="mt-8 text-xl font-semibold text-white">UseInfiniteQueryOptions</h3>
        <CodeBlock code={useInfiniteQueryOptionsApi} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Type Exports</h2>
        <p className="mt-4 text-slate-400">
          All types are exported from the main package:
        </p>
        <CodeBlock
          code={`import type {
  ClientConfig,
  RequestOptions,
  RequestClient,
  RequestResponse,
  RetryConfig,
  Progress,
  CancelTokenInterface, // type of CancelToken.source().token
  CancelTokenSource,
  RequestError,
  HttpMethod,
  InterceptorManager,
  InternalRequestConfig,
} from '@oxog/requestkit'

import type {
  UseQueryOptions,
  UseQueryResult,
  UseMutationOptions,
  UseMutationResult,
  UseInfiniteQueryOptions,
  UseInfiniteQueryResult,
  UseRequestOptions,
  UseRequestResult,
} from '@oxog/requestkit/react'`}
          language="typescript"
        />
      </section>
    </div>
  )
}
