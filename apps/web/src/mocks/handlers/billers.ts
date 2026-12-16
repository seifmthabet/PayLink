import { http } from 'msw'
import type { Biller, BillerDetails } from '../../api/types'
import { authenticated, fail, hasRole, ok } from '../http'
import { db, findBiller } from '../db'

function toBiller(details: BillerDetails): Biller {
  return {
    id: details.id,
    code: details.code,
    name: details.name,
    description: details.description,
    isActive: details.isActive,
  }
}

export const billerHandlers = [
  http.get('*/v1/billers', ({ request }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['customer', 'agent'])) {
      return fail(request, 403, 'FORBIDDEN', 'This role cannot browse billers.')
    }

    return ok(request, {
      data: db.billers.filter((biller) => biller.isActive).map(toBiller),
    })
  }),

  http.get('*/v1/billers/:code', ({ request, params }) => {
    const account = authenticated(request)
    if (!account) {
      return fail(request, 401, 'UNAUTHORIZED', 'Authentication is required.')
    }
    if (!hasRole(account, ['customer', 'agent'])) {
      return fail(request, 403, 'FORBIDDEN', 'This role cannot browse billers.')
    }

    const biller = findBiller(String(params.code))
    if (!biller || !biller.isActive) {
      return fail(request, 404, 'RESOURCE_NOT_FOUND', 'Biller not found.')
    }

    return ok(request, biller)
  }),
]
