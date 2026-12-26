import type { Request, Response } from 'express';

import { uidOf } from '../../middleware/auth';
import { badRequest, forbidden, notFound } from '../../middleware/errorHandler';
import { Plumber, publicProfileOf } from '../../models/Plumber';
import { Review } from '../../models/Review';
import { notifyAdmins } from '../../services/notify.service';
import { reviewDto } from '../../utils/dto';

/** A plumber's public profile: what customers see when comparing plumbers. */
export async function publicProfile(req: Request, res: Response) {
  const p = await Plumber.findById(String(req.params.plumberId)).lean();
  if (!p) throw notFound('That plumber is no longer on Plumb Direct.');
  res.json({ success: true, data: publicProfileOf(p) });
}

/**
 * A plumber's reviews, newest first. Removed reviews are hidden unless the
 * plumber himself asks for them (he sees why one was taken down).
 */
export async function listForPlumber(req: Request, res: Response) {
  const plumberId = String(req.params.plumberId);
  const includeHidden = req.query.includeHidden === 'true' && uidOf(req) === plumberId;
  const list = await Review.find({ plumberId, ...(includeHidden ? {} : { status: { $ne: 'removed' } }) })
    .sort({ createdAt: -1 })
    .limit(30)
    .lean();
  res.json({ success: true, data: list.map(reviewDto) });
}

/** The plumber's public reply to a review. */
export async function respond(req: Request, res: Response) {
  const response = String(req.body?.response ?? '').trim().slice(0, 1000);
  if (!response) throw badRequest('A response is required.');
  const review = await Review.findById(String(req.params.reviewId));
  if (!review) throw notFound('That review no longer exists.');
  if (review.plumberId !== uidOf(req)) throw forbidden('This review is not about you.');
  review.plumberResponse = response;
  review.respondedAt = new Date();
  await review.save();
  res.json({ success: true });
}

/** A plumber disputes a review. It stays visible until an admin decides. */
export async function dispute(req: Request, res: Response) {
  const reason = String(req.body?.reason ?? '').trim().slice(0, 1000);
  if (!reason) throw badRequest('Tell us why you are disputing it.');
  const review = await Review.findById(String(req.params.reviewId));
  if (!review) throw notFound('That review no longer exists.');
  if (review.plumberId !== uidOf(req)) throw forbidden('This review is not about you.');
  review.status = 'disputed';
  review.disputeReason = reason;
  review.disputedAt = new Date();
  await review.save();
  await notifyAdmins(
    { title: 'A review was disputed', body: `A plumber disputed a ${review.overall ?? '-'}/10 review. Keep it or remove it.` },
    { type: 'admin_dispute', plumberId: review.plumberId }
  );
  res.json({ success: true });
}
