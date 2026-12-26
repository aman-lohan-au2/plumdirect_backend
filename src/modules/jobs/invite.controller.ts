import type { Request, Response } from 'express';

import { JOB_RULES, categoryOf } from '../../constants/rules';
import { uidOf } from '../../middleware/auth';
import { badRequest, conflict, forbidden, notFound, tooMany } from '../../middleware/errorHandler';
import { FeedEntry } from '../../models/FeedEntry';
import { Job } from '../../models/Job';
import { Plumber } from '../../models/Plumber';
import { distanceKm, fromPoint } from '../../services/geo.service';
import { findEligiblePlumbers, milesFromKm } from '../../services/matching.service';
import { notifyUser } from '../../services/notify.service';
import { withJob } from '../../services/jobLock.service';

/**
 * Plumbers the customer could invite to a non-emergency job: approved,
 * subscribed and in range, best rated first. Working hours are ignored here;
 * an invite waits in the plumber's feed until he looks.
 */
export async function recommendPlumbers(req: Request, res: Response) {
  const uid = uidOf(req);
  const job = await Job.findById(String(req.params.jobId)).lean();
  if (!job) throw notFound('That job no longer exists.');
  if (job.customerId !== uid) throw forbidden('This is not your job.');

  const exact = fromPoint(job.contact?.exactLocation);
  const category = categoryOf(job.category);
  if (!exact || !category) {
    res.json({ success: true, data: { plumbers: [] } });
    return;
  }

  const found = await findEligiblePlumbers(
    { category, isEmergency: job.isEmergency, lat: exact.lat, lng: exact.lng, radiusKm: JOB_RULES.nonEmergencyRadiusStepsKm[0] },
    { ignoreHours: true }
  );

  const skip = new Set([...(job.invitedIds ?? []), ...(job.interestedIds ?? [])]);
  const plumbers = found
    .filter((p) => !skip.has(p.id))
    .map((p) => ({
      id: p.id,
      name: p.data.displayName ?? '',
      businessName: p.data.businessName ?? '',
      photoUrl: p.data.photoUrl ?? '',
      rating: p.data.rating ?? null,
      reviewCount: p.data.reviewCount ?? 0,
      completedJobs: p.data.completedJobs ?? 0,
      gasSafeVerified: p.data.gasSafeVerified ?? false,
      distanceMiles: milesFromKm(p.distanceKm),
    }))
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.distanceMiles - b.distanceMiles)
    .slice(0, 25);

  res.json({ success: true, data: { plumbers } });
}

/** Sends a direct invite: a feed entry marked "invited" and a push. */
export async function invitePlumbers(req: Request, res: Response) {
  const uid = uidOf(req);
  const jobId = String(req.params.jobId);
  const ids: string[] = Array.isArray(req.body?.plumberIds) ? [...new Set((req.body.plumberIds as unknown[]).map(String))] : [];
  if (ids.length === 0) throw badRequest('Pick at least one plumber.');

  const snaps = await Plumber.find({ _id: { $in: ids.filter((id) => /^[a-f\d]{24}$/i.test(id)) }, verification: 'approved' }).lean();

  const { job, validIds } = await withJob(jobId, (j) => {
    if (j.customerId !== uid) throw forbidden('This is not your job.');
    if (j.status !== 'open' && j.status !== 'hiredPending') throw conflict('This job is no longer open.');
    const already = j.invitedIds ?? [];
    const fresh = ids.filter((id) => !already.includes(id));
    if (already.length + fresh.length > JOB_RULES.maxInvites) {
      throw tooMany(`You can invite up to ${JOB_RULES.maxInvites} plumbers per job.`);
    }
    const valid = snaps.map((s) => String(s._id)).filter((id) => fresh.includes(id));
    return {
      update: valid.length > 0 ? { $addToSet: { invitedIds: { $each: valid }, notifiedIds: { $each: valid } } } : null,
      result: { job: j, validIds: valid },
    };
  });

  const exact = fromPoint(job.contact?.exactLocation);
  await Promise.all(
    snaps
      .filter((s) => validIds.includes(String(s._id)))
      .map((s) => {
        const base = fromPoint(s.baseLocation);
        const km = base && exact ? distanceKm(base, exact) : 5;
        return FeedEntry.findOneAndUpdate(
          { plumberId: String(s._id), jobId },
          { $set: { distanceKm: km, invited: true } },
          { upsert: true }
        );
      })
  );

  await Promise.all(
    validIds.map((id) =>
      notifyUser(
        'plumber',
        id,
        { title: "You've been invited to a job", body: `${job.customerFirstName} in ${job.areaLabel} would like you to look at: ${job.title}` },
        { jobId, type: 'invited' }
      )
    )
  );

  res.json({ success: true, data: { invited: validIds.length } });
}
