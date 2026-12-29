import type { Request, Response } from 'express';

import { uidOf } from '../../middleware/auth';
import { badRequest } from '../../middleware/errorHandler';
import { saveProfileImage, saveVerificationDocument } from '../../services/storage.service';

/**
 * Uploads an ID or insurance document. Write-only from the app: only an admin
 * can see it. Returns a storage path, not a URL.
 */
export async function verificationDocument(req: Request, res: Response) {
  if (!req.file) throw badRequest('Choose a photo first.');
  const path = await saveVerificationDocument(uidOf(req), String(req.body?.kind ?? 'photoId'), req.file);
  res.status(201).json({ success: true, data: { path } });
}

/** Profile photo or a work gallery image. Public: they appear on the plumber's profile. */
export async function profileImage(req: Request, res: Response) {
  if (!req.file) throw badRequest('Choose a photo first.');
  const url = await saveProfileImage(uidOf(req), req.file, req.body?.avatar === 'true');
  res.status(201).json({ success: true, data: { url } });
}
