import { createHmac } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';

import {
  ConflictDomainError,
  DomainValidationError,
  EntityNotFoundError,
  UnauthorizedDomainError,
} from '../../../common/errors/domain.error.js';
import type { ApplyBillerCallbackService } from '../../payments/index.js';
import type { BillerCallbackProtocol } from '../application/biller-callback.port.js';
import type { BillerCallbackEvent } from '../application/biller-callback.types.js';
import { TopUpNetCallbackController } from './topupnet-callback.controller.js';

const SECRET = 'test-secret-topupnet-callback';
const callback = {
  event: 'topup.completed' as const,
  topup_id: 'TN-1',
  reference: 'PL-1',
  status: 'SUCCESS' as const,
  amount: '10.00',
  timestamp: '2026-12-12T10:00:00.000Z',
};
const event: BillerCallbackEvent = {
  billerCode: 'TOPUPNET',
  reference: 'PL-1',
  externalReference: 'TN-1',
  status: 'COMPLETED',
  amount: '10.00',
};

describe('TopUpNetCallbackController', () => {
  const apply = vi.fn();
  const parse = vi.fn();
  const callbacks = {
    apply,
  } as unknown as ApplyBillerCallbackService;
  const protocol: BillerCallbackProtocol = { parse };
  const controller = new TopUpNetCallbackController(callbacks, protocol);
  const rawBody = Buffer.from(JSON.stringify(callback));
  const request = { rawBody } as RawBodyRequest<Request>;
  const signature = `sha256=${createHmac('sha256', SECRET).update(rawBody).digest('hex')}`;

  beforeEach(() => {
    apply.mockReset();
    parse.mockReset().mockReturnValue(event);
  });

  it('verifies and parses the callback and applies the canonical event', async () => {
    apply.mockResolvedValue({
      disposition: 'APPLIED',
      reason: 'COMPLETED',
    });
    await expect(
      controller.receive(request, signature, callback),
    ).resolves.toEqual({
      applied: true,
      duplicate: false,
      reason: 'COMPLETED',
    });
    expect(parse).toHaveBeenCalledWith(rawBody, signature, callback);
    expect(apply).toHaveBeenCalledWith(event);
  });

  it('acknowledges duplicates as successful no-ops', async () => {
    apply.mockResolvedValue({
      disposition: 'IGNORED',
      reason: 'DUPLICATE',
    });
    await expect(
      controller.receive(request, signature, callback),
    ).resolves.toEqual({
      applied: false,
      duplicate: true,
      reason: 'DUPLICATE',
    });
  });

  it('acknowledges callbacks for payments already in a different final state as ignored', async () => {
    apply.mockResolvedValue({
      disposition: 'IGNORED',
      reason: 'FINAL_STATE',
    });
    await expect(
      controller.receive(request, signature, callback),
    ).resolves.toEqual({
      applied: false,
      duplicate: false,
      reason: 'FINAL_STATE',
    });
  });

  it.each(['SETTLEMENT_CONFLICT', 'VERSION_CONFLICT'] as const)(
    'returns 409 conflict when outcome disposition is REJECTED with %s',
    async (reason) => {
      apply.mockResolvedValue({
        disposition: 'REJECTED',
        reason,
      });

      await expect(
        controller.receive(request, signature, callback),
      ).rejects.toMatchObject({
        constructor: ConflictDomainError,
        kind: 'CONFLICT',
        code: reason,
      });
    },
  );

  it('returns 422 validation error when outcome disposition is REJECTED with ILLEGAL_TRANSITION', async () => {
    apply.mockResolvedValue({
      disposition: 'REJECTED',
      reason: 'ILLEGAL_TRANSITION',
    });

    await expect(
      controller.receive(request, signature, callback),
    ).rejects.toMatchObject({
      constructor: DomainValidationError,
      kind: 'VALIDATION',
      code: 'ILLEGAL_TRANSITION',
    });
  });

  it('returns 404 not found when outcome disposition is REJECTED with NOT_FOUND', async () => {
    apply.mockResolvedValue({
      disposition: 'REJECTED',
      reason: 'NOT_FOUND',
    });

    await expect(
      controller.receive(request, signature, callback),
    ).rejects.toMatchObject({
      constructor: EntityNotFoundError,
      kind: 'NOT_FOUND',
      code: 'PAYMENT_NOT_FOUND',
    });
  });

  it('rejects invalid signatures reported by the protocol', async () => {
    parse.mockImplementation(() => {
      throw new UnauthorizedDomainError(
        'Invalid TopUpNet callback signature.',
        'INVALID_CALLBACK_SIGNATURE',
      );
    });

    await expect(
      controller.receive(request, undefined, callback),
    ).rejects.toBeInstanceOf(UnauthorizedDomainError);
    expect(apply).not.toHaveBeenCalled();
  });

  it('rejects malformed callback bodies as bad requests', async () => {
    // The protocol normalizes validation failures to a domain error; the
    // controller preserves the public 400 response for malformed bodies.
    parse.mockImplementation(() => {
      throw new DomainValidationError('Invalid TopUpNet callback body.');
    });

    await expect(
      controller.receive(request, signature, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(apply).not.toHaveBeenCalled();
  });

  it('rejects requests without the raw body needed for signature validation', async () => {
    await expect(
      controller.receive(
        {} as RawBodyRequest<Request>,
        signature,
        callback,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(parse).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
  });
});
