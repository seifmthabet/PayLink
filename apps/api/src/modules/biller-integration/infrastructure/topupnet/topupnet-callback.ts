import { createHmac, timingSafeEqual } from 'node:crypto';
import { SystemClock, type Clock } from '@repo/shared-kernel';
import { z } from 'zod';

import {
  DomainValidationError,
  UnauthorizedDomainError,
} from '../../../../common/errors/domain.error.js';
import type { BillerCallbackProtocol } from '../../application/biller-callback.port.js';
import type { BillerCallbackEvent } from '../../application/biller-callback.types.js';
import { TOPUPNET_CODE } from './topupnet.adapter.js';
import {
  DEFAULT_TOPUPNET_CALLBACK_MAX_AGE_MS,
  type TopUpNetConfig,
} from './topupnet.config.js';

export const topUpNetCallbackSchema = z.object({
  event: z.literal('topup.completed'),
  topup_id: z.string().trim().min(1).max(200),
  reference: z.string().trim().min(1).max(100),
  status: z.enum(['SUCCESS', 'FAILED']),
  amount: z.string().regex(/^\d+(?:\.\d{1,2})?$/),
  timestamp: z.iso.datetime({ offset: true }),
  failure_code: z.string().trim().min(1).max(100).optional(),
});

export type TopUpNetCallbackBody = z.infer<typeof topUpNetCallbackSchema>;

/**
 * Verifies the `x-topupnet-signature: sha256=<hex>` HMAC-SHA256 header over
 * the exact raw request body.
 */
export function verifyTopUpNetSignature(
  rawBody: Buffer,
  signature: string | undefined,
  secret: string,
): void {
  if (!signature || !/^sha256=[a-f0-9]{64}$/.test(signature)) {
    throw new UnauthorizedDomainError(
      'Invalid TopUpNet callback signature.',
      'INVALID_CALLBACK_SIGNATURE',
    );
  }

  const supplied = Buffer.from(signature.slice('sha256='.length), 'hex');
  const expected = createHmac('sha256', secret).update(rawBody).digest();
  if (
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  ) {
    throw new UnauthorizedDomainError(
      'Invalid TopUpNet callback signature.',
      'INVALID_CALLBACK_SIGNATURE',
    );
  }
}

export function toBillerCallbackEvent(
  callback: TopUpNetCallbackBody,
): BillerCallbackEvent {
  const status = callback.status === 'SUCCESS' ? 'COMPLETED' : 'FAILED';

  return {
    billerCode: TOPUPNET_CODE,
    reference: callback.reference,
    externalReference: callback.topup_id,
    status,
    amount: callback.amount,
    ...(status === 'FAILED'
      ? {
          failureReason:
            callback.failure_code === 'OPERATOR_REJECTED'
              ? 'TopUpNet rejected the top-up'
              : 'TopUpNet could not complete the top-up',
        }
      : {}),
    ...(callback.failure_code === undefined
      ? {}
      : { failureCode: callback.failure_code }),
  };
}

export class TopUpNetCallbackProtocol implements BillerCallbackProtocol {
  constructor(
    private readonly config: Pick<TopUpNetConfig, 'callbackSecret'> &
      Partial<Pick<TopUpNetConfig, 'callbackMaxAgeMs'>>,
    private readonly clock: Clock = new SystemClock(),
  ) {}

  parse(
    rawBody: Buffer,
    signature: string | undefined,
    body: unknown,
  ): BillerCallbackEvent {
    verifyTopUpNetSignature(rawBody, signature, this.config.callbackSecret);

    const parsed = topUpNetCallbackSchema.safeParse(body);
    if (!parsed.success) {
      throw new DomainValidationError(
        'Invalid TopUpNet callback body.',
        'INVALID_CALLBACK_BODY',
      );
    }

    const maxAgeMs =
      this.config.callbackMaxAgeMs ?? DEFAULT_TOPUPNET_CALLBACK_MAX_AGE_MS;
    const occurredAtMs = Date.parse(parsed.data.timestamp);
    const driftMs = Math.abs(this.clock.now().getTime() - occurredAtMs);
    if (driftMs > maxAgeMs) {
      throw new DomainValidationError(
        'TopUpNet callback timestamp is outside the allowed replay window.',
        'STALE_CALLBACK_TIMESTAMP',
      );
    }

    return toBillerCallbackEvent(parsed.data);
  }
}
