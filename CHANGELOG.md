# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- `useQuery`: an `onSuccess` that throws made the hook retry a request that had succeeded, and each successful retry reset the retry counter, so the query refetched about once a second forever. In `useRequest`, `useMutation` and `useInfiniteQuery` the same error turned the hook into an error state, called `onError` (and `onSettled` as a failure) and was then dropped. A throwing callback no longer changes the hook state or triggers a retry: an awaited call (`execute`, `mutateAsync`, `refetch`, `fetchNextPage`, `fetchPreviousPage`) rejects with the error, and on mount, polling or `mutate()` it is logged with `console.error` (`[@oxog/requestkit]` prefix) instead of being swallowed or left as an unhandled rejection; the same goes for a throwing `onError` or `onSettled`. `onSettled` still runs when `onSuccess` or `onError` throws.
- An error thrown by a client callback during a request (`onResponse`, `validateStatus`, `transformRequest`, `transformResponse`, `onUploadProgress`, `onDownloadProgress`, `paramsSerializer.encode`) was reported as a network error (`ERR_NETWORK`, original error lost) and retried; a throwing `onError` hook also caused retries. The request now rejects with the callback's own error, without retrying and without passing it to the `onError` hook or error interceptors. Interceptor errors are unchanged.

## [1.4.3] - 2026-12-04

### Fixed

- `useQuery({ refetchInterval })` with `Infinity` or a value above 2147483647 ms (about 24.8 days) refetched every millisecond, because timers run such delays at once. `Infinity` now means no polling (as `timeout: Infinity` means no timeout), and longer intervals are capped at the timer maximum.
- `delay(ms)` resolved after about 1 ms for `Infinity` or a value above 2147483647 ms. It is now capped at the timer maximum, as `abortableDelay()` already was.

## [1.4.2] - 2026-12-03

### Fixed

- `parseHeaders()` silently dropped a header named `__proto__` (a valid HTTP header name): the assignment hit the prototype setter. It is now kept as an own property, as `parseParams()` already does for query keys.
- `useMutation`: a mutation that was superseded by a newer `mutate()`/`mutateAsync()` call, or cancelled by `reset()`, could still write its late result or error into the hook state (the abort never reaches `mutationFn`), overwriting the newer mutation's data or bringing back data after `reset()`. Only the current mutation now updates state; callbacks and the returned promise are unchanged.

## [1.4.1] - 2026-12-02

### Documentation

- README examples are now tested (`tests/readme/`): every code block runs against a fake `fetch` (React examples render in jsdom) and its output is checked, and a drift guard fails when the README changes without the test. All examples compiled and behaved as documented; no README change was needed.

## [1.4.0] - 2026-12-02

### Changed

- Response interceptors follow axios: success handlers now run only for responses that pass
  `validateStatus` (2xx by default). A response with any other status goes straight to the error
  handlers as a `RequestError` (with `status`, `data` and `response`); before, success handlers
  saw it first. Code that inspected `response.status` for errors in a success handler should move
  that logic to the error handler, or widen `validateStatus`.
- `transformRequest` can return the body itself, as in axios: a returned string, `Blob`,
  `ArrayBuffer`, typed array, `FormData`, `URLSearchParams` or `ReadableStream` is sent as the
  request body (before, anything but a plain object was ignored). Its `Content-Type` is derived
  from the value (`text/plain;charset=UTF-8` for strings) unless the request sets one. A returned
  array is now sent as JSON, like an object.

## [1.3.1] - 2026-12-02

### Fixed

- `timeout: Infinity`, or any timeout above 2147483647 ms (about 24.8 days), aborted the request
  almost immediately with `ERR_TIMEOUT`, because timers fire at once for such delays. `Infinity` now
  means no timeout and longer values are capped at the timer maximum. The same applies to the wait
  between retries (a far `Retry-After` with `maxDelay: Infinity` no longer retries at once).
- When a response interceptor's success handler threw, the `rejected` handler of that interceptor
  ran twice (once in the chain, once as an error interceptor). Each `rejected` handler now runs once
  per error.
- `parseParams()` returned `{ constructor: [Function, 'a'] }` for `constructor=a` (likewise
  `toString`, `hasOwnProperty`, ...) and replaced the result's prototype for `__proto__` keys. These
  names are now ordinary own keys.

## [1.3.0] - 2026-12-02

### Added

- `typesVersions` for TypeScript projects with `moduleResolution: "node"`
  (node10), which ignores `exports`: `@oxog/requestkit/react` now resolves to
  its type declarations there.

### Changed

- `@types/react` (`>=17.0.0`) is declared as an optional peer dependency: the
  declarations of `@oxog/requestkit/react` import `react`, so TypeScript users of
  the React adapter need it. npm does not install optional peers; the runtime is
  unchanged.
- `engines.node` is written as `>=18` (was `>=18.0.0`; same range).
- Type declarations: `getNextPageParam` / `getPreviousPageParam` of
  `UseInfiniteQueryOptions` return `unknown` instead of `unknown | undefined`
  (the same type).
- Tooling: adopted oxog-standard (ESLint 10 with typescript-eslint type-checked
  rules, TypeScript 5.9, tsup 8.5, publint and Are The Types Wrong in
  `test:package`, managed CI and tag-triggered npm Trusted Publishing; `rimraf`
  is no longer a dev dependency). Lint fixes in the sources do not change
  behaviour: fire-and-forget promises in the React hooks, the progress streams
  and `CancelToken` are marked with `void`, and redundant type assertions were
  removed.

## [1.2.1] - 2026-12-01

### Fixed

- TypeScript: `cancelable: true` resolves to `{ data, cancel }` but every method was typed `Promise<T>`, so `const { data, cancel } = await api.get<User>(url, { cancelable: true })` did not compile without a cast. Methods are now typed `Promise<CancelableRequest<T>>` for `cancelable: true`.
- TypeScript: `raw: true` resolves to a `RequestResponse` (`data`, `status`, `headers`, ...) but was typed `Promise<T>`. Methods are now typed `Promise<RequestResponse<T>>` for `raw: true`, and `Promise<CancelableRequest<RequestResponse<T>>>` with both options. The documented workaround `get<RequestResponse<User>>(url, { raw: true })` keeps its type. Runtime behavior is unchanged; options that are not literally `true` (for example a variable typed `RequestOptions`, or `any`) still give `Promise<T>`.
- README: `responseType` lists the real values (`'arrayBuffer'`, not `'arraybuffer'`, plus `'stream'` and `'raw'`); `head` and `options` are documented as what they are (no type parameter, resolve to `undefined`); `cancelable: true` and `raw: true` are documented; documentation links point to https://requestkit.oxog.dev.
- A source comment in the retry code said timeouts are not retried. They are (for the allowed methods), as documented.

## [1.2.0] - 2026-11-30

This release also contains the changes listed under 1.1.0, which was never published to npm (the previous npm release is 1.0.0).

### Fixed

- `retry.limit` now means the number of retries, as documented: `retry: 3` makes up to 4 attempts. Before, a request ran at most `limit` times, so `retry: 1` never retried.
- The documented `retry.retryOn` option was ignored; it now works as an alias of `statusCodes`.
- `Retry-After` response headers (seconds or HTTP date) are honored, capped by `maxDelay`. Malformed values such as `12abc` are ignored instead of being read as 12 seconds.
- The README `CancelToken` example did nothing: `cancelToken` was not a request option. Cancel tokens now abort the request (also when already canceled) and reject with `ERR_CANCELED`.
- Cancelling through `cancelable: true` (`cancel()`) or `AbortController.abort(reason)` with a custom reason was reported as `ERR_NETWORK` (and could be retried); it is now `ERR_CANCELED` with the reason's message.
- Aborting while a retry is waiting for its backoff delay rejected only after the full delay; it now rejects immediately with `ERR_CANCELED`.
- The timeout timer was never cleared, so a successful request with `timeout: 30000` kept a Node.js process alive for 30 seconds. Timers are now cleared as soon as each attempt settles.
- Listeners added to a caller's `AbortSignal` were never removed, so a long-lived signal reused across requests accumulated one listener per request.
- A request whose body is a `ReadableStream` is no longer retried (the stream was already consumed, so the retry failed with a misleading error).
- Configuration and interceptor errors without a response (for example `ERR_BAD_REQUEST`) are no longer retried; only network errors, timeouts and the configured status codes are.
- An error thrown by a response error interceptor was discarded and the original error rethrown. The new error now reaches the caller (as a `RequestError` with the thrown value as `cause` and the original `status`/`response`).
- An error thrown by a request interceptor rejected with a plain object instead of an `Error`; it is now a `RequestError` with `cause`.
- The README interceptor example (`config.headers = { ...config.headers, ... }`) silently dropped all default headers such as `Authorization` and crashed POST requests (`e.has is not a function`). Plain-object headers assigned by interceptors are now accepted, and the README shows `config.headers.set(...)`.
- `client.extend()` dropped the parent's headers when they were given as a `Headers` instance.
- An empty response body with a JSON content type resolved to `''`; it now resolves to `undefined`, like other empty bodies.
- `deepMerge`/`deepClone` (used for every client and request config) let a `__proto__` key replace the prototype of the merged object; `__proto__`, `constructor` and `prototype` keys are now ignored.
- `createParamsSerializer()` reported `arrayFormat: 'brackets'` while encoding arrays as `repeat`; it now reports `'repeat'`.
- `useQuery` kept a scheduled retry timer after unmount and sent the request anyway.

### Added

- `allowAbsoluteUrls: false` client/request option: absolute and protocol-relative URLs are rejected instead of bypassing `baseURL` with the default headers.
- `retry.jitter` option (full jitter, off by default).
- README sections on retry behavior and security (absolute URLs, redirects, error logging).

### Changed

- `timeout` now applies to each attempt and also covers reading the response body (except for `responseType: 'stream'` and `'raw'`). A timed-out idempotent request is retried when retries are enabled; previously one timer covered all attempts and a timeout ended the request.
- `error.config`, `error.request` and `error.response` are non-enumerable, so `console.log(error)` no longer prints request headers such as `Authorization`. They are still readable as properties.
- `getRetryAfterDelay()` returns `0` for a date in the past (retry now) instead of `undefined`.
- The React entry now shares code with the main entry through a common chunk instead of bundling its own copy.
- The README bundle-size claim is corrected (about 6 KB core, 7 KB with the React adapter, min+gzip).
- `cacheTime` (`useQuery`) and `staleTime` (`useInfiniteQuery`) are marked deprecated: they were never implemented.
- `package.json` exports `./package.json`; repository URLs use the GitHub repository's casing.

## [1.1.0] - 2026-11-30 (not published)

### Added

- Client and request options for a Fetch-compatible transport and redirect mode.
- Installed-package tests for the ESM and CommonJS entry points, React adapter and real HTTP response handling.

### Fixed

- Preserve caller cancellation when a request also exposes its own cancel handle.
- Track upload progress on the prepared request body so request transformations and redirect settings are preserved.

## [1.0.0] - 2025-12-29

### Added

- Initial release of RequestKit
- **Core HTTP Client**
  - All standard HTTP methods (GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS)
  - Factory pattern with `createClient()`
  - Configurable base URL, headers, and defaults
  - Request and response interceptors
  - Custom status validation
- **Retry Logic**
  - Automatic retry with configurable limits
  - Linear and exponential backoff strategies
  - Configurable retry conditions and status codes
  - `onRetry` callback for monitoring
- **Request Cancellation**
  - CancelToken pattern (Axios-compatible)
  - Native AbortController support
  - `cancelable` option for automatic abort controller
- **Progress Tracking**
  - Upload progress via `onUploadProgress`
  - Download progress via `onDownloadProgress`
- **TypeScript Support**
  - Full type definitions
  - Strict mode compatible
  - Generic response types
- **React Adapter** (`@oxog/requestkit/react`)
  - `RequestProvider` - Context provider
  - `useClient` - Access client instance
  - `useRequest` - Manual request execution
  - `useQuery` - Auto-fetching with caching
  - `useMutation` - Mutation handling
  - `useInfiniteQuery` - Paginated/infinite scroll
- **Serializers**
  - Query parameter serialization (brackets, repeat, comma formats)
  - Automatic JSON body serialization
  - FormData and URLSearchParams support
- **Utilities**
  - URL utilities (combineURLs, parseURL, isAbsoluteURL)
  - Deep merge and clone helpers
  - Type guards for common types
- **Documentation**
  - Comprehensive README
  - Documentation website with interactive playground

### Technical Details

- Zero runtime dependencies
- Built on native Fetch API
- ESM and CommonJS dual package
- Tree-shakeable exports
- Bundle size: ~20KB core, ~6.5KB React adapter (uncompressed)
- 355 tests with full coverage
