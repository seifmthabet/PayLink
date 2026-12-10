import { Router, type Response } from 'express';
import { beforeEffect, afterEffect } from '../../core/behavior-effects.js';
import { formatPounds, parsePounds } from '../../core/money.js';
import { asyncHandler } from '../../core/http.js';
import type { Context, Payment } from '../../core/types.js';
import { getBill, getPayment } from '../../db/repositories.js';
import { PaymentService } from '../payment-service.js';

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
        billId: `EB-${meter}-${(bill.due_date ?? ctx.clock.nowIso().slice(0, 7)).slice(0, 7).replaceAll('-', '')}`,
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
      sendPayment(res, result.payment);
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
      sendPayment(res, payment, false);
    }),
  );

  return router;
}

function sendPayment(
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

function v1Error(code: string, message: string): Record<string, string> {
  return { errorCode: code, message };
}

function validReference(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}

function routeParam(value: string | string[]): string {
  return Array.isArray(value) ? (value[0] ?? '') : value;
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
