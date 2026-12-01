import CodeBlock from '../../components/CodeBlock'

const basicRetry = `import { createClient } from '@oxog/requestkit'

const api = createClient({
  baseURL: 'https://api.example.com',
  retry: {
    limit: 3,    // Up to 3 retries (4 attempts in total)
    delay: 1000, // Initial delay between retries (ms)
  },
})

// Shorthand: retry: 3 is the same as { limit: 3 }
const simple = createClient({ baseURL: 'https://api.example.com', retry: 3 })`

const retryConfig = `interface RetryConfig {
  // Number of retries after the first attempt (default: 0)
  limit: number

  // Initial delay between retries in milliseconds (default: 1000)
  delay?: number

  // Backoff strategy (default: 'exponential')
  // linear: delay x n        (1000, 2000, 3000)
  // exponential: delay x 2^(n-1) (1000, 2000, 4000)
  backoff?: 'linear' | 'exponential'

  // Maximum delay; also caps a server's Retry-After (default: 30000)
  maxDelay?: number

  // Randomize each delay between 0 and the computed value (default: false)
  jitter?: boolean

  // Methods that may be retried (default: GET, HEAD, OPTIONS, PUT, DELETE)
  methods?: HttpMethod[]

  // Status codes to retry (default: [408, 429, 500, 502, 503, 504])
  statusCodes?: number[]
  retryOn?: number[] // alias of statusCodes

  // Extra check before each retry
  retryCondition?: (error: RequestError) => boolean

  // Called before each retry (attempt starts at 1)
  onRetry?: (attempt: number, error: RequestError, config: InternalRequestConfig) => void
}`

const exponentialBackoff = `const api = createClient({
  baseURL: 'https://api.example.com',
  retry: {
    limit: 5,
    delay: 1000,
    backoff: 'exponential',
  },
})

// Up to 6 attempts; delays before retries: 1000ms, 2000ms, 4000ms, 8000ms, 16000ms`

const linearBackoff = `const api = createClient({
  baseURL: 'https://api.example.com',
  retry: {
    limit: 3,
    delay: 2000,
    backoff: 'linear',
  },
})

// Delays before retries: 2000ms, 4000ms, 6000ms`

const customRetryOn = `const api = createClient({
  baseURL: 'https://api.example.com',
  retry: {
    limit: 3,
    delay: 1000,
    // Only retry on these status codes (retryOn is an alias)
    statusCodes: [429, 503, 504],
    // Also retry POST (make sure the endpoint is idempotent!)
    methods: ['GET', 'POST'],
    // Extra condition, checked before each retry
    retryCondition: (error) => !error.config.url.startsWith('/payments'),
    onRetry: (attempt, error) => {
      console.log(\`Retry #\${attempt} after \${error.status ?? error.code}\`)
    },
  },
})

// Default status codes:
// 408 - Request Timeout
// 429 - Too Many Requests
// 500 - Internal Server Error
// 502 - Bad Gateway
// 503 - Service Unavailable
// 504 - Gateway Timeout`

const perRequestRetry = `const api = createClient({
  baseURL: 'https://api.example.com',
  // Default retry config
  retry: {
    limit: 2,
    delay: 1000,
  },
})

// Override retry for a specific request (merged with the client config)
const data = await api.get('/important-data', {
  retry: {
    limit: 5,
    delay: 500,
    backoff: 'exponential',
  },
})

// Disable retry for a specific request
const quickCheck = await api.get('/health', {
  retry: 0,
})`

const maxDelay = `const api = createClient({
  baseURL: 'https://api.example.com',
  retry: {
    limit: 10,
    delay: 1000,
    backoff: 'exponential',
    maxDelay: 10000, // Cap delay at 10 seconds (default: 30000)
  },
})

// Uncapped:         1s, 2s, 4s, 8s, 16s, 32s, 64s, 128s, 256s, 512s
// With maxDelay 10s: 1s, 2s, 4s, 8s, 10s, 10s, 10s, 10s, 10s, 10s`

const rateLimiting = `const api = createClient({
  baseURL: 'https://api.example.com',
  retry: {
    limit: 5,
    delay: 1000,
    backoff: 'exponential',
    statusCodes: [429], // Rate limit responses
  },
})

// A Retry-After header (seconds or HTTP date) replaces the computed delay,
// capped by maxDelay`

const networkErrors = `// Network errors (no response) and timeouts are retried for the allowed methods.
// This includes:
// - Connection refused / reset
// - DNS resolution failures
// - Per-attempt timeouts (ERR_TIMEOUT)

const api = createClient({
  baseURL: 'https://api.example.com',
  retry: {
    limit: 3,
    delay: 2000,
    backoff: 'exponential',
  },
  timeout: 5000, // applies to each attempt
})

// Not retried: other 4xx responses, cancellations (ERR_CANCELED),
// interceptor/config errors, and requests with a ReadableStream body`

export default function RetryLogic() {
  return (
    <div className="p-8">
      <h1 className="text-3xl font-bold text-white">Retry Logic</h1>
      <p className="mt-4 text-slate-400">
        RequestKit provides automatic retry with configurable backoff strategies for handling
        transient failures and rate limiting.
      </p>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Basic Configuration</h2>
        <p className="mt-4 text-slate-400">
          Enable retry with a simple configuration:
        </p>
        <CodeBlock code={basicRetry} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Configuration Options</h2>
        <p className="mt-4 text-slate-400">
          Full retry configuration interface:
        </p>
        <CodeBlock code={retryConfig} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Exponential Backoff</h2>
        <p className="mt-4 text-slate-400">
          Exponential backoff doubles the delay between each retry:
        </p>
        <CodeBlock code={exponentialBackoff} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Linear Backoff</h2>
        <p className="mt-4 text-slate-400">
          Linear backoff grows the delay by the initial delay each time:
        </p>
        <CodeBlock code={linearBackoff} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Custom Retry Conditions</h2>
        <p className="mt-4 text-slate-400">
          Choose which status codes and methods are retried, and add your own condition:
        </p>
        <CodeBlock code={customRetryOn} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Per-Request Override</h2>
        <p className="mt-4 text-slate-400">
          Override retry configuration for specific requests:
        </p>
        <CodeBlock code={perRequestRetry} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Maximum Delay</h2>
        <p className="mt-4 text-slate-400">
          Cap exponential growth with a maximum delay:
        </p>
        <CodeBlock code={maxDelay} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Rate Limiting</h2>
        <p className="mt-4 text-slate-400">
          Handle rate limiting (429) responses gracefully:
        </p>
        <CodeBlock code={rateLimiting} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Network Errors</h2>
        <p className="mt-4 text-slate-400">
          Network errors and timeouts are retried when retries are enabled:
        </p>
        <CodeBlock code={networkErrors} language="typescript" />
      </section>
    </div>
  )
}
