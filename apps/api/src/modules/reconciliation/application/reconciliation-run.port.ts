import type { Envelope, ReconciliationRunRequested } from '@repo/contracts';

export const RECONCILIATION_RUN_PUBLISHER = Symbol(
  'RECONCILIATION_RUN_PUBLISHER',
);
export const RECONCILIATION_CLOCK = Symbol('RECONCILIATION_CLOCK');

export type ReconciliationRunTriggerInput = ReconciliationRunRequested;

export interface ReconciliationRunReceipt {
  readonly messageId: string;
  readonly businessDate: string;
  readonly status: 'accepted';
}

export interface ReconciliationRunPublisher {
  publish(envelope: Envelope<ReconciliationRunRequested>): Promise<void>;
}
