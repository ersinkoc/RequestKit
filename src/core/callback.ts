/**
 * Errors thrown by the caller's own callbacks
 *
 * An error from a hook, transform, progress callback or `validateStatus` is
 * not a request failure: it rejects the request unchanged, is not mapped to a
 * network error, does not reach the error hook or error interceptors and is
 * never retried.
 */

const callbackErrors = new WeakSet<object>()

// Thrown primitives cannot be tracked; they keep the generic error handling.
function mark(error: unknown): unknown {
  if (typeof error === 'object' && error !== null) {
    callbackErrors.add(error)
  }
  return error
}

/**
 * Wrap a user callback so that what it throws (or a promise it returns
 * rejects with) is recognised by `isCallbackError()`.
 */
export function guardCallback<A extends unknown[], R>(fn: (...args: A) => R): (...args: A) => R {
  return (...args: A): R => {
    let result: R
    try {
      result = fn(...args)
    } catch (error) {
      throw mark(error)
    }
    if (result instanceof Promise) {
      return result.catch((error: unknown) => {
        throw mark(error)
      }) as R
    }
    return result
  }
}

/** Whether `error` was thrown by a callback wrapped with `guardCallback()` */
export function isCallbackError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && callbackErrors.has(error)
}
