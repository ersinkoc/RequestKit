// Type-checks the README examples against the installed package (NodeNext, strict).
import {
  CancelToken,
  createClient,
  isCancelError,
  isRequestError,
  type CancelableRequest,
  type RequestResponse,
} from '@oxog/requestkit'
import { RequestProvider, useInfiniteQuery, useMutation, useQuery } from '@oxog/requestkit/react'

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

export async function quickStart() {
  const api = createClient({ baseURL: 'https://api.example.com' })
  const users = await api.get<User[]>('/users')
  const user = await api.post<User>('/users', { name: 'John' })
  return [users, user]
}

export const configured = createClient({
  baseURL: 'https://api.example.com/v1',
  headers: { Authorization: 'Bearer token' },
  timeout: 10000,
  retry: { limit: 3, delay: 1000, backoff: 'exponential', jitter: true, retryOn: [429, 503] },
  allowAbsoluteUrls: false,
})

configured.interceptors.request.use((config) => {
  config.headers.set('X-Request-Id', crypto.randomUUID())
  return config
})

configured.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.status === 401) {
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)

const client = createClient({ baseURL: 'https://api.example.com' })

export function App() {
  return (
    <RequestProvider client={client}>
      <UserList />
    </RequestProvider>
  )
}

function UserList() {
  const { data, loading, error, refetch } = useQuery<User[]>('/users', {
    enabled: true,
    onSuccess: (users) => console.log('Fetched:', users),
  })
  const {
    mutate,
    mutateAsync,
    loading: saving,
  } = useMutation<User, CreateUserInput>((input) => client.post('/users', input), {
    onSuccess: (created) => console.log('Created:', created),
  })
  const pages = useInfiniteQuery<Page>(
    (cursor) => (cursor === undefined ? '/items' : `/items?cursor=${String(cursor)}`),
    { getNextPageParam: (page) => page.nextCursor }
  )
  void [refetch, mutate, mutateAsync, saving, pages.hasNextPage, pages.fetchNextPage]

  if (loading) return <div>Loading...</div>
  if (error) return <div>Error: {error.message}</div>

  return (
    <ul>
      {data?.map((user) => (
        <li key={user.id}>{user.name}</li>
      ))}
    </ul>
  )
}

export async function errors() {
  try {
    await client.get('/users/999')
  } catch (error) {
    if (isRequestError(error)) {
      console.log('Status:', error.status)
      console.log('Data:', error.data)
    }
  }
}

export function cancellation() {
  const source = CancelToken.source()
  client.get('/data', { cancelToken: source.token }).catch((error) => {
    if (isCancelError(error)) console.log(error.message)
  })
  source.cancel('Operation canceled')

  const controller = new AbortController()
  client.get('/data', { signal: controller.signal, timeout: 5000 }).catch(console.error)
  controller.abort()
}

// Exact type equality (fails to compile when the declared result types drift from the runtime ones).
type Equal<A, B> =
  (<X>() => X extends A ? 1 : 2) extends <X>() => X extends B ? 1 : 2 ? true : false

export async function cancelableRequest() {
  const handle = await client.get<User>('/users/1', { cancelable: true })
  const handleOk: Equal<typeof handle, CancelableRequest<User>> = true
  const { data, cancel } = handle
  setTimeout(cancel, 1000)
  const user = await data
  const userOk: Equal<typeof user, User> = true
  return [handleOk, userOk, user.name]
}

export async function rawResults() {
  const res = await client.head('/users', { raw: true })
  const resOk: Equal<typeof res, RequestResponse<void>> = true
  const full = await client.get<User>('/users/1', { raw: true })
  const fullOk: Equal<typeof full, RequestResponse<User>> = true
  // 1.2.0 workaround: a RequestResponse type argument is kept as-is
  const legacy = await client.get<RequestResponse<User>>('/users/1', { raw: true })
  const legacyOk: Equal<typeof legacy, RequestResponse<User>> = true
  const both = await client.post<User>('/users', { name: 'Ada' }, { raw: true, cancelable: true })
  const bothOk: Equal<typeof both, CancelableRequest<RequestResponse<User>>> = true
  return [
    resOk,
    fullOk,
    legacyOk,
    bothOk,
    res.status,
    res.headers.get('x-total-count'),
    full.data.name,
    legacy.data.name,
    both.cancel,
  ]
}

export async function progress() {
  await client.post('/upload', 'large text body', {
    onUploadProgress: (p) => {
      console.log(`${p.percent}% uploaded`)
    },
  })
}

export async function transport() {
  const custom = createClient({ transport: (request) => fetch(request) })
  const response = await custom.get<Response>('https://api.example.com/report', {
    redirect: 'manual',
    responseType: 'raw',
    validateStatus: () => true,
  })
  return response.status
}
