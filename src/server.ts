import { createApp } from './app';
import { connectDb } from './config/db';
import { env } from './config/env';
import { startJobs } from './jobs';
import { logger } from './utils/logger';

async function main() {
  await connectDb();
  const app = createApp();

  // 0.0.0.0 so a phone on the same Wi-Fi can reach a development server.
  app.listen(env.port, '0.0.0.0', () => {
    logger.info(`Plumb Direct API on http://localhost:${env.port}/api/v1 (${env.isProduction ? 'production' : 'development'})`);
  });

  if (env.runJobsInProcess) startJobs();
}

main().catch((e) => {
  logger.error('Server failed to start', { error: e instanceof Error ? e.stack : String(e) });
  process.exit(1);
});
