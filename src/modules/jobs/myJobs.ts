import { MyJob, type MyJobStage } from '../../models/MyJob';

/**
 * The plumber's own record of a job, which drives his Jobs tab. Written only
 * by the job controllers, never by the app.
 */
export async function setMyJob(
  plumberId: string,
  jobId: string,
  job: { title: string; categoryName: string; areaLabel: string; isEmergency?: boolean | null; customerFirstName?: string | null },
  stage: MyJobStage,
  extra: { archivedReason?: string | null } = {}
): Promise<void> {
  await MyJob.findOneAndUpdate(
    { plumberId, jobId },
    {
      plumberId,
      jobId,
      title: job.title,
      categoryName: job.categoryName,
      areaLabel: job.areaLabel,
      isEmergency: job.isEmergency ?? false,
      customerFirstName: job.customerFirstName ?? '',
      stage,
      archivedReason: extra.archivedReason ?? null,
    },
    { upsert: true }
  );
}

export async function removeMyJob(plumberId: string, jobId: string): Promise<void> {
  await MyJob.deleteOne({ plumberId, jobId });
}
