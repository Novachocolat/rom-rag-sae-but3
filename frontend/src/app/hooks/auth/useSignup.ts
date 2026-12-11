import { useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from '@/lib/api-client.ts'
import { publicUserSchema } from '@repo/shared/schemas'
import type { SignupInput } from '@repo/shared/types'

// Hook to call POST /auth/signup to sign up a new account
export function useSignup() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (userData: SignupInput) => {
      return apiClient('/auth/signup', {
        method: 'POST',
        body: JSON.stringify(userData),
      })
    },
    // The response is the signed-in user: storing it right away lets the
    // routes see the session without a page reload, even after a logout
    onSuccess: (user) => {
      queryClient.setQueryData(['auth', 'me'], publicUserSchema.parse(user))
    },
  })
}
