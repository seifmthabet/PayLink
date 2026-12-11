import { apiClient } from '../../api/client'
import { callApi } from '../../api/errors'
import type { Schemas } from '../../api/types'

export type LoginInput = Schemas['LoginRequest']
export type RegisterInput = Schemas['RegisterRequest']
export type AuthResponse = Schemas['AuthResponse']
export type CurrentAccount = Schemas['CurrentAccountResponse']

export function loginRequest(input: LoginInput): Promise<AuthResponse> {
  return callApi<AuthResponse>(() =>
    apiClient.POST('/v1/auth/login', { body: input }),
  )
}

export function registerRequest(input: RegisterInput): Promise<AuthResponse> {
  return callApi<AuthResponse>(() =>
    apiClient.POST('/v1/auth/register', { body: input }),
  )
}

export function getCurrentAccount(): Promise<CurrentAccount> {
  return callApi<CurrentAccount>(() => apiClient.GET('/v1/auth/me'))
}
