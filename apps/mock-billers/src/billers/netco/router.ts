import { Router } from 'express';
import { beforeEffect, afterEffect } from '../../core/behavior-effects.js';
import { asyncHandler } from '../../core/http.js';
import { isValidBusinessDate } from '../../core/cairo-time.js';
import type { Context } from '../../core/types.js';
import { buildSettlement } from '../../settlement/builder.js';
import { acceptBatch } from './service.js';

export function createNetCoRouter(ctx: Context): Router {
  const router = Router();
  const errorBody = (code: string, message: string) => ({
    error: code,
    message,
  });
  router.get(
    '/v1/bills',
    asyncHandler(async (req, res) => {
      const behavior = ctx.behaviors.match({
        biller: 'NETCO',
        operation: 'inquiry',
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, errorBody))) return;
      if (!(await afterEffect(ctx, behavior, req, res, errorBody))) return;
      res.status(501).json({ error: 'INQUIRY_NOT_SUPPORTED' });
    }),
  );
  router.post(
    '/v1/batches',
    asyncHandler(async (req, res) => {
      const behavior = ctx.behaviors.match({
        biller: 'NETCO',
        operation: 'pay',
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, errorBody))) return;
      if (!req.is('text/csv') || typeof req.body !== 'string') {
        if (!(await afterEffect(ctx, behavior, req, res, errorBody))) return;
        res.status(400).json({ error: 'INVALID_CONTENT_TYPE' });
        return;
      }
      let batch: ReturnType<typeof acceptBatch>;
      try {
        batch = acceptBatch(ctx.db, {
          content: req.body,
          fileName: req.get('X-File-Name') ?? null,
          now: ctx.clock.now(),
          readyAt: new Date(
            ctx.clock.now().getTime() +
              ctx.cfg.netcoResultDelayMs * ctx.cfg.delayScale,
          ),
          tzBusiness: ctx.cfg.tzBusiness,
        });
      } catch (error) {
        if (!(await afterEffect(ctx, behavior, req, res, errorBody))) return;
        res.status(400).json({
          error: 'INVALID_BATCH',
          message: error instanceof Error ? error.message : String(error),
        });
        return;
      }
      if (!(await afterEffect(ctx, behavior, req, res, errorBody))) return;
      res.status(202).json({
        batch_id: batch.batchId,
        rows: batch.rows,
        status: 'RECEIVED',
        result_available_at: batch.resultAvailableAt,
      });
    }),
  );
  router.get(
    '/v1/batches/:batchId/result',
    asyncHandler(async (req, res) => {
      const batchId = Array.isArray(req.params.batchId)
        ? (req.params.batchId[0] ?? '')
        : req.params.batchId;
      const behavior = ctx.behaviors.match({
        biller: 'NETCO',
        operation: 'status',
        reference: batchId,
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, errorBody))) return;
      const batch = ctx.db
        .prepare('SELECT * FROM batches WHERE batch_id = ?')
        .get(batchId) as
        | { result_content: string; ready_at: string; status: string }
        | undefined;
      if (!batch) {
        if (!(await afterEffect(ctx, behavior, req, res, errorBody))) return;
        res.status(404).json({ error: 'BATCH_NOT_FOUND' });
        return;
      }
      if (
        batch.status !== 'PROCESSED' &&
        batch.ready_at <= ctx.clock.nowIso()
      ) {
        ctx.db
          .prepare(`UPDATE batches SET status = 'PROCESSED' WHERE batch_id = ?`)
          .run(batchId);
        batch.status = 'PROCESSED';
      }
      if (batch.status !== 'PROCESSED') {
        if (!(await afterEffect(ctx, behavior, req, res, errorBody))) return;
        res.status(202).json({ status: 'PROCESSING' });
        return;
      }
      if (!(await afterEffect(ctx, behavior, req, res, errorBody))) return;
      res.locals.responseBody = batch.result_content;
      res.type('text/csv').send(batch.result_content);
    }),
  );
  router.get(
    '/v1/settlements',
    asyncHandler(async (req, res) => {
      const date = req.query.date;
      const behavior = ctx.behaviors.match({
        biller: 'NETCO',
        operation: 'settlement',
      });
      res.locals.behaviorId = behavior?.id;
      if (!(await beforeEffect(ctx, behavior, req, res, errorBody))) return;
      if (typeof date !== 'string' || !isValidBusinessDate(date)) {
        if (!(await afterEffect(ctx, behavior, req, res, errorBody))) return;
        res.status(400).json({ error: 'INVALID_DATE' });
        return;
      }
      const csv = buildSettlement(ctx.db, 'NETCO', date);
      if (!(await afterEffect(ctx, behavior, req, res, errorBody))) return;
      res.locals.responseBody = csv;
      res.type('text/csv').send(csv);
    }),
  );
  return router;
}
