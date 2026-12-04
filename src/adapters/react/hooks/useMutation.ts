/**
 * useMutation Hook
 * For creating, updating, or deleting data
 */

import { useState, useCallback, useRef, useEffect } from 'react'
import type { RequestError, UseMutationOptions, UseMutationResult } from '../../../types.js'
import { isCancelError } from '../../../core/error.js'
import { useClient } from './useClient.js'
import { runCallbacks } from '../callbacks.js'

/**
 * Hook for mutations (POST, PUT, PATCH, DELETE)
 * Best for data modifications that need to be triggered by user actions
 *
 * @example
 * ```tsx
 * interface CreateUserInput {
 *   name: string
 *   email: string
 * }
 *
 * function CreateUserForm() {
 *   const { mutate, loading, error } = useMutation<User, CreateUserInput>(
 *     (input) => client.post('/users', input),
 *     {
 *       onSuccess: (user) => {
 *         toast.success(`Created ${user.name}`)
 *         router.push(`/users/${user.id}`)
 *       },
 *       onError: (error) => {
 *         toast.error(error.message)
 *       },
 *     }
 *   )
 *
 *   const handleSubmit = (e: FormEvent) => {
 *     e.preventDefault()
 *     mutate({ name: 'John', email: 'john@example.com' })
 *   }
 *
 *   return (
 *     <form onSubmit={handleSubmit}>
 *       <button type="submit" disabled={loading}>
 *         {loading ? 'Creating...' : 'Create User'}
 *       </button>
 *     </form>
 *   )
 * }
 * ```
 */
export function useMutation<T = unknown, V = void>(
  mutationFn: (variables: V) => Promise<T>,
  options: UseMutationOptions<T, V> = {}
): UseMutationResult<T, V> {
  const { onSuccess, onError, onSettled } = options

  // Get client to ensure we're in a provider
  useClient()

  const [state, setState] = useState<{
    data: T | undefined
    loading: boolean
    error: RequestError | null
  }>({
    data: undefined,
    loading: false,
    error: null,
  })

  const abortControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  // Cleanup on unmount
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      abortControllerRef.current?.abort()
    }
  }, [])

  // `background`: nobody awaits the call, so callback errors are reported
  const run = useCallback(
    async (variables: V, background: boolean): Promise<T> => {
      // Abort previous request
      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller
      // mutationFn never sees the signal, so a superseded or reset mutation
      // can still settle; only the current one may publish state.
      const isCurrent = () => mountedRef.current && !controller.signal.aborted

      if (mountedRef.current) {
        setState((prev) => ({ ...prev, loading: true, error: null }))
      }

      let data: T
      try {
        data = await mutationFn(variables)
      } catch (error) {
        const requestError = error as RequestError

        // Don't update state for canceled requests
        if (!isCancelError(error) && isCurrent()) {
          setState((prev) => ({ ...prev, loading: false, error: requestError }))
        }

        runCallbacks(
          background,
          () => onError?.(requestError, variables),
          () => onSettled?.(undefined, requestError, variables)
        )

        throw requestError
      }

      if (isCurrent()) {
        setState({ data, loading: false, error: null })
      }

      // A throwing onSuccess does not turn the mutation into a failure
      runCallbacks(
        background,
        () => onSuccess?.(data, variables),
        () => onSettled?.(data, null, variables)
      )

      return data
    },
    [mutationFn, onSuccess, onError, onSettled]
  )

  const mutateAsync = useCallback((variables: V): Promise<T> => run(variables, false), [run])

  const mutate = useCallback(
    (variables: V): void => {
      run(variables, true).catch(() => {
        // The error is already in state and was passed to onError and onSettled
      })
    },
    [run]
  )

  const reset = useCallback(() => {
    abortControllerRef.current?.abort()
    setState({ data: undefined, loading: false, error: null })
  }, [])

  return {
    ...state,
    mutate,
    mutateAsync,
    reset,
  }
}
