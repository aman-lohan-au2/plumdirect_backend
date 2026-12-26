import { promises as dns } from 'node:dns';

import { env } from '../config/env';
import { conflict, unavailable } from '../middleware/errorHandler';
import { logger } from '../utils/logger';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DISPOSABLE = new Set([
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'tempmail.com',
  'temp-mail.org',
  'yopmail.com',
  'trashmail.com',
  'sharklasers.com',
  'getnada.com',
  'dispostable.com',
]);

/**
 * Checks an email address is real enough to send to: correct shape, not a
 * throwaway inbox, and the domain actually accepts mail (it has MX records).
 * Returns null when it is fine, or a sentence explaining the problem.
 */
export async function emailProblem(email: string): Promise<string | null> {
  if (!EMAIL_RE.test(email)) return "That doesn't look like an email address.";
  const domain = email.split('@')[1].toLowerCase();
  if (DISPOSABLE.has(domain)) return 'Please use a permanent email address.';
  // example.com is reserved for documentation; allow it for seeded demo data.
  if (!env.isProduction && domain === 'example.com') return null;
  try {
    const mx = await dns.resolveMx(domain);
    if (mx.length === 0) return `${domain} can't receive email. Check the spelling.`;
  } catch {
    return `${domain} can't receive email. Check the spelling.`;
  }
  return null;
}

/** Sends a verification code. Returns true when a real email went out. */
export async function sendCodeEmail(to: string, code: string): Promise<boolean> {
  if (!env.resend.apiKey) {
    if (env.isProduction) throw conflict('Email sending is not set up yet.');
    logger.info(`📧 Email code for ${to}: ${code}`);
    return false;
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.resend.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.resend.from,
      to: [to],
      subject: `${code} is your Plumb Direct code`,
      text: `Your Plumb Direct verification code is ${code}. It expires in 10 minutes. If you didn't ask for this, you can ignore this email.`,
      html: `<div style="font-family:Arial,sans-serif;font-size:16px;color:#1a1c1e">
        <p>Your Plumb Direct verification code is:</p>
        <p style="font-size:32px;font-weight:700;letter-spacing:6px;color:#1565C0">${code}</p>
        <p>It expires in 10 minutes. If you didn't ask for this, you can ignore this email.</p></div>`,
    }),
  });
  if (!res.ok) {
    logger.error('resend failed', { status: res.status, body: await res.text() });
    throw unavailable("We couldn't send the email. Try again in a minute.");
  }
  return true;
}
