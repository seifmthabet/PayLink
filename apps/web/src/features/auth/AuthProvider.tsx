import { useCallback, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { AppError } from '../../api/errors'
import type { User } from '../../api/types'
import {
  clearToken,
  getToken,
  saveToken,
  subscribeToUnauthorized,
} from './session'
import {
  getCurrentAccount,
  loginRequest,
  registerRequest,
} from './api'
import type { LoginInput, RegisterInput } from './api'
import { AuthContext } from './AuthContext'
import type { AuthStatus } from './AuthContext'

interface AuthProviderProps {
  children: ReactNode
}

function sessionUser(accessToken?: string, user?: User): [string, User] {
  if (!accessToken || !user) {
    throw new AppError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'The sign-in response was incomplete.',
      requestId: '',
    })
  }
  return [accessToken, user]
}

export function AuthProvider({ children }: AuthProviderProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [status, setStatus] = useState<AuthStatus>(() =>
    getToken() ? 'loading' : 'anonymous',
  )

  const endSession = useCallback(() => {
    clearToken()
    setUser(null)
    setStatus('anonymous')
    queryClient.clear()
  }, [queryClient])

  const login = useCallback(
    async (input: LoginInput) => {
      const response = await loginRequest(input)
      const [token, nextUser] = sessionUser(
        response.accessToken,
        response.user,
      )
      queryClient.clear()
      saveToken(token)
      setUser(nextUser)
      setStatus('authenticated')
      return nextUser
    },
    [queryClient],
  )

  const register = useCallback(
    async (input: RegisterInput) => {
      const response = await registerRequest(input)
      const [token, nextUser] = sessionUser(
        response.accessToken,
        response.user,
      )
      queryClient.clear()
      saveToken(token)
      setUser(nextUser)
      setStatus('authenticated')
      return nextUser
    },
    [queryClient],
  )

  const logout = useCallback(() => {
    endSession()
    navigate('/login', { replace: true })
  }, [endSession, navigate])

  useEffect(
    () =>
      subscribeToUnauthorized(() => {
        endSession()
        navigate('/login', { replace: true })
      }),
    [endSession, navigate],
  )

  useEffect(() => {
    if (!getToken()) {
      return
    }

    let active = true

    getCurrentAccount()
      .then((account) => {
        if (!active) return
        if (!account.user) {
          endSession()
          return
        }
        setUser(account.user)
        setStatus('authenticated')
      })
      .catch(() => {
        if (active) endSession()
      })

    return () => {
      active = false
    }
  }, [endSession])

  const value = useMemo(
    () => ({ status, user, login, register, logout }),
    [status, user, login, register, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
