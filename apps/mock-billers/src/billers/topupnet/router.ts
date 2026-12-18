import { createHash } from 'node:crypto';
import { Router, type Response } from 'express';
import { beforeEffect, afterEffect } from '../../core/behavior-effects.js';
import { isValidBusinessDate } from '../../core/cairo-time.js';
import { formatPounds, parsePounds } from '../../core/money.js';
import { asyncHandler } from '../../core/http.js';
import type { Context, Payment } from '../../core/types.js';
import { getPayment, insertPayment } from '../../db/repositories.js';
import { buildSettlement } from '../../settlement/builder.js';

const MSISDN_PATTERN = /^01[0125]\d{8}$/;
const FAILURE_CODE = 'OPERATOR_REJECTED';

export function createTopUpNetRouter(ctx: Context): Router {
  const router = Router();

  router.post(
    '/v1/topups',
    asyncHandler(async (req, res) => {
      const body = req.body as Record<string, unknown> | undefined;
      const reference = body?.reference;
      const msisdn = body?.msisdn;
      const callbackUrl = body?.callback_url;
      if (!validReference(reference)) {
        res
          .status(400)
          .json(topupError('INVALID_REQUEST', 'reference is required'));
        return;
      }
      if (typeof msisdn !== 'string' || !MSISDN_PATTERN.test(msisdn)) {
        res
          .status(422)
          .json(
            topupError(
              'INVALID_MSISDN',
              'msisdn is not a valid Egyptian mobile number',
            ),
          );
        return;
      }
      let amount: number;
      try {
        amount = parsePounds(body?.amount);
        if (amount < 500 || amount > 100_000) throw new Error('out of range');
      } catch {
        res
          .status(422)
          .json(
            topupError(
              'INVALID_AMOUNT',
              'amount must be between 5.00 and 1000.00',
            ),
          );
        return;
      }
      if (typeof callbackUrl !== 'string' || !validCallbackUrl(callbackUrl)) {
        res
          .status(422)
          .json(
            topupError(
              'INVALID_CALLBACK_URL',
              'callback_url must be a valid HTTP(S) URL',
            ),
          );
        return;
      }
      const apiServiceUrl = process.env.PAYLINK_API_URL?.trim();
      const deliveryCallbackUrl = apiServiceUrl
        ? new URL('/v1/callbacks/topupnet', `${apiServiceUrl.replace(/\/+$/, '')}/`).toString()
        : callbackUrl;

      const behavior = ctx.behaviors.match({
        biller: 'TOPUPNET',
        operation: 'pay',
        accountRef: msisdn,
        reference,
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, topupError))) return;
      const requestHash = createHash('sha256')
        .update(`TOPUPNET|${msisdn}|${amount}`)
        .digest('hex');
      const previous = getPayment(ctx.db, 'TOPUPNET', reference);
      if (previous !== undefined) {
        if (previous.request_hash !== requestHash) {
          if (!(await afterEffect(ctx, behavior, req, res, topupError))) return;
          res
            .status(409)
            .json(
              topupError(
                'REFERENCE_CONFLICT',
                'Reference was already used with different details',
              ),
            );
          return;
        }
        if (!(await afterEffect(ctx, behavior, req, res, topupError))) return;
        res.status(202).json(accepted(previous, operatorFor(msisdn)));
        return;
      }

      const now = ctx.clock.nowIso();
      const outcome =
        behavior?.callbackStatus ??
        (behavior?.failWith || msisdn === '01000000002' ? 'FAILED' : 'SUCCESS');
      const noCallback =
        behavior?.noCallback === true || msisdn === '01000000003';
      const callbackCount = Math.max(
        1,
        behavior?.callbackCount ?? (msisdn === '01000000004' ? 2 : 1),
      );
      const callbackBeforeResponse =
        behavior?.callbackBeforeResponse === true || msisdn === '01000000005';
      const delayMs = callbackBeforeResponse
        ? 0
        : (behavior?.callbackDelayMs ?? ctx.cfg.topupnetCallbackDelayMs) *
          ctx.cfg.delayScale;
      const dueAt = new Date(ctx.clock.now().getTime() + delayMs).toISOString();
      const transaction = ctx.db.transaction(() => {
        const payment = insertPayment(ctx.db, {
          biller: 'TOPUPNET',
          reference,
          accountRef: msisdn,
          amountPiasters: amount,
          status: 'PENDING',
          requestHash,
          now,
        });
        const callbackIds = noCallback
          ? []
          : ctx.scheduler.scheduleInTransaction({
              paymentId: payment.id,
              url: deliveryCallbackUrl,
              body: JSON.stringify({
                event: 'topup.completed',
                topup_id: payment.biller_reference,
                reference,
                status: outcome,
                amount: formatPounds(amount),
                timestamp: now,
                ...(outcome === 'FAILED'
                  ? { failure_code: behavior?.failWith ?? FAILURE_CODE }
                  : {}),
              }),
              dueAt,
              count: callbackCount,
            });
        return { payment, callbackIds };
      });
      const { payment, callbackIds } = transaction.immediate();
      if (callbackBeforeResponse) {
        for (const id of callbackIds) await ctx.scheduler.deliverNow(id);
      }

      if (!(await afterEffect(ctx, behavior, req, res, topupError))) return;
      res.status(202).json(accepted(payment, operatorFor(msisdn)));
    }),
  );

  router.get(
    '/v1/topups/:reference',
    asyncHandler(async (req, res) => {
      const reference = Array.isArray(req.params.reference)
        ? (req.params.reference[0] ?? '')
        : req.params.reference;
      const behavior = ctx.behaviors.match({
        biller: 'TOPUPNET',
        operation: 'status',
        reference,
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, topupError))) return;
      const payment = getPayment(ctx.db, 'TOPUPNET', reference);
      if (payment === undefined) {
        if (!(await afterEffect(ctx, behavior, req, res, topupError))) return;
        res
          .status(404)
          .json(topupError('TOPUP_NOT_FOUND', 'Top-up reference not found'));
        return;
      }
      if (!(await afterEffect(ctx, behavior, req, res, topupError))) return;
      sendState(res, payment);
    }),
  );

  router.get(
    '/v1/settlements',
    asyncHandler(async (req, res) => {
      const date = req.query.date;
      const behavior = ctx.behaviors.match({
        biller: 'TOPUPNET',
        operation: 'settlement',
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, topupError))) return;
      if (typeof date !== 'string' || !isValidBusinessDate(date)) {
        if (!(await afterEffect(ctx, behavior, req, res, topupError))) return;
        res
          .status(400)
          .json(
            topupError('INVALID_DATE', 'date must be a valid YYYY-MM-DD date'),
          );
        return;
      }
      if (behavior?.failWith) {
        if (!(await afterEffect(ctx, behavior, req, res, topupError))) return;
        res.status(503).json(topupError(behavior.failWith, behavior.failWith));
        return;
      }
      const csv = buildSettlement(ctx.db, 'TOPUPNET', date);
      if (!(await afterEffect(ctx, behavior, req, res, topupError))) return;
      res.locals.responseBody = csv;
      res.type('text/csv').send(csv);
    }),
  );
  return router;
}

function accepted(payment: Payment, msisdn: string): Record<string, unknown> {
  return {
    status: 'ACCEPTED',
    topup_id: payment.biller_reference,
    reference: payment.reference,
    operator: operatorFor(msisdn),
    state: topupState(payment.status),
  };
}

function sendState(res: Response, payment: Payment): void {
  res.json({
    reference: payment.reference,
    topup_id: payment.biller_reference,
    state: topupState(payment.status),
    failure_code: payment.error_code,
    amount: formatPounds(payment.amount_piasters),
    updated_at: payment.completed_at ?? payment.created_at,
  });
}

function topupState(status: Payment['status']): string {
  if (status === 'PAID') return 'SUCCESS';
  return status;
}

function operatorFor(msisdn: string): string {
  switch (msisdn.slice(0, 3)) {
    case '010':
      return 'VODAFONE';
    case '011':
      return 'ETISALAT';
    case '012':
      return 'ORANGE';
    default:
      return 'WE';
  }
}

function validCallbackUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function validReference(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}

function topupError(code: string, message: string): Record<string, string> {
  return { code, message };
}
