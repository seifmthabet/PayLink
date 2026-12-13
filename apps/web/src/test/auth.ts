import { loginRequest } from '../features/auth/api'
import { saveToken } from '../features/auth/session'

export async function authenticateAs(identifier: string): Promise<void> {
  const auth = await loginRequest({ identifier, password: 'password123' })
  if (!auth.accessToken) {
    throw new Error('Mock login did not return a token')
  }
  saveToken(auth.accessToken)
}
