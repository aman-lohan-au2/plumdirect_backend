import fs from 'node:fs/promises';
import path from 'node:path';

import { env } from '../config/env';

/**
 * Files on the server's disk.
 *
 *  - `public/jobs/{jobId}/…` and `public/profiles/{uid}/…` are served at
 *    `/files/…`. The API returns these as relative paths ("/files/jobs/…");
 *    the app adds its own host, so the same data works from an emulator,
 *    a phone on Wi-Fi or production.
 *  - `private/verification/{uid}/…` (ID documents) is never served
 *    statically. Only an admin can stream it.
 *
 * To move to S3 later, replace these functions; callers only see paths.
 */

export const publicDir = () => path.join(env.uploadDir, 'public');
const privateDir = () => path.join(env.uploadDir, 'private');

const extFor = (mime: string) => (mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg');

async function write(fullPath: string, bytes: Buffer): Promise<void> {
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, bytes);
}

/** Saves a job's photos and returns their public paths, in order. */
export async function saveJobPhotos(jobId: string, files: { buffer: Buffer; mimetype: string }[]): Promise<string[]> {
  const urls: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const name = `photo_${i}.${extFor(files[i].mimetype)}`;
    await write(path.join(publicDir(), 'jobs', jobId, name), files[i].buffer);
    urls.push(`/files/jobs/${jobId}/${name}`);
  }
  return urls;
}

export async function deleteJobPhotos(jobId: string): Promise<void> {
  await fs.rm(path.join(publicDir(), 'jobs', jobId), { recursive: true, force: true });
}

/** Profile photo and work gallery images are public: they appear on the plumber's profile. */
export async function saveProfileImage(uid: string, file: { buffer: Buffer; mimetype: string }, avatar: boolean) {
  const name = `${avatar ? 'avatar' : 'gallery'}_${Date.now()}.${extFor(file.mimetype)}`;
  await write(path.join(publicDir(), 'profiles', uid, name), file.buffer);
  return `/files/profiles/${uid}/${name}`;
}

/** ID documents. Returns a storage path (not a URL); only admins can read it back. */
export async function saveVerificationDocument(uid: string, kind: string, file: { buffer: Buffer; mimetype: string }) {
  const safeKind = kind.replace(/[^a-zA-Z]/g, '') || 'document';
  const rel = `verification/${uid}/${safeKind}_${Date.now()}.${extFor(file.mimetype)}`;
  await write(path.join(privateDir(), rel), file.buffer);
  return rel;
}

/** Absolute path of a private document, refusing anything outside the private folder. */
export function privateFilePath(rel: string): string | null {
  const full = path.resolve(privateDir(), rel);
  return full.startsWith(path.resolve(privateDir()) + path.sep) ? full : null;
}
