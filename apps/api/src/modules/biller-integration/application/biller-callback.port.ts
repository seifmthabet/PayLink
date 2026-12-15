import type { BillerCallbackEvent } from './biller-callback.types.js';

export const BILLER_CALLBACK_PROTOCOL = Symbol('BILLER_CALLBACK_PROTOCOL');

/**
 * Provider-owned inbound callback protocol: authenticates the raw request
 * and translates the provider wire format into the canonical event.
 */
export interface BillerCallbackProtocol {
  parse(
    rawBody: Buffer,
    signature: string | undefined,
    body: unknown,
  ): BillerCallbackEvent;
}
