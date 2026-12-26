import fs from 'node:fs/promises';
import path from 'node:path';

import { Types } from 'mongoose';

import { Job } from '../models/Job';
import { publicDir } from '../services/storage.service';
import { logger } from '../utils/logger';

/** Photos are only ever deleted once they are older than this. */
const MIN_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Deletes job photo folders that no job points at any more. Closed jobs are
 * removed by a TTL index after 90 days, but that only covers the database;
 * without this every completed job's photos would stay on disk forever.
 *
 * Deliberately cautious, because deletion is permanent: a folder younger
 * than 24 hours is never touched, and a folder is only deleted when the
 * database positively confirms the job is gone. A failed lookup skips it.
 */
export async function cleanUpOrphanedPhotos(): Promise<void> {
  const root = path.join(publicDir(), 'jobs');
  let names: string[];
  try {
    names = await fs.readdir(root);
  } catch {
    return; // nothing uploaded yet
  }

  const cutoff = Date.now() - MIN_AGE_MS;
  let deleted = 0;
  for (const jobId of names) {
    if (!Types.ObjectId.isValid(jobId)) continue;
    const dir = path.join(root, jobId);
    try {
      const stat = await fs.stat(dir);
      if (stat.mtimeMs >= cutoff) continue;
      if (await Job.exists({ _id: jobId })) continue;
      await fs.rm(dir, { recursive: true, force: true });
      deleted++;
    } catch (error) {
      logger.error('cleanUpOrphanedPhotos: skipped', { jobId, error: String(error) });
    }
  }
  logger.info('cleanUpOrphanedPhotos', { examined: names.length, deleted });
}
