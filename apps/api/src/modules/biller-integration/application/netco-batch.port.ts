export const NETCO_BATCH_STORE = Symbol('NETCO_BATCH_STORE');
export const NETCO_BATCH_CLIENT = Symbol('NETCO_BATCH_CLIENT');
export const NETCO_BATCH_OPTIONS = Symbol('NETCO_BATCH_OPTIONS');

export class NetCoResultMismatchError extends Error {
  constructor() {
    super('NetCo result rows do not match the submitted batch');
    this.name = 'NetCoResultMismatchError';
  }
}

export type NetCoPaymentState =
  'QUEUED' | 'PROCESSING' | 'PAID' | 'REFUSED' | 'RESULT_INVALID';

export interface NetCoQueueInput {
  readonly reference: string;
  readonly account: string;
  readonly amount: string;
  readonly businessDate: string;
}

export interface NetCoPaymentRecord extends NetCoQueueInput {
  readonly state: NetCoPaymentState;
  readonly batchReference: string | null;
  readonly billerReference: string | null;
  readonly errorCode: string | null;
}

export interface NetCoBatchSubmission {
  readonly id: string;
  readonly businessDate: string;
  readonly fileName: string;
  readonly content: string;
  readonly attempt: number;
}

export interface NetCoBatchPoll {
  readonly id: string;
  readonly businessDate: string;
  readonly batchReference: string;
  readonly attempt: number;
}

export interface NetCoBatchResultRow {
  readonly reference: string;
  readonly status: 'PAID' | 'REFUSED';
  readonly errorCode: string;
  readonly billerReference: string;
}

export interface NetCoPendingOutcome extends NetCoBatchResultRow {
  readonly amount: string;
  readonly account: string;
  readonly businessDate: string;
}

export interface NetCoBatchStore {
  enqueue(input: NetCoQueueInput): Promise<void>;
  findPayment(reference: string): Promise<NetCoPaymentRecord | null>;
  claimBatch(
    eligibleThrough: string,
    now: Date,
    leaseMs: number,
  ): Promise<NetCoBatchSubmission | null>;
  claimDueBatch(now: Date, leaseMs: number): Promise<NetCoBatchPoll | null>;
  markBatchSubmitted(
    id: string,
    batchReference: string,
    nextPollAt: Date,
  ): Promise<void>;
  retryBatch(id: string, error: string, retryAt: Date): Promise<void>;
  rejectBatch(id: string, errorCode: string, message: string): Promise<void>;
  rescheduleBatchPoll(id: string, nextPollAt: Date): Promise<void>;
  completeBatch(
    id: string,
    rows: readonly NetCoBatchResultRow[],
  ): Promise<void>;
  markBatchResultInvalid(id: string, message: string): Promise<void>;
  listPendingOutcomes(limit: number): Promise<readonly NetCoPendingOutcome[]>;
  markOutcomeApplied(reference: string): Promise<void>;
}

export type NetCoBatchOptions = Readonly<{
  pollIntervalMs: number;
  retryDelayMs: number;
  maxRetryDelayMs: number;
  leaseMs: number;
  uploadTime: string;
  timeZone: string;
}>;

export type NetCoBatchUploadResult =
  | { readonly kind: 'ACCEPTED'; readonly batchReference: string }
  | { readonly kind: 'REJECTED'; readonly message: string }
  | { readonly kind: 'UNKNOWN'; readonly message: string };

export type NetCoBatchPollResult =
  | { readonly kind: 'PROCESSING' }
  | { readonly kind: 'COMPLETE'; readonly content: string }
  | { readonly kind: 'MISSING' }
  | { readonly kind: 'UNKNOWN'; readonly message: string };

export interface NetCoBatchClient {
  upload(batch: NetCoBatchSubmission): Promise<NetCoBatchUploadResult>;
  fetchResult(batchReference: string): Promise<NetCoBatchPollResult>;
}
