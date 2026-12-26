import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';

import { env } from '../config/env';
import { User, type AccountType, type UserDoc } from '../models/User';
import { forbidden, unauthenticated } from './errorHandler';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UserDoc;
    }
  }
}

interface TokenPayload {
  id: string;
  sid: string;
}

export function signToken(userId: string, sessionId: string): string {
  return jwt.sign({ id: userId, sid: sessionId } satisfies TokenPayload, env.jwtSecret, {
    expiresIn: env.jwtExpire as jwt.SignOptions['expiresIn'],
  });
}

function bearer(req: Request): string | null {
  const h = req.headers.authorization ?? '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : null;
}

/**
 * Requires a signed-in user. The account type is read from the database on
 * every request, so finishing sign-up or becoming an admin takes effect
 * without a new token.
 */
export async function protect(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const token = bearer(req);
    if (!token) throw unauthenticated();
    let payload: TokenPayload;
    try {
      payload = jwt.verify(token, env.jwtSecret) as TokenPayload;
    } catch {
      throw unauthenticated('Your session has expired. Sign in again.');
    }
    const user = await User.findById(payload.id);
    if (!user) throw unauthenticated('Your session has expired. Sign in again.');
    if (!payload.sid || payload.sid !== user.sessionId) {
      throw unauthenticated('You signed in on another device. Sign in again to use this one.');
    }
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

/** Requires one of the given account types. Use after [protect]. */
export const authorize =
  (...types: Exclude<AccountType, null>[]) =>
  (req: Request, _res: Response, next: NextFunction): void => {
    const t = req.user?.accountType ?? null;
    if (!t || !types.includes(t)) {
      next(forbidden(types.includes('admin') && types.length === 1 ? 'Admins only.' : 'This account cannot do that.'));
      return;
    }
    next();
  };

/** The signed-in user's id. Only valid after [protect]. */
export const uidOf = (req: Request): string => String(req.user!._id);
