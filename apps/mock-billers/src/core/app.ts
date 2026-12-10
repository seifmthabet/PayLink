import express, {
  type ErrorRequestHandler,
  type Express,
  type RequestHandler,
  type Router,
} from 'express';
import { randomUUID } from 'node:crypto';
import type { BillerCode } from './biller-code.js';
import type { Context } from './types.js';
import { captureRawBody } from './http.js';

export function createBillerApp(
  ctx: Context,
  biller: BillerCode,
  router: Router,
): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use(requestMetadata(ctx, biller));
  app.use(express.json({ limit: '64kb', verify: captureRawBody }));
  app.use(
    express.text({
      type: ['text/xml', 'application/soap+xml', 'text/csv'],
      limit: '64kb',
    }),
  );
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', biller, process_id: process.pid });
  });
  app.use(router);
  app.use((_req, res) => {
    res.status(404).json({ error: 'NOT_FOUND' });
  });
  app.use(errorHandler(biller));
  return app;
}

export function createControlApp(router: Router): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.use((_req, res, next) => {
    const requestId = _req.get('X-Request-Id');
    res.setHeader(
      'X-Request-Id',
      requestId && requestId.length <= 128 ? requestId : randomUUID(),
    );
    next();
  });
  app.use(express.json({ limit: '64kb' }));
  app.use(router);
  app.use((_req, res) => res.status(404).json({ error: 'NOT_FOUND' }));
  app.use(errorHandler('ELECTROCO'));
  return app;
}

function requestMetadata(ctx: Context, biller: BillerCode): RequestHandler {
  return (req, res, next) => {
    const incoming = req.get('X-Request-Id');
    const requestId =
      incoming && incoming.length <= 128 ? incoming : randomUUID();
    const started = process.hrtime.bigint();
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('X-Mock-Biller', biller);
    res.on('finish', () => {
      const logMode = ctx.cfg.requestLog;
      if (logMode === 'off' || (logMode === 'errors' && res.statusCode < 400))
        return;
      const rawBody = Buffer.isBuffer(req.body)
        ? req.body.toString('utf8')
        : typeof req.body === 'string'
          ? req.body
          : req.body === undefined
            ? ''
            : JSON.stringify(req.body);
      const responseBody = res.locals.responseBody ?? '';
      const headers = JSON.stringify({
        'content-type': req.get('content-type'),
        'x-key-id': req.get('x-key-id'),
        'x-timestamp': req.get('x-timestamp'),
        'x-nonce': req.get('x-nonce'),
        'x-signature': req.get('x-signature'),
      });
      ctx.db
        .prepare(
          `INSERT INTO request_log
           (ts, request_id, biller, method, path, headers, body, status, response, latency_ms, behavior_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          ctx.clock.nowIso(),
          requestId,
          biller,
          req.method,
          req.originalUrl,
          truncate(headers),
          truncate(rawBody),
          res.statusCode,
          truncate(responseBody),
          Number((process.hrtime.bigint() - started) / 1_000_000n),
          res.locals.behaviorId ?? null,
        );
      process.stdout.write(
        `${JSON.stringify({
          ts: ctx.clock.nowIso(),
          level: res.statusCode >= 400 ? 'error' : 'info',
          request_id: requestId,
          biller,
          method: req.method,
          path: req.originalUrl,
          status: res.statusCode,
        })}\n`,
      );
    });
    const json = res.json.bind(res);
    res.json = ((body: unknown) => {
      res.locals.responseBody = JSON.stringify(body);
      return json(body);
    }) as typeof res.json;
    next();
  };
}

function errorHandler(biller: BillerCode): ErrorRequestHandler {
  return (error, req, res, next) => {
    if (res.headersSent) {
      next(error);
      return;
    }

    if (error?.type === 'entity.parse.failed') {
      if (biller === 'AQUACO') {
        const body = soapFault('AQ-105', 'Malformed request');
        res.status(500).type('text/xml').send(body);
        return;
      }
      res.status(400).json(
        biller === 'ELECTROCO' && !req.path.startsWith('/v2/')
          ? { errorCode: 'INVALID_REQUEST', message: 'Invalid JSON body' }
          : {
              error: {
                code: 'INVALID_REQUEST',
                message: 'Invalid JSON body',
              },
            },
      );
      return;
    }
    if (error?.type === 'entity.too.large') {
      res.status(413).json({ error: 'PAYLOAD_TOO_LARGE' });
      return;
    }

    function soapFault(code: string, message: string): string {
      return `<?xml version="1.0" encoding="UTF-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><soap:Fault><faultcode>soap:Client</faultcode><faultstring>${message}</faultstring><detail><ErrorCode>${code}</ErrorCode></detail></soap:Fault></soap:Body></soap:Envelope>`;
    }

    process.stderr.write(
      `${JSON.stringify({
        ts: new Date().toISOString(),
        level: 'error',
        biller,
        message: error instanceof Error ? error.message : String(error),
      })}\n`,
    );
    if (biller === 'AQUACO') {
      const body = soapFault('AQ-199', 'System error');
      res.locals.responseBody = body;
      res.status(500).type('text/xml').send(body);
      return;
    }
    res
      .status(500)
      .json(
        biller === 'ELECTROCO' && req.path.startsWith('/v2/')
          ? {
              error: {
                code: 'INTERNAL_ERROR',
                message: 'Unexpected biller error',
              },
            }
          : { errorCode: 'INTERNAL_ERROR', message: 'Unexpected biller error' },
      );
  };
}

function truncate(value: string): string {
  return value.length > 8192 ? `${value.slice(0, 8192)}…` : value;
}
