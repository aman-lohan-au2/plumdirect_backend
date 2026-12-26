import { connectDb } from './config/db';
import { startJobs } from './jobs';
import { logger } from './utils/logger';

/**
 * Runs only the scheduled jobs, so in production they live in one process
 * however many API instances are running. Start the API with
 * RUN_JOBS_IN_PROCESS=false alongside this.
 */
connectDb()
  .then(startJobs)
  .catch((e) => {
    logger.error('Scheduler failed to start', { error: e instanceof Error ? e.stack : String(e) });
    process.exit(1);
  });
