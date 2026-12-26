import { JOB_RULES, categoryOf, nextRadiusKm, responderCap } from '../constants/rules';
import { Job } from '../models/Job';
import { fromPoint } from '../services/geo.service';
import { broadcast, findEligiblePlumbers } from '../services/matching.service';
import { logger } from '../utils/logger';

/**
 * Every 5 minutes, send another wave for any open job that hasn't filled up,
 * widening the radius each time. Emergencies come round every 15 minutes;
 * other jobs widen once after 24 hours.
 */
export async function renotifyOpenJobs(): Promise<void> {
  const now = Date.now();
  const jobs = await Job.find({ status: 'open', broadcastStopped: { $ne: true } })
    .sort({ lastBroadcastAt: 1 })
    .limit(200)
    .lean();

  let rebroadcast = 0;
  for (const job of jobs) {
    const interval = job.isEmergency ? JOB_RULES.emergencyRenotifyIntervalMs : JOB_RULES.nonEmergencyRadiusWidenAfterMs;
    if (now - new Date(job.lastBroadcastAt ?? 0).getTime() < interval) continue;
    if ((job.interestedIds ?? []).length >= responderCap(job.isEmergency)) continue;

    const radiusKm = nextRadiusKm(job.isEmergency, job.currentRadiusKm);
    const exact = fromPoint(job.contact?.exactLocation);
    const category = categoryOf(job.category);
    if (radiusKm === null || !exact || !category) continue;

    const plumbers = await findEligiblePlumbers({ category, isEmergency: job.isEmergency, lat: exact.lat, lng: exact.lng, radiusKm });
    const notified = await broadcast(String(job._id), job, plumbers, job.notifiedIds ?? []);

    await Job.updateOne(
      { _id: job._id },
      {
        $set: { currentRadiusKm: radiusKm, lastBroadcastAt: new Date() },
        ...(notified.length > 0 ? { $addToSet: { notifiedIds: { $each: notified } } } : {}),
        $inc: { rev: 1 },
      }
    );
    rebroadcast++;
  }
  logger.info('renotifyOpenJobs', { considered: jobs.length, rebroadcast });
}
