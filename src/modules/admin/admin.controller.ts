import type { Request, Response } from 'express';

import { SUBSCRIPTION_RULES } from '../../constants/rules';
import { badRequest, conflict, notFound } from '../../middleware/errorHandler';
import { Job } from '../../models/Job';
import { Plumber } from '../../models/Plumber';
import { Review } from '../../models/Review';
import { User } from '../../models/User';
import { lookupPostcode, toPoint } from '../../services/geo.service';
import { notifyUser } from '../../services/notify.service';
import { privateFilePath } from '../../services/storage.service';
import { customerJobDto, reviewDto } from '../../utils/dto';
import { toE164 } from '../auth/auth.controller';

/** Plumbers waiting for their ID to be checked, oldest first. */
export async function pendingPlumbers(_req: Request, res: Response) {
  const list = await Plumber.find({ verification: 'pending' }).sort({ createdAt: 1 }).limit(100).lean();
  res.json({
    success: true,
    data: list.map((p) => ({
      id: String(p._id),
      displayName: p.displayName,
      businessName: p.businessName ?? null,
      phone: p.phone,
      email: p.email,
      baseTown: p.baseTown,
      basePostcode: p.basePostcode,
      gasSafeNumber: p.gasSafeNumber ?? null,
      gasSafeVerified: p.gasSafeVerified,
      hasPhotoId: Boolean((p.documents as Record<string, unknown> | undefined)?.photoId),
      createdAt: p.createdAt,
    })),
  });
}

/** Streams a plumber's ID photo. Only reachable by admins (see routes). */
export async function plumberPhotoId(req: Request, res: Response) {
  const p = await Plumber.findById(String(req.params.plumberId)).lean();
  const rel = (p?.documents as Record<string, string> | undefined)?.photoId;
  const full = rel ? privateFilePath(rel) : null;
  if (!full) throw notFound('No ID photo on file.');
  res.setHeader('Cache-Control', 'private, no-store');
  res.sendFile(full, (err) => {
    if (err && !res.headersSent) res.status(404).json({ success: false, message: 'No ID photo on file.' });
  });
}

/** Admin approves or rejects a plumber, and can mark his Gas Safe number as checked. */
export async function reviewPlumber(req: Request, res: Response) {
  const plumberId = String(req.params.plumberId);
  const approve = req.body?.approve === true;
  const reason = String(req.body?.reason ?? '').slice(0, 300);
  const set: Record<string, unknown> = {
    verification: approve ? 'approved' : 'rejected',
    rejectionReason: approve ? null : reason,
    reviewedAt: new Date(),
  };
  if (typeof req.body?.gasSafeVerified === 'boolean') set.gasSafeVerified = req.body.gasSafeVerified;

  const r = await Plumber.updateOne({ _id: plumberId }, { $set: set });
  if (r.matchedCount === 0) throw notFound('No such plumber.');

  await notifyUser(
    'plumber',
    plumberId,
    approve
      ? { title: "You're approved", body: 'Your ID has been checked. Jobs near you will now show on your Home tab.' }
      : { title: 'We could not approve your account yet', body: reason || 'Open the app to see what we need from you.' },
    { type: 'account' }
  );
  res.json({ success: true });
}

export async function activeJobs(_req: Request, res: Response) {
  const jobs = await Job.find({ status: { $in: ['open', 'hiredPending', 'hired'] } })
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  res.json({ success: true, data: jobs.map(customerJobDto) });
}

export async function disputedReviews(_req: Request, res: Response) {
  const list = await Review.find({ status: 'disputed' }).sort({ createdAt: 1 }).limit(100).lean();
  res.json({ success: true, data: list.map(reviewDto) });
}

/** Removes a disputed review, or reinstates it. Removing rolls the score back. */
export async function resolveDispute(req: Request, res: Response) {
  const remove = req.body?.remove === true;
  const review = await Review.findOneAndUpdate(
    { _id: String(req.params.reviewId), status: 'disputed' },
    remove ? { $set: { status: 'removed' } } : { $set: { status: 'live', disputeReason: null } }
  ).lean();
  if (!review) {
    const exists = await Review.exists({ _id: String(req.params.reviewId) });
    throw exists ? conflict('That review is not under dispute.') : notFound('That review no longer exists.');
  }

  if (remove) {
    await Plumber.updateOne({ _id: review.plumberId }, [
      {
        $set: {
          reviewCount: { $max: [0, { $subtract: [{ $ifNull: ['$reviewCount', 1] }, 1] }] },
          ratingTotal: { $max: [0, { $subtract: [{ $ifNull: ['$ratingTotal', 0] }, review.overall ?? 0] }] },
        },
      },
      {
        // Back to null, never a default score, once the last review is gone.
        $set: {
          rating: {
            $cond: [{ $eq: ['$reviewCount', 0] }, null, { $round: [{ $divide: ['$ratingTotal', '$reviewCount'] }, 1] }],
          },
        },
      },
    ], { updatePipeline: true });
  }
  res.json({ success: true });
}

const TZ = 'Europe/London';
const DAY_MS = 24 * 60 * 60 * 1000;
const CHART_DAYS = 14;

/** `{ a: 2, b: 5 }` from `[{ _id: 'a', n: 2 }, ...]`, with every key in `keys` present. */
function tally<K extends string>(rows: { _id: string | null; n: number }[], keys: readonly K[]): Record<K, number> {
  const out = Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
  for (const r of rows) if (r._id && r._id in out) out[r._id as K] = r.n;
  return out;
}

/** London calendar date, YYYY-MM-DD. */
function londonDay(d: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Dashboard numbers, counted live. Days are London calendar days. */
export async function metrics(_req: Request, res: Response) {
  const now = new Date();
  const today = londonDay(now);
  // A little over 14 days back; the day buckets below trim it to exactly 14.
  const chartFrom = new Date(now.getTime() - (CHART_DAYS + 1) * DAY_MS);
  const monthAgo = new Date(now.getTime() - 30 * DAY_MS);

  const [byDay, byStatus, byVerification, bySubscription, topCategories, customers, emergencyOpen, openDisputes, month] =
    await Promise.all([
      Job.aggregate<{ _id: string; n: number }>([
        { $match: { createdAt: { $gte: chartFrom } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, n: { $sum: 1 } } },
      ]),
      Job.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
      Plumber.aggregate<{ _id: string; n: number }>([{ $group: { _id: '$verification', n: { $sum: 1 } } }]),
      Plumber.aggregate<{ _id: string; n: number }>([
        { $match: { verification: 'approved' } },
        { $group: { _id: '$subscription', n: { $sum: 1 } } },
      ]),
      Job.aggregate<{ _id: string; n: number }>([
        { $match: { createdAt: { $gte: monthAgo } } },
        { $group: { _id: '$categoryName', n: { $sum: 1 } } },
        { $sort: { n: -1, _id: 1 } },
        { $limit: 5 },
      ]),
      User.countDocuments({ accountType: 'customer' }),
      Job.countDocuments({ isEmergency: true, status: 'open' }),
      Review.countDocuments({ status: 'disputed' }),
      Job.aggregate<{ total: number; hired: number }>([
        { $match: { createdAt: { $gte: monthAgo } } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            hired: { $sum: { $cond: [{ $ne: [{ $ifNull: ['$hiredPlumberId', null] }, null] }, 1, 0] } },
          },
        },
      ]),
    ]);

  const counts = new Map(byDay.map((r) => [r._id, r.n]));
  const jobsByDay = Array.from({ length: CHART_DAYS }, (_, i) => {
    const date = londonDay(new Date(now.getTime() - (CHART_DAYS - 1 - i) * DAY_MS));
    return { date, count: counts.get(date) ?? 0 };
  });

  const subs = tally(bySubscription, ['trialing', 'active', 'pastDue', 'cancelled'] as const);
  const paidOrTrial = subs.active + subs.trialing;
  const m = month[0] ?? { total: 0, hired: 0 };

  res.json({
    success: true,
    data: {
      jobsToday: counts.get(today) ?? 0,
      jobsByDay,
      jobStatus: tally(byStatus, ['open', 'hiredPending', 'hired', 'closed', 'expired'] as const),
      plumbers: tally(byVerification, ['pending', 'approved', 'rejected'] as const),
      subscriptions: subs,
      topCategories: topCategories.map((c) => ({ name: c._id || 'Other', count: c.n })),
      customers,
      emergencyOpen,
      openDisputes,
      jobs30d: m.total,
      hireRatePct: m.total === 0 ? 0 : Math.round((m.hired / m.total) * 100),
      activePlumbers: subs.active,
      trialingPlumbers: subs.trialing,
      trialConversionPct: paidOrTrial === 0 ? 0 : Math.round((subs.active / paidOrTrial) * 100),
      updatedAt: now.toISOString(),
    },
  });
}

/**
 * Onboards a plumber on his behalf: creates the account and an approved
 * profile. He signs in with his own mobile number and lands in the plumber app.
 */
export async function createPlumber(req: Request, res: Response) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const displayName = String(body.displayName ?? '').trim().slice(0, 80);
  if (displayName.length < 2) throw badRequest('Enter the plumber\'s name.');

  const phone = toE164(String(body.phone ?? ''));
  if (!/^\+447\d{9}$/.test(phone)) throw badRequest('Enter a valid UK mobile number.');

  const email = String(body.email ?? '').trim().toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('That email address does not look right.');

  const place = await lookupPostcode(String(body.postcode ?? ''));
  const radiusMiles = Math.min(50, Math.max(5, Number(body.radiusMiles) || 15));
  const gasSafeNumber = String(body.gasSafeNumber ?? '').replace(/\D/g, '').slice(0, 7) || null;

  const existing = await User.findOne({ phone });
  if (existing?.accountType === 'admin' || existing?.accountType === 'customer') {
    throw conflict(`This number is already registered as a ${existing.accountType}.`);
  }
  if (existing && (await Plumber.exists({ _id: existing._id }))) throw conflict('A plumber with this number already exists.');

  const user = existing ?? new User({ phone });
  user.accountType = 'plumber';
  await user.save();

  await Plumber.create({
    _id: user._id,
    displayName,
    businessName: String(body.businessName ?? '').trim().slice(0, 80) || null,
    phone,
    email,
    emailVerified: false,
    documents: { addedByAdmin: true },
    gasSafeNumber,
    gasSafeVerified: gasSafeNumber != null && body.gasSafeVerified === true,
    verification: 'approved',
    reviewedAt: new Date(),
    baseTown: place.town,
    basePostcode: place.postcode,
    baseAddress: place.address,
    baseLocation: toPoint(place.lat, place.lng),
    serviceRadiusKm: Math.round(radiusMiles / 0.621371),
    subscription: 'trialing',
    trialEndsAt: new Date(Date.now() + SUBSCRIPTION_RULES.freeTrialDays * 24 * 60 * 60 * 1000),
    services: ['General plumbing'],
  });

  res.status(201).json({ success: true, data: { id: String(user._id), phone } });
}
