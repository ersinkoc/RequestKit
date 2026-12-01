import CodeBlock from '../../components/CodeBlock'

const createClientCode = `import { createClient } from '@oxog/requestkit'

// Create a basic client
const api = createClient({
  baseURL: 'https://api.example.com',
})

// Create a configured client
const configuredApi = createClient({
  baseURL: 'https://api.example.com/v1',
  headers: {
    'Authorization': 'Bearer token',
    'X-Custom-Header': 'value',
  },
  timeout: 10000, // per attempt
  retry: {
    limit: 3, // up to 3 retries (4 attempts in total)
    delay: 1000,
  },
})

// Derive a client: config is merged, interceptors are copied
const adminApi = configuredApi.extend({
  headers: { 'X-Role': 'admin' },
})`

const configOptions = `interface ClientConfig {
  // Base URL prepended to relative request URLs
  baseURL?: string

  // Let absolute / protocol-relative URLs bypass baseURL (default: true)
  allowAbsoluteUrls?: boolean

  // Default headers for all requests
  headers?: HeadersInit | Record<string, string>

  // Timeout per attempt in milliseconds (0 = no timeout)
  timeout?: number

  // Number of retries, or a RetryConfig (see Retry Logic)
  retry?: number | RetryConfig

  // Response type (default: 'json')
  responseType?: 'json' | 'text' | 'blob' | 'arrayBuffer' | 'stream' | 'raw'

  // Fetch options
  credentials?: RequestCredentials
  cache?: RequestCache
  mode?: RequestMode
  redirect?: RequestRedirect

  // Replace native fetch: (request: Request) => Promise<Response>
  transport?: RequestTransport

  // Query parameter serialization
  paramsSerializer?: {
    encode?: (params: Record<string, unknown>) => string
    arrayFormat?: 'indices' | 'brackets' | 'repeat' | 'comma' // default: 'repeat'
  }

  // Custom status validation (default: 200-299)
  validateStatus?: (status: number) => boolean

  // Transform request/response data
  transformRequest?: TransformFn | TransformFn[]
  transformResponse?: TransformFn | TransformFn[]

  // Hooks
  onRequest?: (config: InternalRequestConfig) => InternalRequestConfig | Promise<InternalRequestConfig>
  onResponse?: (response: Response) => Response | Promise<Response>
  onError?: (error: RequestError) => unknown
}`

const interceptorsCode = `const api = createClient({
  baseURL: 'https://api.example.com',
})

// Add request interceptor (config.headers is a Headers instance)
api.interceptors.request.use((config) => {
  // Add auth token to every request
  const token = localStorage.getItem('token')
  if (token) {
    config.headers.set('Authorization', \`Bearer \${token}\`)
  }
  return config
})

// Add response interceptor
api.interceptors.response.use(
  // Receives the native fetch Response before the status is validated
  (response) => response,
  // Receives a RequestError (non-2xx status, network error, timeout, ...)
  (error) => {
    // Handle 401 errors globally
    if (error.status === 401) {
      // Redirect to login
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)`

const methodsCode = `const api = createClient({ baseURL: 'https://api.example.com' })

// HTTP methods available on the client
await api.get('/users')
await api.post('/users', { name: 'John' })
await api.put('/users/1', { name: 'Jane' })
await api.patch('/users/1', { name: 'Jane' })
await api.delete('/users/1')
await api.head('/users')    // resolves to undefined
await api.options('/users') // resolves to undefined

// Generic request method
await api.request('/users', {
  method: 'GET',
  headers: { 'X-Custom': 'value' },
})`

const defaultsCode = `const api = createClient({
  baseURL: 'https://api.example.com',
})

// api.defaults is read on every request, so changes apply to later requests
const headers = new Headers(api.defaults.headers)
headers.set('Authorization', 'Bearer new-token')
api.defaults.headers = headers

api.defaults.timeout = 15000`

export default function ClientInstance() {
  return (
    <div className="p-8">
      <h1 className="text-3xl font-bold text-white">Client Instance</h1>
      <p className="mt-4 text-slate-400">
        The client instance is created using the <code className="text-primary-400">createClient</code> factory function.
        It provides all HTTP methods and configuration options.
      </p>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Creating a Client</h2>
        <p className="mt-4 text-slate-400">
          Use <code className="text-primary-400">createClient</code> to create a new HTTP client instance:
        </p>
        <CodeBlock code={createClientCode} language="typescript" filename="api.ts" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Configuration Options</h2>
        <p className="mt-4 text-slate-400">
          The client accepts the following configuration options:
        </p>
        <CodeBlock code={configOptions} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">HTTP Methods</h2>
        <p className="mt-4 text-slate-400">
          The client provides methods for all standard HTTP verbs:
        </p>
        <CodeBlock code={methodsCode} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Interceptors</h2>
        <p className="mt-4 text-slate-400">
          Add request and response interceptors to modify requests or handle responses globally:
        </p>
        <CodeBlock code={interceptorsCode} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Updating Defaults</h2>
        <p className="mt-4 text-slate-400">
          You can update client defaults after creation:
        </p>
        <CodeBlock code={defaultsCode} language="typescript" />
      </section>
    </div>
  )
}
