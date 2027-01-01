import type { Request, Response } from 'express';

import { CLOSE_REASONS, JOB_RULES, REVIEW_QUESTIONS, REVIEW_RULES, type CloseReason } from '../../constants/rules';
import { uidOf } from '../../middleware/auth';
import { badRequest, conflict, forbidden, notFound } from '../../middleware/errorHandler';
import { Job, type Responder } from '../../models/Job';
import { MyJob } from '../../models/MyJob';
import { Plumber } from '../../models/Plumber';
import { Review } from '../../models/Review';
import { notifyUser } from '../../services/notify.service';
import { withJob } from '../../services/jobLock.service';
import { removeMyJob, setMyJob } from './myJobs';

/**
 * Hiring and closing.
 *
 *   open → (plumber says "I got the job") → hiredPending
 *   hiredPending → (customer confirms) → hired, job stays active
 *   hiredPending → (customer says no) → open
 *   open | hiredPending | hired → (customer closes) → closed
 *
 * Closing a job the customer hired a Plumb Direct plumber for requires a review.
 */

/** The plumber answers "Did you get hired?" with yes. */
export async function markHired(req: Request, res: Response) {
  const uid = uidOf(req);
  const jobId = String(req.params.jobId);

  const { job, name } = await withJob(jobId, (j) => {
    if (!(j.shortlistedIds ?? []).includes(uid)) {
      throw forbidden('The customer has not shared their details with you.');
    }
    if (j.status === 'hired' && j.hiredPlumberId === uid) return { update: null, result: { job: j, name: '' } };
    if (j.status !== 'open') throw conflict('This job is no longer open.');
    const card = ((j.responders ?? []) as Responder[]).find((r) => r.plumberId === uid);
    return {
      update: { $set: { status: 'hiredPending', hiredPendingPlumberId: uid, hiredPendingSince: new Date() } },
      result: { job: j, name: card?.businessName || card?.name || 'Your plumber' },
    };
  });

  if (name) {
    await setMyJob(uid, jobId, job, 'hiredPending');
    await notifyUser(
      'customer',
      job.customerId,
      { title: 'Please confirm your plumber', body: `${name} says you've hired them for "${job.title}". Is that right?` },
      { jobId, type: 'confirm_hired' },
      { highPriority: true }
    );
  }
  res.json({ success: true });
}

/** The plumber answers "Did you get hired?" with no. Only his own list changes. */
export async function markNotHired(req: Request, res: Response) {
  const uid = uidOf(req);
  const jobId = String(req.params.jobId);
  const job = await Job.findById(jobId).lean();
  if (!job) throw notFound('That job no longer exists.');
  await setMyJob(uid, jobId, job, 'archived', { archivedReason: 'notHired' });
  res.json({ success: true });
}

/** The customer confirms (or denies) that the plumber is doing the job. */
export async function confirmHired(req: Request, res: Response) {
  const uid = uidOf(req);
  const jobId = String(req.params.jobId);
  const confirmed = req.body?.confirmed === true;

  const { job, plumberId } = await withJob(jobId, (j) => {
    if (j.customerId !== uid) throw forbidden('This is not your job.');
    if (j.status !== 'hiredPending') throw conflict('There is nothing to confirm.');
    const pid = j.hiredPendingPlumberId as string;
    if (!confirmed) {
      return {
        update: { $set: { status: 'open', hiredPendingPlumberId: null, hiredPendingSince: null } },
        result: { job: j, plumberId: pid },
      };
    }
    return {
      update: {
        $set: { status: 'hired', hiredPlumberId: pid, hiredPendingPlumberId: null, hiredAt: new Date(), reviewPromptSent: false },
      },
      result: { job: j, plumberId: pid },
    };
  });

  if (confirmed) {
    await setMyJob(plumberId, jobId, job, 'won');
    await Plumber.updateOne({ _id: plumberId }, { $inc: { completedJobs: 1 } });
  } else {
    await setMyJob(plumberId, jobId, job, 'shortlisted');
  }

  await notifyUser(
    'plumber',
    plumberId,
    confirmed
      ? { title: 'Job confirmed', body: `${job.customerFirstName} confirmed you for "${job.title}".` }
      : { title: 'Not confirmed yet', body: `${job.customerFirstName} says they haven't hired anyone for "${job.title}" yet.` },
    { jobId, type: confirmed ? 'hired_confirmed' : 'hired_rejected' }
  );

  if (confirmed) {
    // The job is filled, so it leaves the other plumbers' Jobs tab (and their
    // feeds, which hide hired jobs). The customer still sees them until they
    // close the job.
    const others = ((job.responders ?? []) as Responder[]).filter(
      (r) => r.plumberId !== plumberId && (r.status === 'interested' || r.status === 'shortlisted')
    );
    await Promise.all(
      others.map(async (r) => {
        await removeMyJob(r.plumberId, jobId);
        await notifyUser(
          'plumber',
          r.plumberId,
          { title: 'Job filled', body: `${job.customerFirstName} has hired someone for "${job.title}".` },
          { jobId, type: 'job_filled' }
        );
      })
    );
  }

  res.json({ success: true, data: { confirmed } });
}

function validateReview(raw: unknown) {
  const r = (raw ?? {}) as Record<string, unknown>;
  const scoresIn = (r.scores ?? {}) as Record<string, unknown>;
  const scores: Record<string, number> = {};
  for (const q of REVIEW_QUESTIONS) {
    const v = Number(scoresIn[q]);
    if (!Number.isInteger(v) || v < REVIEW_RULES.minScore || v > REVIEW_RULES.maxScore) {
      throw badRequest('Score every question from 1 to 10.');
    }
    scores[q] = v;
  }
  const text = String(r.text ?? '').trim();
  if (text.length < REVIEW_RULES.minTextLength) {
    throw badRequest(`Write at least ${REVIEW_RULES.minTextLength} characters about the job.`);
  }
  const values = Object.values(scores);
  const overall = Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
  return { scores, overall, text: text.slice(0, 2000), recommend: r.recommend !== false };
}

/**
 * The customer closes a job. If a Plumb Direct plumber did the work, a review
 * is required: one score from 1 to 10 for each question, a written comment
 * and whether they'd recommend the plumber.
 */
export async function closeJob(req: Request, res: Response) {
  const uid = uidOf(req);
  const jobId = String(req.params.jobId);
  const reason = String(req.body?.reason ?? '') as CloseReason;
  if (!CLOSE_REASONS.includes(reason)) throw badRequest('Tell us why you are closing the job.');

  const closedAt = new Date();
  const deleteAt = new Date(Date.now() + JOB_RULES.closedJobRetentionDays * 24 * 60 * 60 * 1000);

  const outcome = await withJob(jobId, (j) => {
    if (j.customerId !== uid) throw forbidden('This is not your job.');
    if (j.status === 'closed') throw conflict('This job is already closed.');

    let hiredId: string | null = j.status === 'hired' ? (j.hiredPlumberId as string) : null;
    if (!hiredId && reason === 'hired_plumbnow') {
      hiredId = String(req.body?.plumberId ?? '');
      const candidates = [...(j.shortlistedIds ?? []), ...(j.interestedIds ?? [])];
      if (!candidates.includes(hiredId)) throw badRequest('Choose which plumber you hired.');
    }
    const review = hiredId ? validateReview(req.body?.review) : null;

    return {
      update: {
        $set: {
          status: 'closed',
          closedAt,
          closeReason: reason,
          hiredPlumberId: hiredId,
          hiredPendingPlumberId: null,
          reviewed: review !== null,
          deleteAt,
        },
      },
      result: { job: j, hiredId, review, wasHired: j.status === 'hired' },
    };
  });

  const { job, hiredId, review, wasHired } = outcome;

  if (hiredId && review) {
    await Review.findOneAndUpdate(
      { jobId },
      {
        jobId,
        plumberId: hiredId,
        customerId: uid,
        customerFirstName: job.customerFirstName ?? '',
        areaLabel: job.areaLabel ?? '',
        jobTitle: job.title ?? '',
        categoryName: job.categoryName ?? '',
        ...review,
        status: 'live',
        plumberResponse: null,
      },
      { upsert: true }
    );
    // Recompute from the stored totals with a pipeline update, so two reviews
    // landing together can't overwrite each other's count.
    await Plumber.updateOne({ _id: hiredId }, [
      {
        $set: {
          reviewCount: { $add: [{ $ifNull: ['$reviewCount', 0] }, 1] },
          ratingTotal: { $add: [{ $ifNull: ['$ratingTotal', 0] }, review.overall] },
          // A plumber marked as hired at close time (rather than through the
          // confirmation) still earns the completed job.
          completedJobs: { $add: [{ $ifNull: ['$completedJobs', 0] }, wasHired ? 0 : 1] },
        },
      },
      { $set: { rating: { $round: [{ $divide: ['$ratingTotal', '$reviewCount'] }, 1] } } },
    ], { updatePipeline: true });
  }

  // After a confirmed hire the other plumbers' entries were removed (see
  // confirmHired). Only touch the ones that still exist, so closing doesn't
  // put the job back on their lists.
  const responders = ((job.responders ?? []) as Responder[]).filter((r) => r.status !== 'withdrawn');
  const stillListed = new Set(
    (await MyJob.find({ jobId, plumberId: { $in: responders.map((r) => r.plumberId) } }).lean()).map((m) => m.plumberId)
  );
  for (const r of responders) {
    if (r.plumberId === hiredId) await setMyJob(r.plumberId, jobId, job, 'won');
    else if (!wasHired || stillListed.has(r.plumberId)) {
      await setMyJob(r.plumberId, jobId, job, 'archived', { archivedReason: 'closed' });
    }
  }

  if (hiredId && review) {
    await notifyUser(
      'plumber',
      hiredId,
      { title: 'You have a new review', body: `${job.customerFirstName} reviewed "${job.title}".` },
      { jobId, type: 'review' }
    );
  }
  res.json({ success: true });
}

/** One-tap "On my way" / "Arrived" from a plumber the customer shared their number with. */
export async function setJobProgress(req: Request, res: Response) {
  const uid = uidOf(req);
  const jobId = String(req.params.jobId);
  const state = String(req.body?.state ?? '');
  if (!['enRoute', 'arrived'].includes(state)) throw badRequest('state must be enRoute or arrived.');
  const etaMinutes = Number(req.body?.etaMinutes);

  const job = await withJob(jobId, (j) => {
    if (!(j.shortlistedIds ?? []).includes(uid)) throw forbidden('The customer has not shared their details with you.');
    return {
      update: { $set: { progress: state, progressAt: new Date(), etaMinutes: Number.isFinite(etaMinutes) ? etaMinutes : null } },
      result: j,
    };
  });

  await notifyUser(
    'customer',
    job.customerId,
    {
      title: state === 'arrived' ? 'Your plumber has arrived' : 'Your plumber is on the way',
      body: state === 'enRoute' && Number.isFinite(etaMinutes) ? `About ${etaMinutes} minutes away.` : job.title,
    },
    { jobId, type: 'progress' }
  );
  res.json({ success: true });
}
