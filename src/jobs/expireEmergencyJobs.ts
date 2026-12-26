import { Job } from '../models/Job';
import { notifyUser } from '../services/notify.service';
import { logger } from '../utils/logger';

/**
 * Emergencies stop broadcasting after 3 hours. If the customer is already
 * talking to someone, the job stays open for them and just goes quiet;
 * otherwise it expires.
 */
export async function expireEmergencyJobs(): Promise<void> {
  const jobs = await Job.find({ status: 'open', expiresAt: { $ne: null, $lte: new Date() } }).limit(200).lean();

  let expired = 0;
  for (const job of jobs) {
    if ((job.shortlistedIds ?? []).length > 0) {
      await Job.updateOne({ _id: job._id }, { $set: { broadcastStopped: true, expiresAt: null }, $inc: { rev: 1 } });
      continue;
    }
    const r = await Job.updateOne(
      { _id: job._id, status: 'open' },
      { $set: { status: 'expired', expiredAt: new Date(), expiresAt: null }, $inc: { rev: 1 } }
    );
    if (r.modifiedCount === 0) continue;
    expired++;
    await notifyUser(
      'customer',
      job.customerId,
      { title: 'Your emergency job has expired', body: 'No plumber was chosen within 3 hours. Post it again if you still need help.' },
      { jobId: String(job._id), type: 'expired' }
    );
  }
  logger.info('expireEmergencyJobs', { considered: jobs.length, expired });
}
