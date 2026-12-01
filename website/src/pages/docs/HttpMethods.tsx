import CodeBlock from '../../components/CodeBlock'

const getRequest = `import { createClient } from '@oxog/requestkit'

interface User {
  id: number
  name: string
  email: string
}

const api = createClient({ baseURL: 'https://api.example.com' })

// Simple GET request
const users = await api.get<User[]>('/users')

// GET with query parameters
const filteredUsers = await api.get<User[]>('/users', {
  params: {
    role: 'admin',
    active: true,
    page: 1,
    limit: 10,
  },
})
// Requests: /users?role=admin&active=true&page=1&limit=10

// GET with array parameters (default arrayFormat: 'repeat' -> ids=1&ids=2&ids=3)
const multiFilter = await api.get<User[]>('/users', {
  params: {
    ids: [1, 2, 3],
  },
  paramsSerializer: { arrayFormat: 'brackets' }, // ids[]=1&ids[]=2&ids[]=3
})`

const postRequest = `// POST with JSON body (plain objects are serialized as JSON)
const newUser = await api.post<User>('/users', {
  name: 'John Doe',
  email: 'john@example.com',
})

// POST with custom headers
const result = await api.post('/upload/json', { title: 'Report' }, {
  headers: {
    'X-Custom-Header': 'value',
  },
})

// POST with FormData (sent as multipart/form-data)
const fileInput = document.querySelector<HTMLInputElement>('input[type=file]')!
const formData = new FormData()
formData.append('file', fileInput.files![0])
formData.append('name', 'document.pdf')

const uploaded = await api.post('/upload', formData)`

const putPatchRequest = `// PUT - Replace entire resource
await api.put<User>('/users/1', {
  name: 'Jane Doe',
  email: 'jane@example.com',
  role: 'admin',
})

// PATCH - Partial update
await api.patch<User>('/users/1', {
  role: 'admin',
})`

const deleteRequest = `// Simple DELETE
await api.delete('/users/1')

// DELETE with a JSON body (rare but supported)
await api.delete('/users/batch', {
  json: {
    ids: [1, 2, 3],
  },
})`

const headOptions = `// HEAD and OPTIONS resolve to undefined when the status is accepted
// (typed Promise<void>, no type parameter)
await api.head('/users')
await api.options('/users')

// Need the status or headers? Ask for the raw result: RequestResponse<void>
const res = await api.head('/users', { raw: true })
res.status                         // 200
res.headers.get('x-total-count')   // e.g. '42'`

const genericRequest = `// Using the generic request method
const result = await api.request<User>('/users/1', {
  method: 'GET',
  headers: {
    'Accept': 'application/json',
  },
  timeout: 5000,
})

// Or pass the URL inside the options object
await api.request<User>({ url: '/users/1', method: 'GET' })

// Useful for dynamic method selection
const method = isNew ? 'POST' : 'PUT'
await api.request('/resource', {
  method,
  json: payload,
})`

const responseTypes = `// JSON response (default; an empty body resolves to undefined)
const json = await api.get<User>('/users/1')

// Text response
const text = await api.get<string>('/file.txt', {
  responseType: 'text',
})

// Blob response
const blob = await api.get<Blob>('/image.png', {
  responseType: 'blob',
})

// ArrayBuffer response
const buffer = await api.get<ArrayBuffer>('/binary', {
  responseType: 'arrayBuffer',
})

// Data plus status and headers: typed RequestResponse<User>
const full = await api.get<User>('/users/1', { raw: true })
full.status // 200
full.data   // User

// Cancelable: resolves to { data, cancel } (CancelableRequest<User>)
const { data, cancel } = await api.get<User>('/users/1', { cancelable: true })
setTimeout(cancel, 1000)
const user = await data // User, or rejects with code 'ERR_CANCELED'`

const typeSafety = `interface User {
  id: number
  name: string
  email: string
}

interface CreateUserInput {
  name: string
  email: string
}

// The type parameter describes the parsed response body
const users = await api.get<User[]>('/users')
// users is typed as User[]

const user = await api.post<User>('/users', {
  name: 'John',
  email: 'john@example.com',
} satisfies CreateUserInput)
// user is typed as User`

export default function HttpMethods() {
  return (
    <div className="p-8">
      <h1 className="text-3xl font-bold text-white">HTTP Methods</h1>
      <p className="mt-4 text-slate-400">
        RequestKit provides methods for all standard HTTP verbs with full TypeScript support.
      </p>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">GET Requests</h2>
        <p className="mt-4 text-slate-400">
          Use GET requests to retrieve data. Query parameters are automatically serialized:
        </p>
        <CodeBlock code={getRequest} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">POST Requests</h2>
        <p className="mt-4 text-slate-400">
          Use POST to create new resources. Plain objects are serialized as JSON; FormData, Blob, strings and other BodyInit values are sent as-is:
        </p>
        <CodeBlock code={postRequest} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">PUT & PATCH Requests</h2>
        <p className="mt-4 text-slate-400">
          Use PUT to replace resources entirely, or PATCH for partial updates:
        </p>
        <CodeBlock code={putPatchRequest} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">DELETE Requests</h2>
        <p className="mt-4 text-slate-400">
          Use DELETE to remove resources:
        </p>
        <CodeBlock code={deleteRequest} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">HEAD & OPTIONS</h2>
        <p className="mt-4 text-slate-400">
          HEAD and OPTIONS resolve without a body; use <code className="text-primary-400">raw: true</code> to read the status and headers:
        </p>
        <CodeBlock code={headOptions} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Generic Request Method</h2>
        <p className="mt-4 text-slate-400">
          Use the <code className="text-primary-400">request</code> method for dynamic method selection:
        </p>
        <CodeBlock code={genericRequest} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Response Types</h2>
        <p className="mt-4 text-slate-400">
          Control the response format with the <code className="text-primary-400">responseType</code> option. <code className="text-primary-400">raw: true</code> and <code className="text-primary-400">cancelable: true</code> change what the call resolves to, and its return type follows them:
        </p>
        <CodeBlock code={responseTypes} language="typescript" />
      </section>

      <section className="mt-12">
        <h2 className="text-2xl font-semibold text-white">Type Safety</h2>
        <p className="mt-4 text-slate-400">
          All methods support TypeScript generics for fully typed responses:
        </p>
        <CodeBlock code={typeSafety} language="typescript" />
      </section>
    </div>
  )
}
