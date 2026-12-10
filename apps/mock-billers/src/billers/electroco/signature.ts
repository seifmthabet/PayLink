import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import type { Context } from '../../core/types.js';
import type { RawBodyRequest } from '../../core/http.js';

export function electrocoV2Signature(ctx: Context): RequestHandler {
  return (req, res, next) => {
    const keyId = req.get('X-Key-Id');
    const timestamp = req.get('X-Timestamp');
    const nonce = req.get('X-Nonce');
    const signature = req.get('X-Signature');
    if (!keyId || !timestamp || !nonce || !signature) {
      sendError(
        res,
        401,
        'SIGNATURE_MISSING',
        'Required signature headers are missing',
      );
      return;
    }

    const secret = ctx.cfg.electrocoV2Keys[keyId];
    if (secret === undefined) {
      sendError(res, 401, 'KEY_UNKNOWN', 'Unknown signing key');
      return;
    }
    if (!/^\d+$/.test(timestamp) || !/^[\w-]{1,128}$/.test(nonce)) {
      sendError(res, 401, 'SIGNATURE_INVALID', 'Malformed signature headers');
      return;
    }

    const timestampSeconds = Number(timestamp);
    const mockSeconds = Math.floor(ctx.clock.now().getTime() / 1000);
    if (
      !Number.isSafeInteger(timestampSeconds) ||
      Math.abs(mockSeconds - timestampSeconds) > ctx.cfg.signatureSkewSeconds
    ) {
      sendError(
        res,
        401,
        'TIMESTAMP_SKEW',
        'Request timestamp is outside the allowed window',
      );
      return;
    }

    const rawBody = (req as RawBodyRequest).rawBody ?? Buffer.alloc(0);
    const bodyHash = createHash('sha256').update(rawBody).digest('hex');
    const canonical = [
      req.method.toUpperCase(),
      req.originalUrl,
      timestamp,
      nonce,
      bodyHash,
    ].join('\n');
    const expected = createHmac('sha256', secret).update(canonical).digest();
    const received = /^[a-f0-9]{64}$/.test(signature)
      ? Buffer.from(signature, 'hex')
      : Buffer.alloc(0);
    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      sendError(
        res,
        401,
        'SIGNATURE_INVALID',
        'Request signature does not match',
      );
      return;
    }

    const cutoff = new Date(
      ctx.clock.now().getTime() - ctx.cfg.signatureSkewSeconds * 2000,
    ).toISOString();
    ctx.db.prepare('DELETE FROM nonces WHERE seen_at < ?').run(cutoff);
    try {
      ctx.db
        .prepare('INSERT INTO nonces (key_id, nonce, seen_at) VALUES (?, ?, ?)')
        .run(keyId, nonce, ctx.clock.nowIso());
    } catch (error) {
      if (isUniqueConstraint(error)) {
        sendError(res, 409, 'NONCE_REUSED', 'Nonce has already been used');
        return;
      }
      next(error);
      return;
    }
    next();
  };
}

function sendError(
  res: Parameters<RequestHandler>[1],
  status: number,
  code: string,
  message: string,
): void {
  res.status(status).json({ error: { code, message } });
}

function isUniqueConstraint(error: unknown): boolean {
  return (
    error instanceof Error && error.message.includes('UNIQUE constraint failed')
  );
}

export function bodyBytes(req: Request): Buffer {
  return (req as RawBodyRequest).rawBody ?? Buffer.alloc(0);
}
