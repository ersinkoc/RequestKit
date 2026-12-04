/**
 * Calling the hooks' user callbacks (onSuccess, onError, onSettled)
 *
 * An error thrown by one of these is not a request failure: it does not change
 * the hook's state and is not retried. When the caller awaits the hook's
 * function (`execute`, `mutateAsync`, `refetch`, `fetchNextPage`, ...), that
 * call rejects with it; otherwise, and for a promise a callback returns, it is
 * reported with `console.error`.
 */

/** Report an error that no caller can observe */
export function reportCallbackError(error: unknown): void {
  console.error('[@oxog/requestkit] Error in a hook callback:', error)
}

/**
 * Run each callback in turn. Later callbacks still run when an earlier one
 * throws; the first error is rethrown afterwards, or reported when
 * `background` is set.
 */
export function runCallbacks(background: boolean, ...callbacks: Array<() => unknown>): void {
  let failure: { error: unknown } | undefined
  for (const callback of callbacks) {
    try {
      const result = callback()
      if (result instanceof Promise) {
        void result.catch(reportCallbackError)
      }
    } catch (error) {
      if (background) {
        reportCallbackError(error)
      } else {
        failure ??= { error }
      }
    }
  }
  if (failure) {
    throw failure.error
  }
}
