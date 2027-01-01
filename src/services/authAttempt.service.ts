import { tooMany } from '../middleware/errorHandler';
import { AuthAttempt } from '../models/AuthAttempt';

const WINDOW_MS = 15 * 60 * 1000;

/** Texts allowed to one mobile in a 15-minute window. */
export const OTP_SEND_LIMIT = 5;
/** Code checks allowed for one mobile in a 15-minute window. */
export const OTP_VERIFY_LIMIT = 15;

/**
 * Counts one sign-in attempt for this phone number.
 * The count lives in MongoDB, so it does not depend on the caller IP
 * or on which server handled the request.
 */
export async function countPhoneAttempt(action: 'send' | 'verify', phone: string, limit: number): Promise<void> {
  const key = `${action}:${phone}`;
  const now = new Date();
  const windowStart = new Date(now.getTime() - WINDOW_MS);
  const expiresAt = new Date(now.getTime() + WINDOW_MS);

  const doc = await increment(key, now, windowStart, expiresAt);
  if (doc.count > limit) {
    throw tooMany('Too many attempts for this number. Please wait a while and try again.');
  }
}

async function increment(key: string, now: Date, windowStart: Date, expiresAt: Date) {
  try {
    const doc = await AuthAttempt.findOneAndUpdate(
      { key },
      [
        {
          $set: {
            count: {
              $cond: [{ $gt: ['$windowStartedAt', windowStart] }, { $add: ['$count', 1] }, 1],
            },
            windowStartedAt: {
              $cond: [{ $gt: ['$windowStartedAt', windowStart] }, '$windowStartedAt', now],
            },
            expiresAt: {
              $cond: [{ $gt: ['$windowStartedAt', windowStart] }, '$expiresAt', expiresAt],
            },
          },
        },
      ],
      { upsert: true, returnDocument: 'after', updatePipeline: true }
    );
    if (!doc) throw new Error('Could not record the sign-in attempt.');
    return doc;
  } catch (err) {
    // Two first attempts can race to create the same key. The loser retries once.
    if (!isDuplicateKey(err)) throw err;
    const doc = await AuthAttempt.findOneAndUpdate(
      { key },
      { $inc: { count: 1 } },
      { returnDocument: 'after' }
    );
    if (!doc) throw err;
    return doc;
  }
}

function isDuplicateKey(err: unknown): boolean {
  return Boolean(err && typeof err === 'object' && (err as { code?: number }).code === 11000);
}
