/**
 * README examples, verbatim. Every ```typescript / ```tsx block of README.md is
 * reproduced below between `README` markers (imports omitted: they are hoisted
 * to the top of this file and point at the package source) and run. Names the
 * examples take for granted (`api`, `client`, `User`, `Page`, ...) are declared
 * just before each block; hook snippets run inside a component. The drift
 * guard at the bottom fails when the README changes without this file.
 *
 * No network: the global `fetch` is the mock from tests/setup.ts, answered here
 * by a fake `api.example.com`.
 */
/* eslint-disable @typescript-eslint/no-unused-expressions -- the README shows `res.status` and `res.headers.get(...)` with their values */
/* eslint-disable @typescript-eslint/no-base-to-string, @typescript-eslint/restrict-template-expressions -- the README interpolates the (unknown-typed) page cursor as-is */
import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render, screen, waitFor, cleanup, act } from '@testing-library/react'
import { createClient, isRequestError, CancelToken, isCancelError } from '../../src'
import { RequestProvider, useQuery, useMutation, useInfiniteQuery } from '../../src/adapters/react'
import { mockFetch } from '../setup'

interface User {
  id: number
  name: string
}
interface CreateUserInput {
  name: string
}
interface Page {
  items: string[]
  nextCursor?: string
}

const USERS: User[] = [
  { id: 1, name: 'Ada' },
  { id: 2, name: 'Grace' },
]

const json = (value: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  })

/** A request that only ends when its signal aborts (a slow server). */
const hang = (request: Request) =>
  new Promise<Response>((_, reject) => {
    request.signal.addEventListener('abort', () => reject(request.signal.reason as Error))
  })

/** The fake https://api.example.com: every fetch goes through here. */
function serve() {
  const requests: Request[] = []
  mockFetch.mockImplementation(async (request: Request) => {
    requests.push(request)
    const url = new URL(request.url)
    const route = `${request.method} ${url.pathname}`
    if (route === 'GET /users' || route === 'GET /v1/users') return json(USERS)
    if (route === 'POST /users') return json({ id: 3, ...(await request.json()) }, 201)
    if (route === 'GET /users/1') return json(USERS[0])
    if (route === 'GET /users/999') return json({ message: 'User not found' }, 404)
    if (route === 'GET /me') return json({ message: 'Unauthorized' }, 401)
    if (route === 'GET /data') return hang(request)
    if (route === 'HEAD /users') return new Response(null, { headers: { 'x-total-count': '42' } })
    if (route === 'POST /upload') return json({ received: (await request.text()).length })
    if (route === 'GET /report') return new Response(null, { status: 302, headers: { location: '/elsewhere' } })
    if (route === 'GET /items') {
      const cursor = url.searchParams.get('cursor')
      return json(cursor === null ? { items: ['a', 'b'], nextCursor: 'c2' } : { items: ['c'] })
    }
    return json({ message: 'Not found' }, 404)
  })
  return requests
}

function captureLogs(): unknown[][] {
  const logs: unknown[][] = []
  vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
    logs.push(args)
  })
  return logs
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('README examples', () => {
  it('Quick Start', async () => {
    const requests = serve()
    // README:begin
    // Create a client instance
    const api = createClient({
      baseURL: 'https://api.example.com',
    })

    // Make requests
    const users = await api.get<User[]>('/users')
    const user = await api.post<User>('/users', { name: 'John' })
    // README:end
    expect(users).toEqual(USERS)
    expect(user).toEqual({ id: 3, name: 'John' })
    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual([
      'GET https://api.example.com/users',
      'POST https://api.example.com/users',
    ])
    expect(requests[1]!.headers.get('content-type')).toMatch(/^application\/json/)
  })

  it('Configuration', async () => {
    const requests = serve()
    // README:begin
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
    // README:end
    expect(await api.get('/users')).toEqual(USERS)
    expect(requests[0]!.url).toBe('https://api.example.com/v1/users')
    expect(requests[0]!.headers.get('authorization')).toBe('Bearer token')

    // "up to 3 retries (4 attempts in total)", exponential: 1000, 2000, 4000 ms
    vi.useFakeTimers()
    mockFetch.mockImplementation(async () => json({}, 503))
    const failing = api.get('/flaky').catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(999)
    expect(mockFetch).toHaveBeenCalledTimes(2) // the first call above, then one attempt
    await vi.advanceTimersByTimeAsync(1 + 2000 + 4000)
    expect(mockFetch).toHaveBeenCalledTimes(5)
    const error = await failing
    expect(isRequestError(error)).toBe(true)
    expect(error).toMatchObject({ status: 503 })
  })

  it('Interceptors', async () => {
    const requests = serve()
    const api = createClient({ baseURL: 'https://api.example.com' })
    // The 401 handler navigates; give it a window whose location can be assigned
    const fakeWindow = { location: { href: 'https://app.example.com/' } }
    vi.stubGlobal('window', fakeWindow)
    // README:begin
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
    // README:end
    expect(await api.get('/users')).toEqual(USERS)
    expect(requests[0]!.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/)

    await expect(api.get('/users/999')).rejects.toMatchObject({ status: 404 })
    expect(fakeWindow.location.href).toBe('https://app.example.com/')
    await expect(api.get('/me')).rejects.toMatchObject({ status: 401 })
    expect(fakeWindow.location.href).toBe('/login')
  })

  it('React Integration', async () => {
    const requests = serve()
    // README:begin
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
    // README:end
    render(<App />)
    expect(screen.getByText('Loading...')).toBeTruthy()
    const items = await screen.findAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual(['Ada', 'Grace'])
    expect(requests[0]!.url).toBe('https://api.example.com/users')
  })

  it('Available Hooks: useQuery', async () => {
    serve()
    const logs = captureLogs()
    const client = createClient({ baseURL: 'https://api.example.com' })
    const seen: { refetch?: () => Promise<void> } = {}
    function Users() {
      // README:begin
      const { data, loading, error, refetch } = useQuery<User[]>('/users', {
        enabled: true,
        onSuccess: (data) => console.log('Fetched:', data),
      })
      // README:end
      seen.refetch = refetch
      if (loading) return <p>loading</p>
      return <p>{error ? error.message : data?.map((u) => u.name).join(',')}</p>
    }
    render(
      <RequestProvider client={client}>
        <Users />
      </RequestProvider>
    )
    expect(await screen.findByText('Ada,Grace')).toBeTruthy()
    expect(logs).toEqual([['Fetched:', USERS]])
    await act(() => seen.refetch!())
    expect(logs).toHaveLength(2)
  })

  it('Available Hooks: useMutation', async () => {
    const requests = serve()
    const logs = captureLogs()
    const client = createClient({ baseURL: 'https://api.example.com' })
    const seen: { mutateAsync?: (input: CreateUserInput) => Promise<User>; loading?: boolean } = {}
    function CreateUser() {
      // README:begin
      const { mutate, mutateAsync, loading } = useMutation<User, CreateUserInput>(
        (input) => client.post('/users', input),
        { onSuccess: (user) => console.log('Created:', user) }
      )
      // README:end
      seen.mutateAsync = mutateAsync
      seen.loading = loading
      return <button onClick={() => mutate({ name: 'Ada' })}>save</button>
    }
    render(
      <RequestProvider client={client}>
        <CreateUser />
      </RequestProvider>
    )
    const created = await act(() => seen.mutateAsync!({ name: 'John' }))
    expect(created).toEqual({ id: 3, name: 'John' })
    expect(logs).toEqual([['Created:', { id: 3, name: 'John' }]])
    expect(seen.loading).toBe(false)
    act(() => screen.getByText('save').click())
    await waitFor(() => expect(logs).toHaveLength(2))
    expect(logs[1]).toEqual(['Created:', { id: 3, name: 'Ada' }])
    expect(requests).toHaveLength(2)
  })

  it('Available Hooks: useInfiniteQuery', async () => {
    const requests = serve()
    const client = createClient({ baseURL: 'https://api.example.com' })
    const seen: { fetchNextPage?: () => Promise<void> } = {}
    function Items() {
      // README:begin
      const { data, hasNextPage, fetchNextPage } = useInfiniteQuery<Page>(
        // The first page is requested with an undefined cursor
        (cursor) => (cursor === undefined ? '/items' : `/items?cursor=${cursor}`),
        { getNextPageParam: (page) => page.nextCursor }
      )
      // README:end
      seen.fetchNextPage = fetchNextPage
      return (
        <p>
          {(data ?? []).flatMap((page) => page.items).join(',')}|{String(hasNextPage)}
        </p>
      )
    }
    render(
      <RequestProvider client={client}>
        <Items />
      </RequestProvider>
    )
    expect(await screen.findByText('a,b|true')).toBeTruthy()
    await act(() => seen.fetchNextPage!())
    expect(await screen.findByText('a,b,c|false')).toBeTruthy()
    expect(requests.map((r) => r.url)).toEqual([
      'https://api.example.com/items',
      'https://api.example.com/items?cursor=c2',
    ])
  })

  it('Error Handling', async () => {
    serve()
    const logs = captureLogs()
    const api = createClient({ baseURL: 'https://api.example.com' })
    // README:begin
    try {
      await api.get('/users/999')
    } catch (error) {
      if (isRequestError(error)) {
        console.log('Status:', error.status)
        console.log('Data:', error.data)
      }
    }
    // README:end
    expect(logs).toEqual([
      ['Status:', 404],
      ['Data:', { message: 'User not found' }],
    ])
  })

  it('Request Cancellation', async () => {
    const requests = serve()
    const logs = captureLogs()
    const errors: unknown[] = []
    vi.spyOn(console, 'error').mockImplementation((error: unknown) => {
      errors.push(error)
    })
    const api = createClient({ baseURL: 'https://api.example.com' })
    // README:begin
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
    // README:end
    await waitFor(() => expect(errors).toHaveLength(1))
    expect(logs).toEqual([['Operation canceled']])
    expect(errors[0]).toMatchObject({ code: 'ERR_CANCELED' })
    expect(isCancelError(errors[0])).toBe(true)
    // The token cancels before the request is sent; the AbortSignal one never reaches fetch either
    expect(requests).toHaveLength(0)
  })

  it('Request Cancellation: cancelable: true', async () => {
    serve()
    vi.useFakeTimers()
    const api = createClient({ baseURL: 'https://api.example.com' })
    // README:begin
    const { data, cancel } = await api.get<User>('/users/1', { cancelable: true })
    setTimeout(cancel, 1000)
    const user = await data // User, or rejects with code 'ERR_CANCELED'
    // README:end
    expect(user).toEqual({ id: 1, name: 'Ada' })

    // A slow response is canceled when the timer fires
    mockFetch.mockImplementation(hang)
    const slow = await api.get<User>('/users/1', { cancelable: true })
    setTimeout(slow.cancel, 1000)
    const rejected = expect(slow.data).rejects.toMatchObject({ code: 'ERR_CANCELED' })
    await vi.advanceTimersByTimeAsync(1000)
    await rejected
  })

  it('Progress Tracking', async () => {
    serve()
    const logs = captureLogs()
    const api = createClient({ baseURL: 'https://api.example.com' })
    // README:begin
    await api.post('/upload', 'large text body', {
      onUploadProgress: (progress) => {
        console.log(`${progress.percent}% uploaded`)
      },
    })
    // README:end
    expect(logs.length).toBeGreaterThan(0)
    expect(logs.at(-1)).toEqual(['100% uploaded'])
  })

  it('Custom transports and redirects', async () => {
    const requests = serve()
    // README:begin
    const client = createClient({
      transport: request => fetch(request),
    })

    const response = await client.get<Response>('https://api.example.com/report', {
      redirect: 'manual',
      responseType: 'raw',
      validateStatus: () => true,
    })
    // README:end
    expect(response).toBeInstanceOf(Response)
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('/elsewhere')
    expect(requests[0]!.redirect).toBe('manual')
  })

  it('head with raw: true', async () => {
    serve()
    const api = createClient({ baseURL: 'https://api.example.com' })
    // README:begin
    const res = await api.head('/users', { raw: true })
    res.status                       // 200
    res.headers.get('x-total-count') // e.g. '42'
    // README:end
    expect(res.status).toBe(200)
    expect(res.headers.get('x-total-count')).toBe('42')
    expect(res.data).toBeUndefined()
    expect(await api.head('/users')).toBeUndefined()
  })
})

const readmePath = resolve(process.cwd(), 'README.md')

describe('README API listing', () => {
  it('every method in "HTTP Methods" exists on a client', () => {
    const readme = readFileSync(readmePath, 'utf8')
    const start = readme.indexOf('### HTTP Methods')
    const listing = readme.slice(start, readme.indexOf('```\n', readme.indexOf('```typescript', start) + 13))
    const names = [...listing.matchAll(/^api\.(\w+)/gm)].map((m) => m[1]!)
    expect(names).toEqual(['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'request'])
    const api = createClient()
    for (const name of names) {
      expect(typeof (api as unknown as Record<string, unknown>)[name], name).toBe('function')
    }
  })
})

describe('README drift guard', () => {
  it('every README example is reproduced verbatim in this file', () => {
    const readme = readFileSync(readmePath, 'utf8')
    const source = readFileSync(resolve(process.cwd(), 'tests/readme/readme-examples.test.tsx'), 'utf8')
    const normalize = (text: string) => text.replace(/\s+/g, ' ').trim()
    const reproduced = [...source.matchAll(/\/\/ README:begin\n([\s\S]*?)\/\/ README:end/g)].map((m) =>
      normalize(m[1]!)
    )
    const blocks = [...readme.matchAll(/```(?:typescript|ts|tsx|js|javascript)\n([\s\S]*?)```/g)].map((m) => m[1]!)
    // Fragments that are not code, with the reason they are not reproduced
    const fragments: Record<string, string> = {
      'api.get<T>(url, options?)': 'HTTP Methods signature listing (checked by "README API listing")',
    }
    let checked = 0
    for (const block of blocks) {
      if (Object.keys(fragments).some((marker) => block.includes(marker))) continue
      const code = normalize(
        block
          .split('\n')
          .filter((line) => !line.startsWith('import '))
          .join('\n')
      )
      expect(reproduced, code.slice(0, 60)).toContain(code)
      checked++
    }
    expect(blocks).toHaveLength(14)
    expect(checked).toBe(13)
    expect(reproduced).toHaveLength(13)
  })
})
