import { transferableAbortController } from 'node:util'
import { vi, beforeEach, afterEach } from 'vitest'

// Request comes from Node in the DOM test harness as well.
const nodeController = transferableAbortController()
vi.stubGlobal('AbortController', nodeController.constructor)
vi.stubGlobal('AbortSignal', nodeController.signal.constructor)

// Keep the runtime's fetch so integration tests can talk to a local server.
const nativeFetch: typeof fetch = globalThis.fetch.bind(globalThis)

// Mock global fetch
const mockFetch = vi.fn()
globalThis.fetch = mockFetch

// Reset mocks before each test
beforeEach(() => {
  mockFetch.mockReset()
})

// Cleanup after each test
afterEach(() => {
  vi.clearAllTimers()
})

// Export for use in tests
export { mockFetch, nativeFetch }
