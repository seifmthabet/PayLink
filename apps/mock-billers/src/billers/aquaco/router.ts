import { Router, type Response } from 'express';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { beforeEffect, afterEffect } from '../../core/behavior-effects.js';
import { isValidBusinessDate } from '../../core/cairo-time.js';
import { formatPounds, parsePounds } from '../../core/money.js';
import { asyncHandler } from '../../core/http.js';
import type { Context } from '../../core/types.js';
import { getPayment } from '../../db/repositories.js';
import { buildSettlement } from '../../settlement/builder.js';
import { PaymentService } from '../payment-service.js';

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  trimValues: true,
  parseTagValue: false,
});
const OPERATIONS = [
  'GetBillRequest',
  'PayBillRequest',
  'GetPaymentStatusRequest',
] as const;

export function createAquaCoRouter(ctx: Context): Router {
  const router = Router();
  const payments = new PaymentService(
    ctx.db,
    () => ctx.clock.now(),
    ctx.cfg.tzBusiness,
    ctx.cfg.billMode,
  );

  router.post(
    '/ws',
    asyncHandler(async (req, res) => {
      if (!req.is('text/xml') && !req.is('application/soap+xml')) {
        sendSoapFault(res, 500, 'AQ-105', 'Malformed request');
        return;
      }
      if (
        typeof req.body !== 'string' ||
        /<!DOCTYPE|<!ENTITY/i.test(req.body)
      ) {
        sendSoapFault(res, 500, 'AQ-105', 'Malformed request');
        return;
      }

      let request: Record<string, unknown> | undefined;
      let operationName: (typeof OPERATIONS)[number] | undefined;
      try {
        const parsed = parser.parse(req.body) as Record<string, unknown>;
        if (XMLValidator.validate(req.body) !== true)
          throw new Error('Invalid XML');
        const envelope = (parsed.Envelope ?? parsed) as Record<string, unknown>;
        const body = envelope.Body as Record<string, unknown> | undefined;
        operationName =
          body === undefined
            ? undefined
            : OPERATIONS.find((name) => body[name] !== undefined);
        request =
          operationName === undefined
            ? undefined
            : (body?.[operationName] as Record<string, unknown>);
      } catch {
        sendSoapFault(res, 500, 'AQ-105', 'Malformed request');
        return;
      }
      if (request === undefined) {
        sendSoapFault(res, 500, 'AQ-105', 'Malformed request');
        return;
      }

      const operation =
        operationName === 'GetBillRequest'
          ? 'inquiry'
          : operationName === 'PayBillRequest'
            ? 'pay'
            : 'status';
      const accountRef = stringField(request.AccountNumber) ?? '';
      const reference = stringField(request.Reference) ?? '';
      const behavior = ctx.behaviors.match({
        biller: 'AQUACO',
        operation,
        accountRef,
        reference,
      });
      res.locals.behaviorId = behavior?.id;
      const fault = (_code: string, message: string) =>
        soapFault('AQ-201', message);
      if (!(await beforeEffect(ctx, behavior, req, res, fault))) return;

      const result = await processOperation(
        ctx,
        payments,
        operationName,
        request,
        behavior?.failWith,
      );
      if (behavior?.delayMs === null || behavior === undefined) {
        await aquaDelay(ctx);
      }
      if (!(await afterEffect(ctx, behavior, req, res, fault))) return;
      res.locals.responseBody = result;
      res.status(200).type('text/xml').send(result);
    }),
  );

  router.get(
    '/settlements',
    asyncHandler(async (req, res) => {
      const date = req.query.date;
      const behavior = ctx.behaviors.match({
        biller: 'AQUACO',
        operation: 'settlement',
      });
      res.locals.behaviorId = behavior?.id;
      const error = (_code: string, message: string) =>
        soapFault('AQ-201', message);
      if (!(await beforeEffect(ctx, behavior, req, res, error))) return;
      if (typeof date !== 'string' || !isValidBusinessDate(date)) {
        if (!(await afterEffect(ctx, behavior, req, res, error))) return;
        res.status(400).json({
          errorCode: 'INVALID_DATE',
          message: 'date must be a valid YYYY-MM-DD date',
        });
        return;
      }
      if (behavior?.failWith) {
        if (!(await afterEffect(ctx, behavior, req, res, error))) return;
        res.status(503).json({
          errorCode: behavior.failWith,
          message: behavior.failWith,
        });
        return;
      }
      if (!(await afterEffect(ctx, behavior, req, res, error))) return;
      const csv = buildSettlement(ctx.db, 'AQUACO', date);
      res.locals.responseBody = csv;
      res.type('text/csv').send(csv);
    }),
  );
  return router;
}

async function processOperation(
  ctx: Context,
  payments: PaymentService,
  name: (typeof OPERATIONS)[number] | undefined,
  request: Record<string, unknown>,
  failWith: string | null | undefined,
): Promise<string> {
  if (name === 'GetBillRequest') {
    const account = stringField(request.AccountNumber);
    if (!account)
      return soapResponse('GetBillResponse', {
        ResultCode: 'AQ-105',
        ResultMessage: 'Invalid request',
      });
    const bill = ctx.db
      .prepare(
        `SELECT * FROM bills WHERE biller = 'AQUACO' AND account_ref = ?`,
      )
      .get(account) as
      | {
          customer_name: string;
          amount_due_piasters: number;
          due_date: string | null;
        }
      | undefined;
    if (failWith)
      return soapResponse('GetBillResponse', {
        ResultCode: failWith,
        ResultMessage: failWith,
      });
    if (!bill)
      return soapResponse('GetBillResponse', {
        ResultCode: 'AQ-101',
        ResultMessage: 'Account not found',
      });
    return soapResponse('GetBillResponse', {
      ResultCode: '0',
      ResultMessage: 'OK',
      AccountNumber: account,
      CustomerName: bill.customer_name,
      OutstandingAmount: formatPounds(bill.amount_due_piasters),
      DueDate: bill.due_date ?? '',
    });
  }
  if (name === 'PayBillRequest') {
    const reference = stringField(request.Reference);
    const account = stringField(request.AccountNumber);
    let amount: number;
    try {
      amount = parsePounds(request.Amount);
      if (amount <= 0) throw new Error('Amount must be positive');
    } catch {
      return soapResponse('PayBillResponse', {
        ResultCode: 'AQ-105',
        ResultMessage: 'Invalid request',
      });
    }
    if (!reference || !account) {
      return soapResponse('PayBillResponse', {
        ResultCode: 'AQ-105',
        ResultMessage: 'Invalid request',
      });
    }
    const result = payments.pay({
      biller: 'AQUACO',
      reference,
      accountRef: account,
      amountPiasters: amount,
      failWith,
    });
    if (result.conflict) {
      return soapResponse('PayBillResponse', {
        ResultCode: 'AQ-104',
        ResultMessage: 'Reference reused with different details',
        Reference: reference,
      });
    }
    if (result.payment.status !== 'PAID') {
      return soapResponse('PayBillResponse', {
        ResultCode: result.payment.error_code ?? 'AQ-199',
        ResultMessage: result.payment.error_code ?? 'Payment refused',
        Reference: reference,
      });
    }
    return soapResponse('PayBillResponse', {
      ResultCode: '0',
      ResultMessage: 'OK',
      Reference: reference,
      AquaReceipt: result.payment.biller_reference,
      PaidAmount: formatPounds(result.payment.amount_piasters),
      PaidAt: result.payment.completed_at,
    });
  }

  const reference = stringField(request.Reference);
  if (!reference) {
    return soapResponse('GetPaymentStatusResponse', {
      ResultCode: 'AQ-105',
      ResultMessage: 'Invalid request',
    });
  }
  const payment = getPayment(ctx.db, 'AQUACO', reference);
  if (!payment) {
    return soapResponse('GetPaymentStatusResponse', {
      ResultCode: 'AQ-110',
      ResultMessage: 'Payment reference not found',
      Reference: reference,
    });
  }
  return soapResponse('GetPaymentStatusResponse', {
    ResultCode:
      payment.status === 'PAID' ? '0' : (payment.error_code ?? payment.status),
    ResultMessage:
      payment.status === 'PAID' ? 'OK' : (payment.error_code ?? payment.status),
    Reference: reference,
    AquaReceipt: payment.biller_reference,
    PaidAmount: formatPounds(payment.amount_piasters),
    PaidAt: payment.completed_at ?? '',
  });
}

function soapResponse(
  name: string,
  fields: Record<string, string | number | null>,
): string {
  const body = Object.entries(fields)
    .map(
      ([key, value]) =>
        `<${key}>${xmlEscape(value === null ? '' : String(value))}</${key}>`,
    )
    .join('');
  return `<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${name} xmlns="urn:aquaco:billing:v1">${body}</${name}></soap:Body></soap:Envelope>`;
}

function soapFault(code: string, message: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><soap:Fault><faultcode>soap:Client</faultcode><faultstring>${xmlEscape(message)}</faultstring><detail><ErrorCode>${xmlEscape(code)}</ErrorCode></detail></soap:Fault></soap:Body></soap:Envelope>`;
}

function sendSoapFault(
  res: Response,
  status: number,
  code: string,
  message: string,
): void {
  const body = soapFault(code, message);
  res.locals.responseBody = body;
  res.status(status).type('text/xml').send(body);
}

function stringField(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() : undefined;
}

function xmlEscape(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

async function aquaDelay(ctx: Context): Promise<void> {
  const delay =
    (ctx.cfg.aquacoMinDelayMs +
      ctx.rng() * (ctx.cfg.aquacoMaxDelayMs - ctx.cfg.aquacoMinDelayMs)) *
    ctx.cfg.delayScale;
  if (delay > 0)
    await new Promise<void>((resolve) => setTimeout(resolve, delay));
}
