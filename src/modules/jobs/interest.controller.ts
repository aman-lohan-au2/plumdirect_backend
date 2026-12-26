import type { Request, Response } from 'express';

import { responderCap } from '../../constants/rules';
import { uidOf } from '../../middleware/auth';
import { badRequest, conflict, forbidden, notFound, tooMany } from '../../middleware/errorHandler';
import type { Responder } from '../../models/Job';
import { Plumber } from '../../models/Plumber';
import { canReceiveJobs } from '../../services/matching.service';
import { notifyUser } from '../../services/notify.service';
import { withJob } from '../../services/jobLock.service';
import { removeMyJob, setMyJob } from './myJobs';

/**
 * A plumber taps "I'm interested".
 *
 * Nothing about the customer is revealed. His card is added to the job and the
 * customer gets a notification with the choice to share their number or
 * decline. Caps: emergencies stop at 5 responders, other jobs at 12 per day.
 */
export async function expressInterest(req: Request, res: Response) {
  const uid = uidOf(req);
  const jobId = String(req.params.jobId);
  // An optional note for the customer, e.g. "I can come tomorrow morning".
  const comment = String(req.body?.comment ?? '').trim().slice(0, 300);

  const plumber = await Plumber.findById(uid).lean();
  if (!plumber) throw notFound('Finish setting up your account first.');
  if (plumber.verification !== 'approved') throw forbidden('Your account is still being checked.');
  if (!canReceiveJobs(plumber)) throw forbidden('Your subscription is not active.');

  const result = await withJob(jobId, (job) => {
    if (job.gasSafeOnly && !plumber.gasSafeVerified) {
      throw forbidden('This job needs a verified Gas Safe registration.');
    }
    // Still taking replies while a hire waits for the customer to confirm it.
    if (job.status !== 'open' && job.status !== 'hiredPending') {
      throw conflict('This job is no longer taking responses.');
    }

    const responders = (job.responders ?? []) as Responder[];
    const existing = responders.find((r) => r.plumberId === uid);
    if (existing && existing.status !== 'withdrawn') return { update: null, result: null };

    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const counted = responders.filter((r) => {
      if (r.status === 'withdrawn') return false;
      if (job.isEmergency) return true;
      return new Date(r.respondedAt).getTime() >= startOfDay.getTime();
    }).length;
    if (counted >= responderCap(job.isEmergency)) {
      throw tooMany(job.isEmergency ? 'This job already has 5 plumbers.' : "Today's responses for this job are full.");
    }

    const card: Responder = {
      plumberId: uid,
      name: plumber.displayName ?? '',
      businessName: plumber.businessName ?? '',
      photoUrl: plumber.photoUrl ?? '',
      rating: plumber.rating ?? null,
      reviewCount: plumber.reviewCount ?? 0,
      completedJobs: plumber.completedJobs ?? 0,
      gasSafeVerified: plumber.gasSafeVerified ?? false,
      status: 'interested',
      respondedAt: new Date(),
      comment,
      declineReason: null,
    };
    return {
      update: {
        $set: { responders: [...responders.filter((r) => r.plumberId !== uid), card] },
        $addToSet: { interestedIds: uid, notifiedIds: uid },
      },
      result: { job, card },
    };
  });

  if (result) {
    await setMyJob(uid, jobId, result.job, 'interested');
    const who = result.card.businessName || result.card.name || 'A plumber';
    await notifyUser(
      'customer',
      result.job.customerId,
      {
        title: `${who} is interested in your job`,
        body: comment
          ? `"${result.job.title}". ${who} says: "${comment}"`
          : `"${result.job.title}". Share your number or decline.`,
      },
      { jobId, type: 'interest', plumberId: uid },
      { highPriority: true }
    );
  }

  res.json({ success: true });
}

/** The plumber changes his mind before the customer has answered. */
export async function withdrawInterest(req: Request, res: Response) {
  const uid = uidOf(req);
  const jobId = String(req.params.jobId);

  await withJob(jobId, (job) => {
    const responders = (job.responders ?? []) as Responder[];
    const me = responders.find((r) => r.plumberId === uid);
    if (!me || me.status !== 'interested') {
      throw conflict('You can only withdraw before the customer replies.');
    }
    return {
      update: {
        $set: { responders: responders.map((r) => (r.plumberId === uid ? { ...r, status: 'withdrawn' } : r)) },
        $pull: { interestedIds: uid },
      },
      result: null,
    };
  });
  await removeMyJob(uid, jobId);
  res.json({ success: true });
}

/**
 * The customer answers an interest: Interested (both sides get each other's
 * mobile) or Not interested, with an optional reason.
 */
export async function respondToInterest(req: Request, res: Response) {
  const uid = uidOf(req);
  const jobId = String(req.params.jobId);
  const plumberId = String(req.params.plumberId);
  const share = req.body?.share === true;
  const reason = share ? null : String(req.body?.reason ?? '').slice(0, 300) || null;
  if (!plumberId) throw badRequest('plumberId is required.');

  const plumber = await Plumber.findById(plumberId).lean();

  const job = await withJob(jobId, (j) => {
    if (j.customerId !== uid) throw forbidden('This is not your job.');
    if (j.status === 'closed' || j.status === 'expired') throw conflict('This job is closed.');

    const responders = (j.responders ?? []) as Responder[];
    const card = responders.find((r) => r.plumberId === plumberId);
    if (!card || card.status !== 'interested') throw conflict('That plumber is not waiting for an answer.');

    const set: Record<string, unknown> = {
      responders: responders.map((r) =>
        r.plumberId === plumberId
          ? { ...r, status: share ? 'shortlisted' : 'declined', ...(reason ? { declineReason: reason } : {}) }
          : r
      ),
    };
    if (share) set[`plumberPhones.${plumberId}`] = plumber?.phone ?? '';
    return {
      update: { $set: set, ...(share ? { $addToSet: { shortlistedIds: plumberId } } : {}) },
      result: j,
    };
  });

  if (share) await setMyJob(plumberId, jobId, job, 'shortlisted');
  else await setMyJob(plumberId, jobId, job, 'archived', { archivedReason: 'declined' });

  await notifyUser(
    'plumber',
    plumberId,
    share
      ? {
          title: `${job.customerFirstName} is interested too 🎉`,
          body: `${job.customerFirstName} shared their contact details. Call them about "${job.title}" in ${job.areaLabel}.`,
        }
      : {
          title: 'The customer went another way',
          body: `${job.customerFirstName} decided not to go ahead with you for "${job.title}".`,
        },
    { jobId, type: share ? 'shortlisted' : 'declined' },
    { highPriority: share }
  );

  res.json({ success: true });
}
