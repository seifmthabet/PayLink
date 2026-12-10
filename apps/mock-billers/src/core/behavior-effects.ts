import type { Request, Response } from 'express';
import type { Behavior } from '../behaviors/engine.js';
import type { Context } from './types.js';
import { destroySocket, isClientGone, sleep } from './http.js';

export async function beforeEffect(
  ctx: Context,
  behavior: Behavior | undefined,
  req: Request,
  res: Response,
  errorBody: (code: string, message: string) => unknown,
): Promise<boolean> {
  if (behavior === undefined || behavior.delayMode !== 'before') return true;
  await delay(ctx, behavior);
  if (isClientGone(req, res)) return false;
  if (behavior.closeConnection) {
    destroySocket(res);
    return false;
  }
  if (behavior.httpStatus !== null) {
    res
      .status(behavior.httpStatus)
      .json(errorBody('BILLER_ERROR', 'Simulated infrastructure failure'));
    return false;
  }
  return true;
}

export async function afterEffect(
  ctx: Context,
  behavior: Behavior | undefined,
  req: Request,
  res: Response,
  errorBody: (code: string, message: string) => unknown,
): Promise<boolean> {
  if (behavior === undefined || behavior.delayMode !== 'after') return true;
  await delay(ctx, behavior);
  if (behavior.closeConnection) {
    destroySocket(res);
    return false;
  }
  if (behavior.httpStatus !== null) {
    res
      .status(behavior.httpStatus)
      .json(errorBody('BILLER_ERROR', 'Simulated infrastructure failure'));
    return false;
  }
  return !isClientGone(req, res);
}

async function delay(ctx: Context, behavior: Behavior): Promise<void> {
  const delayMs = behavior.delayMs;
  if (delayMs !== null && delayMs > 0) {
    await sleep(delayMs * ctx.cfg.delayScale);
  }
}
