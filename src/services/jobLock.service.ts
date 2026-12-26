import { Job, type JobFields } from '../models/Job';
import { ApiError, notFound } from '../middleware/errorHandler';

type JobLean = JobFields & { _id: unknown };

/**
 * Read-check-write on one job without a database transaction.
 *
 * [decide] gets the current job and returns the update to apply (or null for
 * "nothing to do"). The update only lands if nobody changed the job in the
 * meantime (its `rev` still matches); otherwise the job is re-read and
 * [decide] runs again. Throwing an ApiError from [decide] aborts.
 *
 * Works on a plain standalone MongoDB, which has no multi-document
 * transactions.
 */
export async function withJob<R>(
  jobId: string,
  decide: (job: JobLean) => Promise<{ update: Record<string, unknown> | null; result: R }> | { update: Record<string, unknown> | null; result: R }
): Promise<R> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const job = await Job.findById(jobId).lean<JobLean>();
    if (!job) throw notFound('That job no longer exists.');

    const { update, result } = await decide(job);
    if (!update) return result;

    const inc = (update.$inc as Record<string, number> | undefined) ?? {};
    const res = await Job.updateOne({ _id: jobId, rev: job.rev ?? 0 }, { ...update, $inc: { ...inc, rev: 1 } });
    if (res.matchedCount === 1) return result;
  }
  throw new ApiError(409, 'Someone else updated this job at the same moment. Please try again.', 'aborted');
}
