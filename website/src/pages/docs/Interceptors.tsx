import CodeBlock from '../../components/CodeBlock'

const basicInterceptors = `import { createClient } from '@oxog/requestkit'

const api = createClient({ baseURL: 'https://api.example.com' })

// Request interceptor: receives the request config (headers is a Headers instance)
api.interceptors.request.use(
  (config) => {
    // Modify config before the request is sent
    console.log('Request:', config.method, config.url)
    return config
  },
  (error) => {
    // Called when an earlier request interceptor threw
    return Promise.reject(error)
  }
)

// Response interceptor: receives the native fetch Response
api.interceptors.response.use(
  (response) => {
    // Runs before the status is validated, so it also sees 4xx/5xx responses
    console.log('Response:', response.status)
    return response
  },
  (error) => {
    // Receives a RequestError: rejected status, network error, timeout, cancel
    console.error('Error:', error.message)
    return Promise.reject(error)
  }
)`

const authInterceptor = `// Add authentication token to all requests
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken')

  if (token) {
    // Mutate the Headers instance; replacing it would drop the default headers
    config.headers.set('Authorization', \`Bearer \${token}\`)
  }

  return config
})`

const refreshToken = `import { createClient } from '@oxog/requestkit'

const api = createClient({ baseURL: 'https://api.example.com' })
// The refresh call uses a separate client, so it skips the interceptors below
const auth = createClient({ baseURL: 'https://api.example.com' })

let refreshing: Promise<string> | null = null

// Concurrent 401s share one refresh request
function refreshAccessToken(): Promise<string> {
  refreshing ??= auth
    .post<{ accessToken: string }>('/auth/refresh', {
      refreshToken: localStorage.getItem('refreshToken'),
    })
    .then(({ accessToken }) => {
      localStorage.setItem('accessToken', accessToken)
      return accessToken
    })
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('accessToken')
  if (token) config.headers.set('Authorization', \`Bearer \${token}\`)
  return config
})

api.interceptors.response.use(undefined, async (error) => {
  const { config } = error
  // Only handle the first 401 of a request
  if (error.status !== 401 || config.headers.has('X-Auth-Retry')) {
    throw error
  }

  await refreshAccessToken()

  // Replay the request once. Returning a Response recovers the original
  // call, which then resolves with this response's parsed body.
  const headers = new Headers(config.headers)
  headers.set('X-Auth-Retry', '1')
  return api.request<Response>({
    url: config.url,
    method: config.method,
    params: config.params,
    json: config.json,
    body: config.body,
    headers,
    responseType: 'raw',
  })
})`

const loggingInterceptor = `// Request/response logging
api.interceptors.request.use((config) => {
  console.log(\`[\${config.method}] \${config.url}\`)
  return config
})

api.interceptors.response.use(
  (response) => {
    console.log(\`[\${response.status}] \${response.url}\`)
    return response
  },
  (error) => {
    console.error(\`[ERROR] \${error.config.method} \${error.config.url} - \${error.status ?? error.code}\`)
    return Promise.reject(error)
  }
)`

const transformData = `// Response interceptors see the raw Response; to change the parsed data,
// use transformResponse (client-wide or per request)
const api = createClient({
  baseURL: 'https://api.example.com',
  transformResponse: [
    // Unwrap an API envelope: { data: ... }
    (data) =>
      data !== null && typeof data === 'object' && 'data' in data
        ? (data as { data: unknown }).data
        : data,

    // Turn ISO date strings into Date objects
    function reviveDates(value: unknown): unknown {
      if (typeof value === 'string' && /^\\d{4}-\\d{2}-\\d{2}T/.test(value)) {
        return new Date(value)
      }
      if (Array.isArray(value)) return value.map(reviveDates)
      if (value !== null && typeof value === 'object') {
        return Object.fromEntries(
          Object.entries(value).map(([key, v]) => [key, reviveDates(v)])
        )
      }
      return value
    },
  ],
})

const order = await api.get<{ id: number; createdAt: Date }>('/orders/1')
order.createdAt instanceof Date // true`

const removeInterceptor = `// use() returns an ID that can be used to remove the interceptor
const requestId = api.interceptors.request.use((config) => {
  console.log('Request interceptor')
  return config
})

const responseId = api.interceptors.response.use((response) => {
  console.log('Response interceptor')
  return response
})

// Remove interceptors when no longer needed
api.interceptors.request.eject(requestId)
api.interceptors.response.eject(responseId)

// Or remove all of them
api.interceptors.request.clear()
api.interceptors.response.clear()`

const orderOfExecution = `// Interceptors execute in order they were added
// Request: first added -> last added
// Response: last added -> first added (reverse order)

api.interceptors.request.use((config) => {
  console.log('Request interceptor 1') // Runs first
  return config
})

api.interceptors.request.use((config) => {
  console.log('Request interceptor 2') // Runs second
  return config
})

api.interceptors.response.use((response) => {
  console.log('Response interceptor 1') // Runs second
  return response
})

api.interceptors.response.use((response) => {
  console.log('Response interceptor 2') // Runs first
  return response
})

// Output order:
// Request interceptor 1
// Request interceptor 2
// Response interceptor 2
// Response interceptor 1`

export default function Interceptors() {
  return (
    <div className="p-8">
      <h1 className="text-3xl font-bold text-white">Interceptors</h1>
      <p className="mt-4 text-slate-400">
        Interceptors allow you to modify requests before they are sent and responses before they are returned.
        They're perfect for authentication, logging, error handling, and data transformation.
      </p>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Basic Usage</h2>
        <p className="mt-4 text-slate-400">
          Add request and response interceptors to your client:
        </p>
        <CodeBlock code={basicInterceptors} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Authentication</h2>
        <p className="mt-4 text-slate-400">
          Automatically add authentication tokens to all requests:
        </p>
        <CodeBlock code={authInterceptor} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Token Refresh</h2>
        <p className="mt-4 text-slate-400">
          Refresh an expired token and replay the request. An error handler recovers by returning a <code className="text-primary-400">Response</code>; throwing (or rejecting) passes the error on:
        </p>
        <CodeBlock code={refreshToken} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Logging</h2>
        <p className="mt-4 text-slate-400">
          Log all requests and responses for debugging:
        </p>
        <CodeBlock code={loggingInterceptor} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Data Transformation</h2>
        <p className="mt-4 text-slate-400">
          Response interceptors work on the native <code className="text-primary-400">Response</code>. To reshape the parsed body, use <code className="text-primary-400">transformResponse</code>:
        </p>
        <CodeBlock code={transformData} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Removing Interceptors</h2>
        <p className="mt-4 text-slate-400">
          Remove interceptors when they're no longer needed:
        </p>
        <CodeBlock code={removeInterceptor} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Order of Execution</h2>
        <p className="mt-4 text-slate-400">
          Request interceptors run in order added, response interceptors run in reverse order:
        </p>
        <CodeBlock code={orderOfExecution} language="typescript" />
      </section>
    </div>
  )
}
