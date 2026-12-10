import type { Db } from '../db/connection.js';
import type { BillerCode, Operation } from '../core/biller-code.js';

export interface Behavior {
  id: number;
  biller: BillerCode;
  operation: Operation | null;
  accountRef: string | null;
  reference: string | null;
  delayMs: number | null;
  delayMode: 'before' | 'after';
  failWith: string | null;
  httpStatus: number | null;
  closeConnection: boolean;
  blockEventLoopMs: number;
  callbackDelayMs: number | null;
  callbackStatus: 'SUCCESS' | 'FAILED' | null;
  callbackCount: number | null;
  callbackBeforeResponse: boolean;
  noCallback: boolean;
}

export class BehaviorEngine {
  constructor(
    private readonly db: Db,
    private readonly now: () => string,
  ) {}

  match(input: {
    biller: BillerCode;
    operation: Operation;
    accountRef?: string;
    reference?: string;
  }): Behavior | undefined {
    const row = this.db
      .prepare(
        `SELECT * FROM behaviors
         WHERE biller = ?
           AND (operation IS NULL OR operation = ?)
           AND (account_ref IS NULL OR account_ref = ?)
           AND (reference IS NULL OR reference = ?)
           AND (remaining IS NULL OR remaining > 0)
         ORDER BY
           (reference IS NOT NULL) DESC,
           (account_ref IS NOT NULL) DESC,
           (operation IS NOT NULL) DESC,
           id DESC
         LIMIT 1`,
      )
      .get(
        input.biller,
        input.operation,
        input.accountRef ?? null,
        input.reference ?? null,
      ) as BehaviorRow | undefined;

    if (row === undefined) return undefined;
    if (row.remaining !== null) {
      this.db
        .prepare('UPDATE behaviors SET remaining = remaining - 1 WHERE id = ?')
        .run(row.id);
    }

    return {
      id: row.id,
      biller: row.biller as BillerCode,
      operation: row.operation as Operation | null,
      accountRef: row.account_ref,
      reference: row.reference,
      delayMs: row.delay_ms,
      delayMode: row.delay_mode,
      failWith: row.fail_with,
      httpStatus: row.http_status,
      closeConnection: row.close_connection === 1,
      blockEventLoopMs: row.block_event_loop_ms,
      callbackDelayMs: row.callback_delay_ms,
      callbackStatus: row.callback_status,
      callbackCount: row.callback_count,
      callbackBeforeResponse: row.callback_before_response === 1,
      noCallback: row.no_callback === 1,
    };
  }

  create(input: Record<string, unknown>): number {
    const fields = [
      'biller',
      'operation',
      'account_ref',
      'reference',
      'delay_ms',
      'delay_mode',
      'fail_with',
      'http_status',
      'close_connection',
      'callback_delay_ms',
      'callback_status',
      'callback_count',
      'callback_before_response',
      'no_callback',
      'remaining',
      'block_event_loop_ms',
      'created_at',
    ];
    const values = fields.map((field) => input[field] ?? null);
    values[5] ??= 'after';
    values[8] = input.close_connection === true ? 1 : 0;
    values[12] = input.callback_before_response === true ? 1 : 0;
    values[13] = input.no_callback === true ? 1 : 0;
    values[15] ??= 0;
    values[16] = this.now();
    const placeholders = fields.map(() => '?').join(', ');
    const result = this.db
      .prepare(
        `INSERT INTO behaviors (${fields.join(', ')}) VALUES (${placeholders})`,
      )
      .run(...values);
    return Number(result.lastInsertRowid);
  }
}

interface BehaviorRow {
  id: number;
  biller: string;
  operation: string | null;
  account_ref: string | null;
  reference: string | null;
  delay_ms: number | null;
  delay_mode: 'before' | 'after';
  fail_with: string | null;
  http_status: number | null;
  close_connection: number;
  block_event_loop_ms: number;
  callback_delay_ms: number | null;
  callback_status: 'SUCCESS' | 'FAILED' | null;
  callback_count: number | null;
  callback_before_response: number;
  no_callback: number;
  remaining: number | null;
}
