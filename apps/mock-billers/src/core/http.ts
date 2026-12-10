import type { IncomingMessage, ServerResponse } from 'node:http';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** A request whose raw body bytes were kept (signatures hash the bytes that arrived). */
export type RawBodyRequest = Request & { rawBody?: Buffer };

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

type AsyncRequestHandler = (
  req: Request,
  res: Response,
  next: NextFunction,
) => Promise<void> | void;

/** Sends a rejected promise to the error handler, on Express 4 and 5 alike. */
export function asyncHandler(handler: AsyncRequestHandler): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

/** Closes the connection without answering: the "dropped connection" effect. */
export function destroySocket(res: Response): void {
  res.socket?.destroy();
}

/** True when the client has already hung up, for example after its own timeout. */
export function isClientGone(req: Request, res: Response): boolean {
  return req.socket.destroyed || (res.socket?.destroyed ?? false);
}

/** `verify` hook for `express.json()`: keeps the bytes before they are parsed. */
export function captureRawBody(
  req: IncomingMessage,
  _res: ServerResponse,
  buffer: Buffer,
): void {
  (req as RawBodyRequest).rawBody = buffer;
}
