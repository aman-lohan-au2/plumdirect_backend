import cron from 'node-cron';

import { logger } from '../utils/logger';
import { cleanUpOrphanedPhotos } from './photoCleanup';
import { expireEmergencyJobs } from './expireEmergencyJobs';
import { remindToReview } from './remindToReview';
import { renotifyOpenJobs } from './renotifyOpenJobs';

function schedule(name: string, expression: string, run: () => Promise<void>) {
  let running = false;
  cron.schedule(
    expression,
    async () => {
      // Skip a tick rather than overlap a slow run.
      if (running) return;
      running = true;
      try {
        await run();
      } catch (e) {
        logger.error(`${name} failed`, { error: e instanceof Error ? e.stack : String(e) });
      } finally {
        running = false;
      }
    },
    { timezone: 'Europe/London' }
  );
}

/** Time-based work: re-notify and widen, emergency expiry, review reminders, photo cleanup. */
export function startJobs(): void {
  schedule('renotifyOpenJobs', '*/5 * * * *', renotifyOpenJobs);
  schedule('expireEmergencyJobs', '*/5 * * * *', expireEmergencyJobs);
  schedule('remindToReview', '0 * * * *', remindToReview);
  schedule('cleanUpOrphanedPhotos', '0 */6 * * *', cleanUpOrphanedPhotos);
  logger.info('Scheduled jobs started');
}
