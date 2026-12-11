import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client.ts'
import { useAppDispatch } from '@/app/store/store-hooks.ts'
import { resetFilters } from '@/app/store/slices/filters.slice.ts'
import { resetReview } from '@/app/store/slices/review.slice.ts'

// Hook to call POST /auth/logout to sign out of an account
export function useLogout() {
  const queryClient = useQueryClient()
  const dispatch = useAppDispatch()

  return useMutation({
    mutationFn: async () => {
      return apiClient('/auth/logout', {
        method: 'POST',
      })
    },
    onSuccess: () => {
      // The session query stays in the cache, emptied, so ProtectedRoute,
      // which observes it, sees the logout and redirects to /login
      queryClient.setQueryData(['auth', 'me'], null)
      // Drops every other query and client state, so the next account on a
      // shared browser never sees the data of the previous one
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== 'auth',
      })
      dispatch(resetFilters())
      dispatch(resetReview())
    },
  })
}
