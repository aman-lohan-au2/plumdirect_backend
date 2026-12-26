import { env } from '../config/env';
import { unavailable } from '../middleware/errorHandler';
import { logger } from '../utils/logger';

/**
 * Sends a text. Uses Twilio when it is configured; otherwise, outside
 * production, prints the message to the console so you can sign in locally
 * without paying for SMS.
 *
 * Returns true when a real SMS was sent.
 */
export async function sendSms(to: string, body: string): Promise<boolean> {
  const { accountSid, authToken, from } = env.twilio;

  if (!accountSid || !authToken || !from) {
    if (env.isProduction) throw unavailable("We can't send texts right now. Please try again later.");
    logger.info(`📱 SMS to ${to}: ${body}`);
    return false;
  }

  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: to, From: from, Body: body }).toString(),
  });
  if (!res.ok) {
    logger.error('twilio failed', { status: res.status, body: await res.text() });
    throw unavailable("We can't send texts right now. Please try again later.");
  }
  return true;
}
