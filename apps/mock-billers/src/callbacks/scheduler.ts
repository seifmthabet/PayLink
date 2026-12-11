import { randomUUID, createHmac } from 'node:crypto';
import type { Db } from '../db/connection.js';
import type { Clock } from '../core/clock.js';
import type { Config } from '../config.js';
import { finishPayment } from '../db/repositories.js';
import { businessDate } from '../core/cairo-time.js';

interface CallbackRow {
  id: number;
  payment_id: number;
  delivery_id: string;
  url: string;
  body: string;
  due_at: string;
  attempts: number;
  status: 'PENDING' | 'SENDING' | 'SENT' | 'FAILED';
  claimed_at: string | null;
}

const CLAIM_STALE_AFTER_MS = 30_000;

export class CallbackScheduler {
  private timer: NodeJS.Timeout | undefined;
  private active: Promise<void> | undefined;
  private stopping = false;
  private readonly inFlight = new Map<number, Promise<void>>();

  constructor(
    private readonly db: Db,
    private readonly cfg: Config,
    private readonly clock: Clock,
  ) {}

  schedule(input: {
    paymentId: number;
    url: string;
    body: string;
    dueAt: string;
    count: number;
  }): number[] {
    return this.db
      .transaction(() => this.scheduleInTransaction(input))
      .immediate();
  }

  scheduleInTransaction(input: {
    paymentId: number;
    url: string;
    body: string;
    dueAt: string;
    count: number;
  }): number[] {
    const insert = this.db.prepare(
      `INSERT INTO callbacks (payment_id, delivery_id, url, body, due_at, status)
       VALUES (?, ?, ?, ?, ?, 'PENDING')`,
    );
    const ids: number[] = [];
    for (let index = 0; index < input.count; index += 1) {
      const result = insert.run(
        input.paymentId,
        randomUUID(),
        input.url,
        input.body,
        input.dueAt,
      );
      ids.push(Number(result.lastInsertRowid));
    }
    return ids;
  }

  start(): void {
    this.stopping = false;
    this.timer = setInterval(() => {
      if (this.active !== undefined || this.stopping) return;
      this.active = this.deliverDue().finally(() => {
        this.active = undefined;
      });
    }, 250);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    this.stopping = true;
    if (this.timer !== undefined) clearInterval(this.timer);
    await this.active;
  }

  async deliverNow(callbackId: number): Promise<void> {
    const row = this.db
      .prepare(`SELECT * FROM callbacks WHERE id = ? AND status = 'PENDING'`)
      .get(callbackId) as CallbackRow | undefined;
    if (row !== undefined) await this.deliver(row, true);
  }

  async fire(
    reference: string,
    status: 'SUCCESS' | 'FAILED',
    times: number,
  ): Promise<boolean> {
    const payment = this.db
      .prepare(
        `SELECT p.id, p.biller_reference, p.reference, p.amount_piasters, c.url
         FROM payments p JOIN callbacks c ON c.payment_id = p.id
         WHERE p.biller = 'TOPUPNET' AND p.reference = ?
         ORDER BY c.id LIMIT 1`,
      )
      .get(reference) as
      | {
          id: number;
          biller_reference: string;
          reference: string;
          amount_piasters: number;
          url: string;
        }
      | undefined;
    if (payment === undefined) return false;

    const bodyData: Record<string, string> = {
      event: 'topup.completed',
      topup_id: payment.biller_reference,
      reference: payment.reference,
      status,
      amount: `${Math.trunc(payment.amount_piasters / 100)}.${String(payment.amount_piasters % 100).padStart(2, '0')}`,
      timestamp: this.clock.nowIso(),
    };
    if (status === 'FAILED') bodyData.failure_code = 'OPERATOR_REJECTED';
    const body = JSON.stringify(bodyData);
    const insert = this.db.prepare(
      `INSERT INTO callbacks (payment_id, delivery_id, url, body, due_at, status)
       VALUES (?, ?, ?, ?, ?, 'PENDING')`,
    );
    const transaction = this.db.transaction(() => {
      for (let i = 0; i < times; i += 1) {
        insert.run(
          payment.id,
          randomUUID(),
          payment.url,
          body,
          this.clock.nowIso(),
        );
      }
    });
    transaction.immediate();
    await this.deliverDue();
    return true;
  }

  private async deliverDue(): Promise<void> {
    if (this.stopping) return;
    const now = this.clock.now();
    const staleClaimBefore = new Date(
      Date.now() - CLAIM_STALE_AFTER_MS,
    ).toISOString();
    this.db
      .prepare(
        `UPDATE callbacks SET status = 'PENDING', claimed_at = NULL
         WHERE status = 'SENDING' AND claimed_at <= ?`,
      )
      .run(staleClaimBefore);
    const rows = this.db
      .prepare(
        `SELECT * FROM callbacks
         WHERE status = 'PENDING' AND due_at <= ?
         ORDER BY due_at LIMIT 20`,
      )
      .all(now.toISOString()) as CallbackRow[];
    for (const row of rows) {
      if (this.stopping) return;
      await this.deliver(row);
    }
  }

  private deliver(row: CallbackRow, force = false): Promise<void> {
    const activeDelivery = this.inFlight.get(row.id);
    if (activeDelivery !== undefined) return activeDelivery;
    const delivery = Promise.resolve()
      .then(() => this.claimAndDeliver(row.id, force))
      .finally(() => this.inFlight.delete(row.id));
    this.inFlight.set(row.id, delivery);
    return delivery;
  }

  private async claimAndDeliver(
    callbackId: number,
    force: boolean,
  ): Promise<void> {
    const now = this.clock.nowIso();
    const claimedAt = new Date().toISOString();
    const result = force
      ? this.db
          .prepare(
            `UPDATE callbacks SET status = 'SENDING', attempts = attempts + 1,
             claimed_at = ? WHERE id = ? AND status = 'PENDING'`,
          )
          .run(claimedAt, callbackId)
      : this.db
          .prepare(
            `UPDATE callbacks SET status = 'SENDING', attempts = attempts + 1,
             claimed_at = ? WHERE id = ? AND status = 'PENDING' AND due_at <= ?`,
          )
          .run(claimedAt, callbackId, now);
    if (result.changes === 0) return;

    const row = this.db
      .prepare("SELECT * FROM callbacks WHERE id = ? AND status = 'SENDING'")
      .get(callbackId) as CallbackRow;
    await this.deliverClaimed(row);
  }

  private async deliverClaimed(row: CallbackRow): Promise<void> {
    const attempts = row.attempts;
    const payment = this.db
      .prepare('SELECT biller, status FROM payments WHERE id = ?')
      .get(row.payment_id) as { biller: string; status: string } | undefined;
    const event = JSON.parse(row.body) as {
      status?: string;
      failure_code?: string;
    };
    if (
      payment?.biller === 'TOPUPNET' &&
      (event.status === 'SUCCESS' || event.status === 'FAILED')
    ) {
      finishPayment(
        this.db,
        row.payment_id,
        event.status === 'SUCCESS' ? 'PAID' : 'FAILED',
        event.failure_code ?? null,
        this.clock.nowIso(),
        businessDate(this.clock.now(), this.cfg.tzBusiness),
      );
    }

    let responseStatus: number | null = null;
    let errorMessage: string | null = null;
    try {
      const signature = createHmac('sha256', this.cfg.topupnetCallbackSecret)
        .update(row.body)
        .digest('hex');
      const response = await fetch(row.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'X-TopUpNet-Delivery': row.delivery_id,
          'X-TopUpNet-Signature': `sha256=${signature}`,
        },
        body: row.body,
        signal: AbortSignal.timeout(5000),
      });
      responseStatus = response.status;
      if (!response.ok)
        errorMessage = `Callback receiver returned HTTP ${response.status}`;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : String(error);
    }

    if (
      responseStatus !== null &&
      responseStatus >= 200 &&
      responseStatus < 300
    ) {
      this.db
        .prepare(
          `UPDATE callbacks SET status = 'SENT', sent_at = ?, last_http_status = ?,
           last_error = NULL, claimed_at = NULL WHERE id = ? AND status = 'SENDING'`,
        )
        .run(this.clock.nowIso(), responseStatus, row.id);
      return;
    }

    const retryDelays = this.cfg.topupnetCallbackRetriesMs;
    const retryDelay = retryDelays[attempts - 1];
    if (retryDelay !== undefined) {
      const dueAt = new Date(
        this.clock.now().getTime() + retryDelay * this.cfg.delayScale,
      ).toISOString();
      this.db
        .prepare(
          `UPDATE callbacks SET status = 'PENDING', due_at = ?, last_http_status = ?,
           last_error = ?, claimed_at = NULL WHERE id = ? AND status = 'SENDING'`,
        )
        .run(dueAt, responseStatus, errorMessage, row.id);
    } else {
      this.db
        .prepare(
          `UPDATE callbacks SET status = 'FAILED', last_http_status = ?, last_error = ?,
           claimed_at = NULL WHERE id = ? AND status = 'SENDING'`,
        )
        .run(responseStatus, errorMessage, row.id);
    }
  }
}
