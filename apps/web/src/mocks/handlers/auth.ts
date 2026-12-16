import { http } from 'msw'
import type { User } from '../../api/types'
import type { RegisterInput } from '../../features/auth/api'
import { db, accountForLogin, issueToken } from '../db'
import {
  authenticated,
  fail,
  failValidation,
  ok,
  readJson,
} from '../http'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PHONE_PATTERN = /^\+?\d{8,15}$/

interface LoginBody {
  identifier?: string
  password?: string
}

function tokenResponse(user: User) {
  if (!user.id) {
    throw new Error('Mock user is missing an id')
  }

  return {
    accessToken: issueToken(user.id),
    tokenType: 'Bearer',
    expiresIn: 3600,
    user,
  }
}

export const authHandlers = [
  http.post('*/v1/auth/register', async ({ request }) => {
    const body = await readJson<Partial<RegisterInput>>(request)
    if (!body) {
      return failValidation(request, 'body', 'A JSON body is required.')
    }

    const name = body.name?.trim() ?? ''
    const email = body.email?.trim().toLowerCase() ?? ''
    const phone = body.phone?.trim() ?? ''
    const identifier = body.identifier?.trim() ?? ''
    const password = body.password ?? ''

    if (name.length < 2) {
      return failValidation(request, 'name', 'Enter your full name.')
    }
    if (!email || !EMAIL_PATTERN.test(email)) {
      return failValidation(request, 'email', 'Enter a valid email address.')
    }
    if (!PHONE_PATTERN.test(phone)) {
      return failValidation(request, 'phone', 'Enter a valid phone number.')
    }
    if (!identifier || identifier.length > 64) {
      return failValidation(request, 'identifier', 'Enter your customer ID.')
    }
    if (password.length < 8) {
      return failValidation(request, 'password', 'Use at least 8 characters.')
    }

    if (
      db.accounts.some(
        (account) => account.identifier.toLowerCase() === identifier.toLowerCase(),
      )
    ) {
      return fail(
        request,
        409,
        'ACCOUNT_IDENTIFIER_TAKEN',
        'That customer ID is already registered.',
      )
    }
    if (db.accounts.some((account) => account.user.phone === phone)) {
      return fail(
        request,
        409,
        'ACCOUNT_PHONE_TAKEN',
        'That phone number is already registered.',
      )
    }
    if (
      db.accounts.some(
        (account) => account.user.email?.toLowerCase() === email,
      )
    ) {
      return fail(
        request,
        409,
        'ACCOUNT_EMAIL_TAKEN',
        'That email address is already registered.',
      )
    }

    const now = new Date().toISOString()
    const userId = crypto.randomUUID()
    const user: User = {
      id: userId,
      name,
      email,
      phone,
      role: 'customer',
      verificationLevel: 'basic',
      status: 'active',
      createdAt: now,
    }

    db.accounts.push({ identifier, password, user })
    db.wallets.set(userId, {
      id: crypto.randomUUID(),
      currency: 'EGP',
      availableBalance: '0.00',
      heldBalance: '0.00',
      totalBalance: '0.00',
      updatedAt: now,
    })

    return ok(request, tokenResponse(user), 201)
  }),

  http.post('*/v1/auth/login', async ({ request }) => {
    const body = await readJson<LoginBody>(request)
    if (!body?.identifier || !body.password) {
      return fail(
        request,
        401,
        'INVALID_CREDENTIALS',
        'Email, phone or password is incorrect.',
      )
    }

    const account = accountForLogin(body.identifier)
    if (!account || account.password !== body.password) {
      return fail(
        request,
        401,
        'INVALID_CREDENTIALS',
        'Email, phone or password is incorrect.',
      )
    }

    if (account.user.status === 'blocked') {
      return fail(
        request,
        403,
        'ACCOUNT_BLOCKED',
        'This account is blocked. Contact support.',
      )
    }

    return ok(request, tokenResponse(account.user))
  }),

  http.get('*/v1/auth/me', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(
        request,
        401,
        'UNAUTHORIZED',
        'Authentication is required.',
      )
    }

    if (account.user.status === 'blocked') {
      return fail(
        request,
        403,
        'ACCOUNT_BLOCKED',
        'This account is blocked. Contact support.',
      )
    }

    const verified = account.user.verificationLevel === 'verified'

    return ok(request, {
      user: account.user,
      limits: {
        singlePaymentLimit: verified ? '20000.00' : '5000.00',
        dailyLimit: verified ? '50000.00' : '5000.00',
      },
    })
  }),
]
