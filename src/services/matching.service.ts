import { MILES_PER_KM, type CategorySpec } from '../constants/rules';
import { FeedEntry } from '../models/FeedEntry';
import { Plumber, type PlumberFields } from '../models/Plumber';
import { logger } from '../utils/logger';
import { distanceKm, fromPoint } from './geo.service';
import { notifyUser } from './notify.service';

/**
 * Server-side job matching.
 *
 * Plumbers never query the jobs collection. A job reaches a plumber when this
 * file finds him eligible, adds it to his feed and sends a push.
 */

export interface JobBroadcast {
  category: CategorySpec;
  isEmergency: boolean;
  lat: number;
  lng: number;
  radiusKm: number;
}

export interface EligiblePlumber {
  id: string;
  distanceKm: number;
  data: PlumberFields & { _id: unknown };
}

const EARTH_RADIUS_KM = 6378.1;

/** True while a plumber may receive jobs: approved, and paid or in trial. */
export function canReceiveJobs(
  p: Pick<PlumberFields, 'verification' | 'subscription' | 'trialEndsAt'>,
  now = Date.now()
): boolean {
  if (p.verification !== 'approved') return false;
  if (p.subscription === 'active') return true;
  if (p.subscription === 'trialing') {
    const ends = p.trialEndsAt ? new Date(p.trialEndsAt).getTime() : undefined;
    return ends === undefined || ends > now;
  }
  return false;
}

/**
 * Working hours are stored in UK local time, keyed by ISO weekday (1 = Monday)
 * with minutes since midnight. The server may run in any time zone, so the
 * current time is converted to Europe/London first.
 */
export function isWithinWorkingHours(hours: Record<string, unknown> | null | undefined, at: Date): boolean {
  if (!hours) return true; // no hours set means any time

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const isoWeekday = weekdays.indexOf(get('weekday')) + 1;

  const day = hours[String(isoWeekday)] as { start: number; end: number } | null | undefined;
  if (!day) return false;

  const minutes = Number(get('hour')) * 60 + Number(get('minute'));
  return minutes >= day.start && minutes < day.end;
}

/**
 * Finds plumbers who should hear about a job right now. A plumber qualifies
 * only if he is approved and subscribed, Gas Safe verified for gas work,
 * within both the job's radius and his own, and inside his working hours
 * (or the job is an emergency and he takes emergency call-outs).
 */
export async function findEligiblePlumbers(
  job: JobBroadcast,
  options: { ignoreHours?: boolean } = {}
): Promise<EligiblePlumber[]> {
  const center = { lat: job.lat, lng: job.lng };
  const filter: Record<string, unknown> = {
    verification: 'approved',
    subscription: { $in: ['trialing', 'active'] },
    baseLocation: {
      $geoWithin: { $centerSphere: [[job.lng, job.lat], job.radiusKm / EARTH_RADIUS_KM] },
    },
  };
  if (job.category.gasSafeOnly) filter.gasSafeVerified = true;

  const now = new Date();
  const docs = await Plumber.find(filter).lean();
  const eligible: EligiblePlumber[] = [];

  for (const p of docs) {
    if (!canReceiveJobs(p)) continue;
    const base = fromPoint(p.baseLocation);
    if (!base) continue;

    const km = distanceKm(base, center);
    if (km > job.radiusKm) continue;
    if (km > (p.serviceRadiusKm ?? 24)) continue;

    if (!options.ignoreHours) {
      const alerts = (p.alerts ?? {}) as Record<string, unknown>;
      const emergencyOverride = job.isEmergency && alerts.emergency !== false;
      if (!emergencyOverride && !isWithinWorkingHours(p.workingHours as Record<string, unknown> | null, now)) continue;
    }

    eligible.push({ id: String(p._id), distanceKm: km, data: p });
  }

  return eligible.sort((a, b) => a.distanceKm - b.distanceKm);
}

export const milesFromKm = (km: number) => Math.max(1, Math.round(km * MILES_PER_KM));

/**
 * Drops a job into each plumber's feed and pushes it to them. Returns the ids
 * that were notified, so the job can remember who already knows about it.
 */
export async function broadcast(
  jobId: string,
  job: { title: string; areaLabel: string; isEmergency: boolean },
  plumbers: EligiblePlumber[],
  alreadyNotified: string[] = []
): Promise<string[]> {
  const fresh = plumbers.filter((p) => !alreadyNotified.includes(p.id));
  if (fresh.length === 0) return [];

  await FeedEntry.bulkWrite(
    fresh.map((p) => ({
      updateOne: {
        filter: { plumberId: p.id, jobId },
        update: { $set: { distanceKm: p.distanceKm }, $setOnInsert: { invited: false } },
        upsert: true,
      },
    }))
  );

  const wantsPush = fresh.filter((p) => {
    const alerts = (p.data.alerts ?? {}) as Record<string, unknown>;
    return alerts.newJobs !== false || job.isEmergency;
  });
  await Promise.all(
    wantsPush.map((p) =>
      notifyUser(
        'plumber',
        p.id,
        {
          title: job.isEmergency ? 'Emergency job nearby' : 'New job near you',
          body: `${job.title} · ${job.areaLabel}, ${milesFromKm(p.distanceKm)} mi away`,
        },
        { jobId, type: 'new_job' },
        { highPriority: job.isEmergency }
      )
    )
  );

  logger.info('broadcast', { jobId, notified: fresh.length });
  return fresh.map((p) => p.id);
}
