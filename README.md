# RequestKit

<div align="center">

![RequestKit Logo](website/public/logo.svg)

**Zero-dependency HTTP client built on native fetch**

[![npm version](https://img.shields.io/npm/v/@oxog/requestkit.svg)](https://www.npmjs.com/package/@oxog/requestkit)
[![bundle size](https://img.shields.io/bundlephobia/minzip/@oxog/requestkit)](https://bundlephobia.com/package/@oxog/requestkit)
[![license](https://img.shields.io/npm/l/@oxog/requestkit.svg)](LICENSE)

[Documentation](https://requestkit.oxog.dev) | [Examples](https://requestkit.oxog.dev/examples) | [Playground](https://requestkit.oxog.dev/playground)

</div>

## Features

- **Zero Dependencies** - Built entirely on native fetch API
- **TypeScript First** - Full type safety with excellent DX
- **Interceptors** - Request/response interceptors like axios
- **Automatic Retry** - Idempotent methods only by default, exponential backoff, optional jitter, `Retry-After` support
- **Request Cancellation** - Cancel tokens and AbortController support
- **Progress Tracking** - Upload and download progress callbacks
- **React Hooks** - Built-in useQuery, useMutation, useInfiniteQuery
- **Small Bundle** - about 6 KB core, about 7 KB with the React adapter (minified + gzipped)

## Installation

```bash
npm install @oxog/requestkit

# or with yarn
yarn add @oxog/requestkit

# or with pnpm
pnpm add @oxog/requestkit
```

## Quick Start

```typescript
import { createClient } from '@oxog/requestkit'

// Create a client instance
const api = createClient({
  baseURL: 'https://api.example.com',
})

// Make requests
const users = await api.get<User[]>('/users')
const user = await api.post<User>('/users', { name: 'John' })
```

## Configuration

```typescript
const api = createClient({
  baseURL: 'https://api.example.com/v1',
  headers: {
    'Authorization': 'Bearer token',
  },
  timeout: 10000, // per attempt
  retry: {
    limit: 3, // up to 3 retries (4 attempts in total)
    delay: 1000,
    backoff: 'exponential',
  },
})
```

## Interceptors

```typescript
// Request interceptor (config.headers is a Headers instance)
api.interceptors.request.use((config) => {
  config.headers.set('X-Request-Id', crypto.randomUUID())
  return config
})

// Response interceptor
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.status === 401) {
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)
```

Request interceptors run in the order they were added; response interceptors run in reverse order. Like axios, success handlers only see responses that pass `validateStatus` (2xx by default); any other status goes to the error handlers as a `RequestError` with `status`, `data` and `response`. An error interceptor can recover by returning a `Response`, or replace the error by throwing: the caller receives the new error (as a `RequestError` whose `cause` is what you threw, with the original `status` and `response`).

## React Integration

```tsx
import { createClient } from '@oxog/requestkit'
import { RequestProvider, useQuery } from '@oxog/requestkit/react'

const client = createClient({
  baseURL: 'https://api.example.com',
})

function App() {
  return (
    <RequestProvider client={client}>
      <UserList />
    </RequestProvider>
  )
}

function UserList() {
  const { data, loading, error } = useQuery<User[]>('/users')

  if (loading) return <div>Loading...</div>
  if (error) return <div>Error: {error.message}</div>

  return (
    <ul>
      {data?.map(user => (
        <li key={user.id}>{user.name}</li>
      ))}
    </ul>
  )
}
```

## Available Hooks

### useQuery

Fetch data on component mount with automatic refetching.

```tsx
const { data, loading, error, refetch } = useQuery<User[]>('/users', {
  enabled: true,
  onSuccess: (data) => console.log('Fetched:', data),
})
```

### useMutation

Execute mutations with loading states.

```tsx
const { mutate, mutateAsync, loading } = useMutation<User, CreateUserInput>(
  (input) => client.post('/users', input),
  { onSuccess: (user) => console.log('Created:', user) }
)
```

### useInfiniteQuery

Fetch paginated data with infinite scroll.

```tsx
const { data, hasNextPage, fetchNextPage } = useInfiniteQuery<Page>(
  // The first page is requested with an undefined cursor
  (cursor) => (cursor === undefined ? '/items' : `/items?cursor=${cursor}`),
  { getNextPageParam: (page) => page.nextCursor }
)
```

## Error Handling

```typescript
import { isRequestError } from '@oxog/requestkit'

try {
  await api.get('/users/999')
} catch (error) {
  if (isRequestError(error)) {
    console.log('Status:', error.status)
    console.log('Data:', error.data)
  }
}
```

Errors thrown by your callbacks are not request failures. A client callback (`onRequest`, `onResponse`, `onError`, transforms, `validateStatus`, progress and retry callbacks, `paramsSerializer.encode`) rejects the request with your error unchanged, and the request is not retried; interceptors are the exception described under Interceptors. In the React hooks, a throwing `onSuccess` keeps the data and sets no error. An error from `onSuccess`, `onError` or `onSettled` rejects the call you await (`execute`, `mutateAsync`, `refetch`, `fetchNextPage`, ...); when nothing awaits it (on mount, polling, `mutate`), it is logged with `console.error`.

## Request Cancellation

```typescript
import { CancelToken, isCancelError } from '@oxog/requestkit'

const source = CancelToken.source()

api.get('/data', { cancelToken: source.token }).catch((error) => {
  if (isCancelError(error)) console.log(error.message) // 'Operation canceled'
})

// Cancel the request
source.cancel('Operation canceled')

// A native AbortSignal works too, together with `timeout`
const controller = new AbortController()
api.get('/data', { signal: controller.signal, timeout: 5000 }).catch(console.error)
controller.abort()
```

With `cancelable: true` a method resolves to `{ data, cancel }` (`CancelableRequest<T>`) instead of the data:

```typescript
const { data, cancel } = await api.get<User>('/users/1', { cancelable: true })
setTimeout(cancel, 1000)
const user = await data // User, or rejects with code 'ERR_CANCELED'
```

Caller cancellation rejects with `code: 'ERR_CANCELED'` (also while waiting between retries); a timeout rejects with `code: 'ERR_TIMEOUT'`. The timeout applies to each attempt, covers reading the response body (except for `responseType: 'stream'` and `'raw'`), and its timer is cleared as soon as the attempt settles.

## Progress Tracking

```typescript
await api.post('/upload', 'large text body', {
  onUploadProgress: (progress) => {
    console.log(`${progress.percent}% uploaded`)
  },
})
```

Upload progress streams string, `Blob`, `ArrayBuffer` and typed-array bodies, which requires a runtime that supports streaming request bodies (Node.js 18+, Chromium-based browsers over HTTP/2; Firefox and Safari do not support them). `FormData` and `URLSearchParams` bodies are sent as-is and report a single 100% event.

## API Reference

### createClient(config)

Creates a new HTTP client instance.

| Option | Type | Description |
|--------|------|-------------|
| `baseURL` | `string` | Base URL for all requests |
| `allowAbsoluteUrls` | `boolean` | Allow absolute/protocol-relative request URLs to bypass `baseURL` (default `true`) |
| `headers` | `Record<string, string>` | Default headers |
| `timeout` | `number` | Timeout per attempt in ms (`0` or `Infinity` = none) |
| `retry` | `RetryConfig` | Retry configuration |
| `transport` | `RequestTransport` | Execute the prepared request with a custom transport |
| `redirect` | `RequestRedirect` | Redirect mode |
| `validateStatus` | `(status: number) => boolean` | Custom status validation |
| `transformRequest` | `TransformFn \| TransformFn[]` | Transform the request data. A returned object or array is sent as JSON; a returned string, `Blob`, `ArrayBuffer`, typed array, `FormData`, `URLSearchParams` or `ReadableStream` is sent as the body (its `Content-Type` is derived from the value unless you set one); anything else keeps the original body |
| `responseType` | `'json' \| 'text' \| 'blob' \| 'arrayBuffer' \| 'stream' \| 'raw'` | Response type (default `'json'`) |

### Custom transports and redirects

Set `transport` on `createClient` or override it in a single request. The transport receives a fully prepared `Request` and returns a `Promise<Response>`. It should respect the request URL, abort signal, and redirect mode.

```typescript
const client = createClient({
  transport: request => fetch(request),
})

const response = await client.get<Response>('https://api.example.com/report', {
  redirect: 'manual',
  responseType: 'raw',
  validateStatus: () => true,
})
```

When the selected transport exposes an intermediate response, `responseType: 'raw'` and a status validator that accepts the response let the caller inspect it before reading the body. The default transport uses native fetch and its default redirect behavior.

### HTTP Methods

```typescript
api.get<T>(url, options?)          // Promise<T>
api.post<T>(url, data?, options?)  // Promise<T>
api.put<T>(url, data?, options?)   // Promise<T>
api.patch<T>(url, data?, options?) // Promise<T>
api.delete<T>(url, options?)       // Promise<T>
api.head(url, options?)            // Promise<void>: resolves to undefined
api.options(url, options?)         // Promise<void>: resolves to undefined for an empty body
api.request<T>(url, options?)      // or api.request<T>({ url, method, ... })
```

`T` describes the parsed response body. Two options change what a method resolves to, and the return type follows them:

| Option | Resolves to |
|--------|-------------|
| `raw: true` | `RequestResponse<T>`: `{ data, status, statusText, headers, config, request, ok }` |
| `cancelable: true` | `CancelableRequest<T>`: `{ data: Promise<T>, cancel() }` |
| both | `CancelableRequest<RequestResponse<T>>` |

`head` and `options` take no type parameter; use `raw: true` to read their status and headers:

```typescript
const res = await api.head('/users', { raw: true })
res.status                       // 200
res.headers.get('x-total-count') // e.g. '42'
```

### RetryConfig

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `limit` | `number` | `0` | Number of retries after the first attempt (`retry: 3` is shorthand for `{ limit: 3 }`) |
| `delay` | `number` | `1000` | Initial delay in ms |
| `backoff` | `'linear' \| 'exponential'` | `'exponential'` | `linear`: delay × n, `exponential`: delay × 2^(n-1) |
| `jitter` | `boolean` | `false` | Randomize each delay between 0 and the computed value |
| `maxDelay` | `number` | `30000` | Maximum delay, also caps a server's `Retry-After` |
| `methods` | `HttpMethod[]` | `['GET', 'HEAD', 'OPTIONS', 'PUT', 'DELETE']` | Methods that may be retried (POST and PATCH are not, by default) |
| `statusCodes` / `retryOn` | `number[]` | `[408, 429, 500, 502, 503, 504]` | Status codes to retry |
| `retryCondition` | `(error) => boolean` | - | Extra check before each retry |
| `onRetry` | `(attempt, error, config) => void` | - | Called before each retry |

Network errors and timeouts are retried for the allowed methods; other 4xx responses, cancellations and interceptor errors are not. A `Retry-After` header (seconds or HTTP date) replaces the computed delay. A request whose body is a `ReadableStream` is never retried, because the stream cannot be sent twice.

## Security notes

- **Absolute URLs**: a request URL such as `https://other.example/x` or `//other.example/x` bypasses `baseURL` and still carries the client's default headers (for example `Authorization`). If paths can come from user input, create the client with `allowAbsoluteUrls: false`; such requests then reject with `ERR_BAD_REQUEST` before anything is sent.
- **Redirects** are followed by the runtime's `fetch`. Per the Fetch standard, Node.js 18+ (undici) drops `Authorization` and `Cookie` when a redirect leaves the original origin; use `redirect: 'manual'` to handle redirects yourself.
- **Errors**: `error.config`, `error.request` and `error.response` stay available but are non-enumerable, so logging (`console.log(error)`) or `JSON.stringify(error)` does not print request headers.

## Browser Support

RequestKit works in all modern browsers that support the fetch API:

- Chrome 42+
- Firefox 39+
- Safari 10.1+
- Edge 14+

For older browsers, you may need a fetch polyfill.

## License

MIT
