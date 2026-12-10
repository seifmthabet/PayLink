import { createHmac, timingSafeEqual } from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { SCHEMA_VERSION } from '../db/connection.js';
import {
  isBillerCode,
  isOperation,
  type BillerCode,
} from '../core/biller-code.js';
import { isValidBusinessDate } from '../core/cairo-time.js';
import { parsePounds } from '../core/money.js';
import { processBatches } from '../billers/netco/service.js';
import type { Context } from '../core/types.js';
import { seedBills } from '../seed.js';

const BEHAVIOR_FIELDS = [
  'delay_ms',
  'callback_delay_ms',
  'http_status',
  'callback_count',
  'remaining',
  'block_event_loop_ms',
] as const;

export function createControlRouter(ctx: Context): Router {
  const router = Router();
  router.use(requireControlToken(ctx.cfg.controlToken));

  router.get('/__control/health', (_req, res) => {
    res.json({ status: 'ok', schema_version: SCHEMA_VERSION });
  });

  router.post('/__control/behaviors', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    const errors = validateBehavior(body);
    if (errors.length > 0) {
      res.status(400).json({ error: 'INVALID_BEHAVIOR', details: errors });
      return;
    }
    res.status(201).json({ id: ctx.behaviors.create(body!) });
  });

  router.get('/__control/behaviors', (_req, res) => {
    res.json(ctx.db.prepare('SELECT * FROM behaviors ORDER BY id DESC').all());
  });

  router.delete('/__control/behaviors/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
      res.status(400).json({ error: 'INVALID_ID' });
      return;
    }
    const result = ctx.db.prepare('DELETE FROM behaviors WHERE id = ?').run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'BEHAVIOR_NOT_FOUND' });
      return;
    }
    res.status(204).end();
  });

  router.delete('/__control/behaviors', (_req, res) => {
    ctx.db.prepare('DELETE FROM behaviors').run();
    res.status(204).end();
  });

  router.post('/__control/reset', (req, res) => {
    const body = req.body as { scope?: unknown; biller?: unknown } | undefined;
    const scopes = ['all', 'behaviors', 'payments', 'callbacks'];
    if (typeof body?.scope !== 'string' || !scopes.includes(body.scope)) {
      res.status(400).json({ error: 'INVALID_SCOPE' });
      return;
    }
    if (body.biller !== undefined && !isBillerCode(body.biller)) {
      res.status(400).json({ error: 'INVALID_BILLER' });
      return;
    }
    resetState(
      ctx,
      body.scope as ResetScope,
      body.biller as BillerCode | undefined,
    );
    if (body.scope === 'all') ctx.clock.reset();
    res.json({ status: 'ok', scope: body.scope });
  });

  router.put('/__control/bills', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (
      !isBillerCode(body?.biller) ||
      typeof body.account_ref !== 'string' ||
      !body.account_ref
    ) {
      res.status(400).json({ error: 'INVALID_BILL' });
      return;
    }
    let amount: number;
    try {
      amount = parsePounds(body.amount);
    } catch {
      res.status(400).json({ error: 'INVALID_AMOUNT' });
      return;
    }
    const status = body.status ?? 'OPEN';
    if (status !== 'OPEN' && status !== 'PAID' && status !== 'SUSPENDED') {
      res.status(400).json({ error: 'INVALID_STATUS' });
      return;
    }
    const dueDate = body.due_date === undefined ? null : body.due_date;
    if (
      dueDate !== null &&
      (typeof dueDate !== 'string' || !isValidBusinessDate(dueDate))
    ) {
      res.status(400).json({ error: 'INVALID_DUE_DATE' });
      return;
    }
    const customerName =
      body.customer_name === undefined ? null : body.customer_name;
    if (customerName !== null && typeof customerName !== 'string') {
      res.status(400).json({ error: 'INVALID_CUSTOMER_NAME' });
      return;
    }
    ctx.db
      .prepare(
        `INSERT INTO bills (biller, account_ref, customer_name, amount_due_piasters, due_date, status)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(biller, account_ref) DO UPDATE SET
       customer_name = excluded.customer_name,
       amount_due_piasters = excluded.amount_due_piasters,
       due_date = excluded.due_date,
       status = excluded.status`,
      )
      .run(
        body.biller,
        body.account_ref,
        customerName,
        amount,
        dueDate,
        status,
      );
    res.json({ status: 'ok' });
  });

  router.get('/__control/payments', (req, res) => {
    const biller = req.query.biller;
    const reference = req.query.reference;
    if (biller !== undefined && !isBillerCode(biller)) {
      res.status(400).json({ error: 'INVALID_BILLER' });
      return;
    }
    if (reference !== undefined && typeof reference !== 'string') {
      res.status(400).json({ error: 'INVALID_REFERENCE' });
      return;
    }
    const clauses: string[] = [];
    const args: unknown[] = [];
    if (biller) {
      clauses.push('biller = ?');
      args.push(biller);
    }
    if (reference) {
      clauses.push('reference = ?');
      args.push(reference);
    }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    res.json(
      ctx.db
        .prepare(`SELECT * FROM payments ${where} ORDER BY id DESC LIMIT 500`)
        .all(...args),
    );
  });

  router.get('/__control/requests', (req, res) => {
    const biller = req.query.biller;
    const rawLimit = req.query.limit;
    const limit = rawLimit === undefined ? 100 : Number(rawLimit);
    if (biller !== undefined && !isBillerCode(biller)) {
      res.status(400).json({ error: 'INVALID_BILLER' });
      return;
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      res.status(400).json({ error: 'INVALID_LIMIT' });
      return;
    }
    const rows =
      biller === undefined
        ? ctx.db
            .prepare('SELECT * FROM request_log ORDER BY id DESC LIMIT ?')
            .all(limit)
        : ctx.db
            .prepare(
              'SELECT * FROM request_log WHERE biller = ? ORDER BY id DESC LIMIT ?',
            )
            .all(biller, limit);
    res.json(rows);
  });

  router.post('/__control/callbacks/fire', async (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (
      typeof body?.reference !== 'string' ||
      (body.status !== 'SUCCESS' && body.status !== 'FAILED') ||
      (body.times !== undefined &&
        (!Number.isInteger(body.times) ||
          Number(body.times) < 1 ||
          Number(body.times) > 10))
    ) {
      res.status(400).json({ error: 'INVALID_CALLBACK' });
      return;
    }
    const fired = await ctx.scheduler.fire(
      body.reference,
      body.status,
      Number(body.times ?? 1),
    );
    if (!fired) {
      res.status(404).json({ error: 'TOPUP_NOT_FOUND' });
      return;
    }
    res.json({ status: 'ok' });
  });

  router.post('/__control/settlement-overrides', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (
      !isBillerCode(body?.biller) ||
      typeof body.business_date !== 'string' ||
      !isValidBusinessDate(body.business_date) ||
      !['ADD', 'REMOVE', 'REPLACE'].includes(String(body.mode)) ||
      typeof body.reference !== 'string' ||
      body.reference.length === 0
    ) {
      res.status(400).json({ error: 'INVALID_SETTLEMENT_OVERRIDE' });
      return;
    }
    let amount: number | null = null;
    if (body.amount !== undefined) {
      try {
        amount = parsePounds(body.amount);
      } catch {
        res.status(400).json({ error: 'INVALID_AMOUNT' });
        return;
      }
    }
    const status = body.status === undefined ? null : body.status;
    if (status !== null && typeof status !== 'string') {
      res.status(400).json({ error: 'INVALID_STATUS' });
      return;
    }
    const accountRef = body.account_ref === undefined ? null : body.account_ref;
    const billerReference =
      body.biller_reference === undefined ? null : body.biller_reference;
    if (
      (accountRef !== null && typeof accountRef !== 'string') ||
      (billerReference !== null && typeof billerReference !== 'string')
    ) {
      res.status(400).json({ error: 'INVALID_SETTLEMENT_OVERRIDE' });
      return;
    }
    const result = ctx.db
      .prepare(
        `INSERT INTO settlement_overrides
       (biller, business_date, mode, reference, account_ref, amount_piasters, status, biller_reference, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        body.biller,
        body.business_date,
        body.mode,
        body.reference,
        accountRef,
        amount,
        status,
        billerReference,
        ctx.clock.nowIso(),
      );
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  router.post('/__control/clock', (req, res) => {
    const body = req.body as Record<string, unknown> | undefined;
    if (body?.reset === true) {
      ctx.clock.reset();
    } else if (
      typeof body?.offset_seconds === 'number' &&
      Number.isSafeInteger(body.offset_seconds)
    ) {
      ctx.clock.setOffsetSeconds(body.offset_seconds);
    } else if (typeof body?.frozen_at === 'string') {
      const date = new Date(body.frozen_at);
      if (Number.isNaN(date.getTime())) {
        res.status(400).json({ error: 'INVALID_TIME' });
        return;
      }
      ctx.clock.freeze(date);
    } else {
      res.status(400).json({ error: 'INVALID_CLOCK_UPDATE' });
      return;
    }
    res.json(ctx.clock.state());
  });

  router.post('/__control/netco/process', (_req, res) => {
    processBatches(ctx.db, ctx.clock.nowIso());
    res.json({ status: 'ok' });
  });

  return router;
}

type ResetScope = 'all' | 'behaviors' | 'payments' | 'callbacks';

function resetState(
  ctx: Context,
  scope: ResetScope,
  biller?: BillerCode,
): void {
  const db = ctx.db;
  const transaction = db.transaction(() => {
    if (scope === 'all' || scope === 'behaviors') {
      deleteRows(db, 'behaviors', 'biller', biller);
    }
    if (scope === 'callbacks') {
      if (biller === undefined) db.prepare('DELETE FROM callbacks').run();
      else
        db.prepare(
          `DELETE FROM callbacks WHERE payment_id IN (SELECT id FROM payments WHERE biller = ?)`,
        ).run(biller);
    }
    if (scope === 'payments' || scope === 'all') {
      if (biller === undefined) {
        db.prepare('DELETE FROM callbacks').run();
        db.prepare('DELETE FROM payments').run();
      } else {
        db.prepare(
          `DELETE FROM callbacks WHERE payment_id IN (SELECT id FROM payments WHERE biller = ?)`,
        ).run(biller);
        db.prepare('DELETE FROM payments WHERE biller = ?').run(biller);
      }
      resetBills(db, biller);
    }
    if (scope === 'all') {
      deleteRows(db, 'settlement_overrides', 'biller', biller);
      deleteRows(db, 'request_log', 'biller', biller);
      if (biller === undefined || biller === 'ELECTROCO')
        db.prepare('DELETE FROM nonces').run();
      if (biller === undefined || biller === 'NETCO')
        db.prepare('DELETE FROM batches').run();
      if (biller === undefined) db.prepare('DELETE FROM behaviors').run();
    }
  });
  transaction.immediate();
}

function resetBills(db: Context['db'], biller?: BillerCode): void {
  if (biller === undefined) db.prepare('DELETE FROM bills').run();
  else db.prepare('DELETE FROM bills WHERE biller = ?').run(biller);
  if (biller !== 'TOPUPNET' && biller !== 'NETCO') seedBills(db, biller);
}

function deleteRows(
  db: Context['db'],
  table: 'behaviors' | 'settlement_overrides' | 'request_log',
  billerColumn: string,
  biller?: BillerCode,
): void {
  if (biller === undefined) db.prepare(`DELETE FROM ${table}`).run();
  else db.prepare(`DELETE FROM ${table} WHERE ${billerColumn} = ?`).run(biller);
}

function validateBehavior(body: Record<string, unknown> | undefined): string[] {
  const errors: string[] = [];
  if (!isBillerCode(body?.biller)) errors.push('biller is invalid');
  if (
    body?.operation !== undefined &&
    body.operation !== null &&
    !isOperation(body.operation)
  ) {
    errors.push('operation is invalid');
  }
  for (const key of ['account_ref', 'reference', 'fail_with'] as const) {
    if (
      body?.[key] !== undefined &&
      body[key] !== null &&
      typeof body[key] !== 'string'
    ) {
      errors.push(`${key} must be a string`);
    }
  }
  for (const key of BEHAVIOR_FIELDS) {
    const value = body?.[key];
    if (
      value !== undefined &&
      value !== null &&
      (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    ) {
      errors.push(`${key} must be a non-negative integer`);
    }
  }
  if (
    typeof body?.callback_count === 'number' &&
    (body.callback_count < 1 || body.callback_count > 10)
  ) {
    errors.push('callback_count must be from 1 to 10');
  }
  if (
    typeof body?.block_event_loop_ms === 'number' &&
    body.block_event_loop_ms > 10_000
  ) {
    errors.push('block_event_loop_ms must not exceed 10000');
  }
  if (
    body?.delay_mode !== undefined &&
    body.delay_mode !== 'before' &&
    body.delay_mode !== 'after'
  ) {
    errors.push('delay_mode must be before or after');
  }
  if (
    body?.callback_status !== undefined &&
    body.callback_status !== 'SUCCESS' &&
    body.callback_status !== 'FAILED'
  ) {
    errors.push('callback_status must be SUCCESS or FAILED');
  }
  for (const key of [
    'close_connection',
    'callback_before_response',
    'no_callback',
  ] as const) {
    if (body?.[key] !== undefined && typeof body[key] !== 'boolean')
      errors.push(`${key} must be boolean`);
  }
  if (body?.http_status !== undefined && body.http_status !== null) {
    if (
      typeof body.http_status !== 'number' ||
      !Number.isInteger(body.http_status) ||
      body.http_status < 400 ||
      body.http_status > 599
    ) {
      errors.push('http_status must be from 400 to 599');
    }
  }
  return errors;
}

function requireControlToken(token: string | null) {
  return (
    req: Request,
    res: Response,
    next: (error?: unknown) => void,
  ): void => {
    if (token === null) {
      next();
      return;
    }
    const supplied = req.get('X-Control-Token') ?? '';
    const expected = createHmac('sha256', 'mock-control-token')
      .update(token)
      .digest();
    const actual = createHmac('sha256', 'mock-control-token')
      .update(supplied)
      .digest();
    if (!timingSafeEqual(expected, actual)) {
      res.status(401).json({ error: 'UNAUTHORIZED' });
      return;
    }
    next();
  };
}
