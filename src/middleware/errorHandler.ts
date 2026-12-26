import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';

import { logger } from '../utils/logger';

/**
 * An error whose message is safe to show the user. The app puts [message]
 * straight into a toast, so write it as a sentence a homeowner understands.
 */
export class ApiError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public code = ''
  ) {
    super(message);
  }
}

export const badRequest = (message: string) => new ApiError(400, message, 'invalid-argument');
export const unauthenticated = (message = 'Sign in first.') => new ApiError(401, message, 'unauthenticated');
export const forbidden = (message: string) => new ApiError(403, message, 'permission-denied');
export const notFound = (message: string) => new ApiError(404, message, 'not-found');
export const conflict = (message: string) => new ApiError(409, message, 'failed-precondition');
export const tooMany = (message: string) => new ApiError(429, message, 'resource-exhausted');
export const unavailable = (message: string) => new ApiError(503, message, 'unavailable');

/** Lets async route handlers throw instead of calling next(err). */
export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export const routeNotFound: RequestHandler = (req, _res, next) => {
  next(new ApiError(404, `Not found: ${req.method} ${req.originalUrl}`, 'not-found'));
};

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  let status = 500;
  let message = 'Something went wrong. Please try again.';
  let code = 'internal';

  if (err instanceof ApiError) {
    status = err.statusCode;
    message = err.message;
    code = err.code;
  } else if (err instanceof multer.MulterError) {
    status = 400;
    code = 'invalid-argument';
    message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'That photo is too large. Use one under 10 MB.'
        : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
          ? 'Add up to 6 photos.'
          : 'That upload did not work. Try again.';
  } else if (err && typeof err === 'object' && (err as { name?: string }).name === 'CastError') {
    status = 404;
    code = 'not-found';
    message = 'That item no longer exists.';
  } else if (err && typeof err === 'object' && (err as { type?: string }).type === 'entity.parse.failed') {
    status = 400;
    code = 'invalid-argument';
    message = 'The request was not valid.';
  }

  if (status >= 500) {
    logger.error(`${req.method} ${req.originalUrl} failed`, {
      error: err instanceof Error ? err.stack : String(err),
    });
  }

  res.status(status).json({ success: false, message, code });
}
