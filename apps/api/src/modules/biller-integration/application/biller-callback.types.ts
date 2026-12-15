/**
 * Canonical inbound biller callback after the provider adapter has verified
 * authenticity and translated the provider wire format. Payments consumes
 * this shape and never knows a concrete biller's protocol.
 */
export type BillerCallbackStatus = 'COMPLETED' | 'FAILED';

export interface BillerCallbackEvent {
  readonly billerCode: string;
  readonly reference: string;
  readonly externalReference: string;
  readonly status: BillerCallbackStatus;
  readonly amount: string;
  readonly failureReason?: string;
  readonly failureCode?: string;
}
