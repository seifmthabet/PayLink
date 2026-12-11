import { Router, type Response } from 'express';
import { beforeEffect, afterEffect } from '../../core/behavior-effects.js';
import { isValidBusinessDate } from '../../core/cairo-time.js';
import { formatPounds, parsePiasters, parsePounds } from '../../core/money.js';
import { asyncHandler } from '../../core/http.js';
import type { Context, Payment } from '../../core/types.js';
import { getBill, getPayment } from '../../db/repositories.js';
import { buildSettlement } from '../../settlement/builder.js';
import { PaymentService } from '../payment-service.js';
import { electrocoV2Signature } from './signature.js';

export function createElectroCoRouter(ctx: Context): Router {
  const router = Router();
  const payments = new PaymentService(
    ctx.db,
    () => ctx.clock.now(),
    ctx.cfg.tzBusiness,
    ctx.cfg.billMode,
  );

  router.get(
    '/v1/bills',
    asyncHandler(async (req, res) => {
      const meter = req.query.meter;
      if (typeof meter !== 'string' || meter.length === 0) {
        res.status(400).json(v1Error('INVALID_REQUEST', 'meter is required'));
        return;
      }
      const behavior = ctx.behaviors.match({
        biller: 'ELECTROCO',
        operation: 'inquiry',
        accountRef: meter,
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, v1Error))) return;
      const bill = getBill(ctx.db, 'ELECTROCO', meter);
      await normalElectroDelay(ctx, behavior);
      if (!(await afterEffect(ctx, behavior, req, res, v1Error))) return;
      if (behavior?.failWith) {
        res
          .status(503)
          .json(v1Error(behavior.failWith, 'ElectroCo is unavailable'));
        return;
      }
      if (bill === undefined) {
        res
          .status(404)
          .json(v1Error('METER_NOT_FOUND', 'No bill exists for this meter'));
        return;
      }
      res.json({
        meterNumber: meter,
        customerName: bill.customer_name,
        amountDue: formatPounds(bill.amount_due_piasters),
        currency: 'EGP',
        dueDate: bill.due_date,
        billId: electroBillId(meter, bill.due_date, ctx.clock.nowIso()),
      });
    }),
  );

  router.post(
    '/v1/payments',
    asyncHandler(async (req, res) => {
      const body = req.body as Record<string, unknown> | undefined;
      const reference = body?.reference;
      const meter = body?.meterNumber;
      if (
        !validReference(reference) ||
        typeof meter !== 'string' ||
        meter.length === 0
      ) {
        res
          .status(400)
          .json(
            v1Error(
              'INVALID_REQUEST',
              'reference and meterNumber are required',
            ),
          );
        return;
      }
      let amount: number;
      try {
        amount = parsePounds(body?.amount);
        if (amount <= 0) throw new Error('Amount must be positive');
      } catch {
        res
          .status(400)
          .json(
            v1Error(
              'INVALID_REQUEST',
              'amount must be a positive decimal string',
            ),
          );
        return;
      }

      const behavior = ctx.behaviors.match({
        biller: 'ELECTROCO',
        operation: 'pay',
        accountRef: meter,
        reference,
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, v1Error))) return;
      const result = payments.pay({
        biller: 'ELECTROCO',
        reference,
        accountRef: meter,
        amountPiasters: amount,
        apiVersion: 'v1',
        failWith: behavior?.failWith,
      });
      if (!(await afterEffect(ctx, behavior, req, res, v1Error))) return;
      if (result.conflict) {
        res
          .status(409)
          .json(
            v1Error(
              'REFERENCE_CONFLICT',
              'Reference was already used with different details',
            ),
          );
        return;
      }
      await normalElectroDelay(ctx, behavior);
      sendV1Payment(res, result.payment);
    }),
  );

  router.get(
    '/v1/payments/:reference',
    asyncHandler(async (req, res) => {
      const reference = routeParam(req.params.reference);
      const behavior = ctx.behaviors.match({
        biller: 'ELECTROCO',
        operation: 'status',
        reference,
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, v1Error))) return;
      const payment = getPayment(ctx.db, 'ELECTROCO', reference);
      if (payment === undefined) {
        if (!(await afterEffect(ctx, behavior, req, res, v1Error))) return;
        res
          .status(404)
          .json(v1Error('PAYMENT_NOT_FOUND', 'Payment reference not found'));
        return;
      }
      await normalElectroDelay(ctx, behavior);
      if (!(await afterEffect(ctx, behavior, req, res, v1Error))) return;
      sendV1Payment(res, payment, false);
    }),
  );

  const v2 = Router();
  v2.use(electrocoV2Signature(ctx));
  v2.get(
    '/bills',
    asyncHandler(async (req, res) => {
      const meter = req.query.meter_no;
      if (typeof meter !== 'string' || meter.length === 0) {
        res
          .status(400)
          .json(v2Error('INVALID_REQUEST', 'meter_no is required'));
        return;
      }
      const behavior = ctx.behaviors.match({
        biller: 'ELECTROCO',
        operation: 'inquiry',
        accountRef: meter,
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, v2Error))) return;
      const bill = getBill(ctx.db, 'ELECTROCO', meter);
      await normalElectroDelay(ctx, behavior);
      if (!(await afterEffect(ctx, behavior, req, res, v2Error))) return;
      if (behavior?.failWith) {
        res
          .status(503)
          .json(v2Error(behavior.failWith, 'ElectroCo is unavailable'));
        return;
      }
      if (bill === undefined) {
        res
          .status(404)
          .json(v2Error('METER_NOT_FOUND', 'No bill exists for this meter'));
        return;
      }
      res.json({
        meter_no: meter,
        customer_name: bill.customer_name,
        amount_due_piasters: bill.amount_due_piasters,
        currency: 'EGP',
        due_date: bill.due_date,
        bill_id: electroBillId(meter, bill.due_date, ctx.clock.nowIso()),
      });
    }),
  );
  v2.post(
    '/payments',
    asyncHandler(async (req, res) => {
      const body = req.body as Record<string, unknown> | undefined;
      const reference = body?.payment_ref;
      const meter = body?.meter_no;
      if (
        !validReference(reference) ||
        typeof meter !== 'string' ||
        meter.length === 0
      ) {
        res
          .status(400)
          .json(
            v2Error('INVALID_REQUEST', 'payment_ref and meter_no are required'),
          );
        return;
      }
      let amount: number;
      try {
        amount = parsePiasters(body?.amount_piasters);
      } catch {
        res
          .status(400)
          .json(
            v2Error(
              'INVALID_REQUEST',
              'amount_piasters must be a positive integer',
            ),
          );
        return;
      }
      const behavior = ctx.behaviors.match({
        biller: 'ELECTROCO',
        operation: 'pay',
        accountRef: meter,
        reference,
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, v2Error))) return;
      const result = payments.pay({
        biller: 'ELECTROCO',
        reference,
        accountRef: meter,
        amountPiasters: amount,
        apiVersion: 'v2',
        failWith: behavior?.failWith,
      });
      if (!(await afterEffect(ctx, behavior, req, res, v2Error))) return;
      if (result.conflict) {
        res
          .status(409)
          .json(
            v2Error(
              'REFERENCE_CONFLICT',
              'Reference was already used with different details',
            ),
          );
        return;
      }
      await normalElectroDelay(ctx, behavior);
      sendV2Payment(res, result.payment);
    }),
  );
  v2.get(
    '/payments/:reference',
    asyncHandler(async (req, res) => {
      const reference = routeParam(req.params.reference);
      const behavior = ctx.behaviors.match({
        biller: 'ELECTROCO',
        operation: 'status',
        reference,
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, v2Error))) return;
      const payment = getPayment(ctx.db, 'ELECTROCO', reference);
      if (payment === undefined) {
        if (!(await afterEffect(ctx, behavior, req, res, v2Error))) return;
        res
          .status(404)
          .json(v2Error('PAYMENT_NOT_FOUND', 'Payment reference not found'));
        return;
      }
      await normalElectroDelay(ctx, behavior);
      if (!(await afterEffect(ctx, behavior, req, res, v2Error))) return;
      sendV2Payment(res, payment, false);
    }),
  );

  for (const version of ['v1', 'v2'] as const) {
    const path = version === 'v1' ? '/v1/settlements' : '/v2/settlements';
    router.get(
      path,
      asyncHandler(async (req, res) => {
        const date = req.query.date;
        const error = version === 'v1' ? v1Error : v2Error;
        if (typeof date !== 'string' || !isValidBusinessDate(date)) {
          res
            .status(400)
            .json(
              error('INVALID_DATE', 'date must be a valid YYYY-MM-DD date'),
            );
          return;
        }
        const behavior = ctx.behaviors.match({
          biller: 'ELECTROCO',
          operation: 'settlement',
        });
        res.locals.behaviorId = behavior?.id;
        if (!(await beforeEffect(ctx, behavior, req, res, error))) return;
        await normalElectroDelay(ctx, behavior);
        if (!(await afterEffect(ctx, behavior, req, res, error))) return;
        const csv = buildSettlement(ctx.db, 'ELECTROCO', date, version);
        res.locals.responseBody = csv;
        res.type('text/csv').send(csv);
      }),
    );
  }

  router.use('/v2', v2);
  return router;
}

function sendV1Payment(
  res: Response,
  payment: Payment,
  paymentResponse = true,
): void {
  if (payment.status === 'REFUSED') {
    const notFound = payment.error_code === 'METER_NOT_FOUND';
    res.status(paymentResponse ? (notFound ? 404 : 422) : 200).json({
      status: 'REFUSED',
      reference: payment.reference,
      errorCode: payment.error_code,
      message: payment.error_code,
    });
    return;
  }
  res.json({
    status: payment.status,
    reference: payment.reference,
    electroRef: payment.biller_reference,
    meterNumber: payment.account_ref,
    amount: formatPounds(payment.amount_piasters),
    paidAt: payment.completed_at,
  });
}

function sendV2Payment(
  res: Response,
  payment: Payment,
  paymentResponse = true,
): void {
  if (payment.status === 'REFUSED') {
    const code = payment.error_code ?? 'REFUSED';
    const message = code;
    if (paymentResponse) {
      res
        .status(code === 'METER_NOT_FOUND' ? 404 : 422)
        .json(v2Error(code, message));
    } else {
      res.json({
        status: 'REFUSED',
        payment_ref: payment.reference,
        electro_ref: payment.biller_reference,
        meter_no: payment.account_ref,
        amount_piasters: payment.amount_piasters,
        paid_at: payment.completed_at,
        error: { code, message },
      });
    }
    return;
  }
  res.json({
    status: payment.status,
    payment_ref: payment.reference,
    electro_ref: payment.biller_reference,
    meter_no: payment.account_ref,
    amount_piasters: payment.amount_piasters,
    paid_at: payment.completed_at,
  });
}

function v1Error(code: string, message: string): Record<string, string> {
  return { errorCode: code, message };
}

function v2Error(code: string, message: string): Record<string, unknown> {
  return { error: { code, message } };
}

function validReference(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}

function routeParam(value: string | string[]): string {
  return Array.isArray(value) ? (value[0] ?? '') : value;
}

function electroBillId(
  meter: string,
  dueDate: string | null,
  now: string,
): string {
  const period = (dueDate ?? now.slice(0, 7)).slice(0, 7).replaceAll('-', '');
  return `EB-${meter}-${period}`;
}

async function normalElectroDelay(
  ctx: Context,
  behavior: { delayMs: number | null } | undefined,
): Promise<void> {
  if (behavior?.delayMs !== null && behavior?.delayMs !== undefined) return;
  const delay = ctx.cfg.electrocoDelayMs * ctx.cfg.delayScale;
  if (delay > 0) {
    await new Promise<void>((resolve) => setTimeout(resolve, delay));
  }
}
