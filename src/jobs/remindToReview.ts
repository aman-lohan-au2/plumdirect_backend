import { JOB_RULES } from '../constants/rules';
import { Job } from '../models/Job';
import { notifyUser } from '../services/notify.service';
import { logger } from '../utils/logger';

/**
 * A day after a confirmed hire, remind the customer to close the job and leave
 * a review once the work is done.
 */
export async function remindToReview(): Promise<void> {
  const cutoff = new Date(Date.now() - JOB_RULES.reviewPromptDelayMs);
  const jobs = await Job.find({ status: 'hired', reviewPromptSent: false, hiredAt: { $lte: cutoff } }).limit(200).lean();

  for (const job of jobs) {
    const r = await Job.updateOne({ _id: job._id, reviewPromptSent: false }, { $set: { reviewPromptSent: true } });
    if (r.modifiedCount === 0) continue;
    await notifyUser(
      'customer',
      job.customerId,
      { title: 'Is the work finished?', body: `Close "${job.title}" and tell other homeowners how it went.` },
      { jobId: String(job._id), type: 'review_prompt' }
    );
  }
  logger.info('remindToReview', { sent: jobs.length });
}
