import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { loginRequest } from '../features/auth/api'
import { saveToken } from '../features/auth/session'
import { server } from '../test/server'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

describe('api client middleware', () => {
  it('adds a UUID request id and the bearer token', async () => {
    const captured: { headers?: Headers } = {}
    saveToken('test-token')

    server.use(
      http.post('*/v1/auth/login', ({ request }) => {
        captured.headers = request.headers
        return HttpResponse.json({
          accessToken: 'next-token',
          tokenType: 'Bearer',
          expiresIn: 3600,
          user: {
            id: '11111111-1111-4111-8111-111111111111',
            name: 'Mona Hassan',
            role: 'customer',
          },
        })
      }),
    )

    await loginRequest({ identifier: 'customer@example.com', password: 'x' })

    expect(captured.headers).toBeDefined()
    expect(captured.headers?.get('x-request-id')).toMatch(UUID_PATTERN)
    expect(captured.headers?.get('authorization')).toBe('Bearer test-token')
  })
})
