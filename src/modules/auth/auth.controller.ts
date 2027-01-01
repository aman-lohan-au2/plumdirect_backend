import { createHash, randomInt, randomUUID } from 'node:crypto';

import type { Request, Response } from 'express';

import { env } from '../../config/env';
import { SUBSCRIPTION_RULES } from '../../constants/rules';
import { signToken, uidOf } from '../../middleware/auth';
import { badRequest, conflict, forbidden, tooMany, unauthenticated } from '../../middleware/errorHandler';
import { Customer } from '../../models/Customer';
import { Device } from '../../models/Device';
import { EmailCode } from '../../models/EmailCode';
import { OtpCode } from '../../models/OtpCode';
import { Plumber } from '../../models/Plumber';
import { User } from '../../models/User';
import { countPhoneAttempt, OTP_SEND_LIMIT, OTP_VERIFY_LIMIT } from '../../services/authAttempt.service';
import { emailProblem, sendCodeEmail } from '../../services/email.service';
import { lookupPostcode, toPoint } from '../../services/geo.service';
import { notifyAdmins } from '../../services/notify.service';
import { sendSms } from '../../services/sms.service';

const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_AFTER_MS = 30 * 1000;
const MAX_ATTEMPTS = 5;

const hash = (key: string, code: string) => createHash('sha256').update(`${key}:${code}`).digest('hex');
const sixDigits = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

/** Turns "07700 900123" or "7700900123" into "+447700900123". */
export function toE164(raw: string): string {
  let d = String(raw ?? '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) return d;
  if (d.startsWith('44')) return `+${d}`;
  if (d.startsWith('0')) d = d.slice(1);
  return `+44${d}`;
}

const UK_MOBILE_RE = /^\+447\d{9}$/;

function userJson(u: { _id: unknown; phone: string; accountType: string | null }) {
  return { id: String(u._id), phone: u.phone, accountType: u.accountType ?? null };
}

// ── Phone sign-in ──────────────────────────────────────────────────────────

/** Step 1: texts a 6-digit code. Only UK mobiles, like the Firebase SMS region policy. */
export async function sendOtp(req: Request, res: Response) {
  const phone = toE164(req.body?.phone);
  if (!UK_MOBILE_RE.test(phone)) throw badRequest('Enter a valid UK mobile number.');
  await countPhoneAttempt('send', phone, OTP_SEND_LIMIT);

  const existing = await OtpCode.findOne({ phone }).lean();
  if (existing && Date.now() - new Date(existing.sentAt).getTime() < RESEND_AFTER_MS) {
    throw tooMany('Please wait a moment before asking for another code.');
  }

  const code = sixDigits();
  await OtpCode.findOneAndUpdate(
    { phone },
    { phone, hash: hash(phone, code), attempts: 0, sentAt: new Date(), expiresAt: new Date(Date.now() + CODE_TTL_MS) },
    { upsert: true }
  );
  const sent = await sendSms(phone, `${code} is your Plumb Direct code. It expires in 10 minutes.`);

  // Outside production the code comes back in the response, so the app can
  // show it in a debug hint and the seed script can sign in.
  res.json({ success: true, data: { phone, ...(sent || env.isProduction ? {} : { devCode: code }) } });
}

/** Step 2: checks the code. Creates the user on first sign-in and returns a token. */
export async function verifyOtp(req: Request, res: Response) {
  const phone = toE164(req.body?.phone);
  const code = String(req.body?.code ?? '').trim();
  if (!UK_MOBILE_RE.test(phone)) throw badRequest('Enter a valid UK mobile number.');
  await countPhoneAttempt('verify', phone, OTP_VERIFY_LIMIT);

  const otp = await OtpCode.findOne({ phone });
  if (!otp || otp.expiresAt.getTime() < Date.now()) throw badRequest('That code has expired. Ask for a new one.');
  if (otp.attempts >= MAX_ATTEMPTS) throw tooMany('Too many tries. Ask for a new code.');
  if (otp.hash !== hash(phone, code)) {
    otp.attempts += 1;
    await otp.save();
    throw badRequest('That code is not right.');
  }
  await otp.deleteOne();

  const sessionId = randomUUID();
  const user = await User.findOneAndUpdate(
    { phone },
    { $setOnInsert: { phone, accountType: null }, $set: { lastSignInAt: new Date(), sessionId } },
    { upsert: true, returnDocument: 'after' }
  );
  // The previous phone is signed out, so it must stop getting this account's pushes.
  await Device.deleteMany({ userId: String(user._id) });
  res.json({ success: true, data: { token: signToken(String(user._id), sessionId), user: userJson(user) } });
}

export async function me(req: Request, res: Response) {
  res.json({ success: true, data: { user: userJson(req.user!) } });
}

// ── Email ──────────────────────────────────────────────────────────────────

export async function checkEmail(req: Request, res: Response) {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const problem = await emailProblem(email);
  res.json({ success: true, data: { valid: problem === null, message: problem } });
}

/** Sends a 6-digit code to an email address the signed-in user wants to verify. */
export async function sendEmailCode(req: Request, res: Response) {
  const uid = uidOf(req);
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const problem = await emailProblem(email);
  if (problem) throw badRequest(problem);

  const existing = await EmailCode.findOne({ userId: uid }).lean();
  if (existing && Date.now() - new Date(existing.sentAt).getTime() < 45 * 1000) {
    throw tooMany('Please wait a moment before asking for another code.');
  }

  const code = sixDigits();
  await EmailCode.findOneAndUpdate(
    { userId: uid },
    {
      userId: uid,
      email,
      hash: hash(uid, code),
      attempts: 0,
      verified: false,
      sentAt: new Date(),
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
      verifiedAt: null,
    },
    { upsert: true }
  );
  const sent = await sendCodeEmail(email, code);
  res.json({ success: true, data: { sent: true, dev: !sent, ...(sent || env.isProduction ? {} : { devCode: code }) } });
}

export async function verifyEmailCode(req: Request, res: Response) {
  const uid = uidOf(req);
  const code = String(req.body?.code ?? '').trim();
  const d = await EmailCode.findOne({ userId: uid });
  if (!d) throw conflict('Ask for a code first.');
  if (!d.verified) {
    if (d.expiresAt.getTime() < Date.now()) throw badRequest('That code has expired. Ask for a new one.');
    if (d.attempts >= MAX_ATTEMPTS) throw tooMany('Too many tries. Ask for a new code.');
    if (hash(uid, code) !== d.hash) {
      d.attempts += 1;
      await d.save();
      throw badRequest('That code is not right.');
    }
    d.verified = true;
    d.verifiedAt = new Date();
    await d.save();
  }
  res.json({ success: true, data: { verified: true, email: d.email } });
}

// ── Sign-up ────────────────────────────────────────────────────────────────

/**
 * Finishes sign-up after phone verification: sets the account type and
 * creates the profile. An account's type is fixed once set.
 */
export async function completeSignup(req: Request, res: Response) {
  const user = req.user!;
  const uid = String(user._id);
  const role = String(req.body?.role ?? '');
  if (role !== 'customer' && role !== 'plumber') throw badRequest('Unknown account type.');

  if (user.accountType && user.accountType !== role) {
    throw conflict(
      `This number is already registered as a ${user.accountType}. Use a different number for a ${role} account.`
    );
  }

  const name = String(req.body?.name ?? '').trim().slice(0, 80);
  if (name.length < 2) throw badRequest('Enter your name.');

  if (role === 'customer') {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const problem = await emailProblem(email);
    if (problem) throw badRequest(problem);
    await Customer.findByIdAndUpdate(
      uid,
      { $set: { name, email, phone: user.phone, marketing: req.body?.marketing === true } },
      { upsert: true }
    );
  } else {
    const codes = await EmailCode.findOne({ userId: uid }).lean();
    if (!codes?.verified) throw conflict('Verify your email address first.');

    const photoIdPath = String(req.body?.photoIdPath ?? '');
    if (!photoIdPath.startsWith(`verification/${uid}/`)) throw conflict('Upload a photo of your ID first.');

    const place = await lookupPostcode(String(req.body?.postcode ?? ''));
    const radiusMiles = Math.min(50, Math.max(5, Number(req.body?.radiusMiles) || 15));
    const gasSafeNumber = String(req.body?.gasSafeNumber ?? '').replace(/\D/g, '').slice(0, 7) || null;

    const existing = await Plumber.exists({ _id: uid });
    await Plumber.findByIdAndUpdate(
      uid,
      {
        $set: {
          displayName: name,
          businessName: String(req.body?.businessName ?? '').trim().slice(0, 80) || null,
          phone: user.phone,
          email: codes.email,
          emailVerified: true,
          documents: { photoId: photoIdPath },
          gasSafeNumber,
          gasSafeVerified: false,
          verification: env.autoApprovePlumbers ? 'approved' : 'pending',
          baseTown: place.town,
          basePostcode: place.postcode,
          baseAddress: place.address,
          baseLocation: toPoint(place.lat, place.lng),
          serviceRadiusKm: Math.round(radiusMiles / 0.621371),
        },
        ...(existing
          ? {}
          : {
              $setOnInsert: {
                subscription: 'trialing',
                trialEndsAt: new Date(Date.now() + SUBSCRIPTION_RULES.freeTrialDays * 24 * 60 * 60 * 1000),
                completedJobs: 0,
                rating: null,
                reviewCount: 0,
                ratingTotal: 0,
                services: ['General plumbing'],
              },
            }),
      },
      { upsert: true }
    );
  }

  user.accountType = role;
  await user.save();

  if (role === 'plumber' && !env.autoApprovePlumbers) {
    await notifyAdmins(
      { title: 'New plumber to check', body: `${name} has signed up and is waiting for an ID check.` },
      { type: 'admin_plumber', plumberId: uid }
    );
  }
  res.json({ success: true, data: { user: userJson(user) } });
}

/** Lets a phone number on the ADMIN_PHONES list turn its account into an admin. */
export async function makeMeAdmin(req: Request, res: Response) {
  const user = req.user!;
  if (!user.phone) throw unauthenticated();
  if (!env.adminPhones.includes(user.phone)) throw forbidden('This number is not an admin.');
  user.accountType = 'admin';
  await user.save();
  res.json({ success: true, data: { user: userJson(user) } });
}

// ── Devices (push tokens) ──────────────────────────────────────────────────

export async function registerDevice(req: Request, res: Response) {
  const user = req.user!;
  const token = String(req.body?.token ?? '').trim();
  if (!token) throw badRequest('token is required.');
  if (!user.accountType) throw conflict('Finish signing up first.');
  await Device.findOneAndUpdate(
    { token },
    { token, userId: String(user._id), role: user.accountType, platform: String(req.body?.platform ?? '') },
    { upsert: true }
  );
  res.json({ success: true });
}

/** Called on sign-out so this phone stops getting the old account's pushes. */
export async function unregisterDevice(req: Request, res: Response) {
  await Device.deleteOne({ token: String(req.params.token), userId: uidOf(req) });
  res.json({ success: true });
}
