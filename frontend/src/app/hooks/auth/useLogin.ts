import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client.ts'
import { publicUserSchema } from '@repo/shared/schemas'
import type { LoginInput } from '@repo/shared/types'

// Hook to call POST /auth/login to sign in to an account
export function useLogin() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (credentials: LoginInput) => {
      return apiClient('/auth/login', {
        method: 'POST',
        body: JSON.stringify(credentials),
      })
    },
    // The response is the signed-in user: storing it right away lets the
    // routes see the session without a page reload, even after a logout
    onSuccess: (user) => {
      queryClient.setQueryData(['auth', 'me'], publicUserSchema.parse(user))
    },
  })
}
