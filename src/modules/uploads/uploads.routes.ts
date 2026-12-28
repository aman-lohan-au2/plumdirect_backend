import { Router, type Request, type Response } from 'express';

import { protect, uidOf } from '../../middleware/auth';
import { asyncHandler, badRequest } from '../../middleware/errorHandler';
import { singleImageUpload } from '../../middleware/upload';
import { saveProfileImage, saveVerificationDocument } from '../../services/storage.service';

const router = Router();

/** ID and verification documents. Saved privately; only admins can read them back. */
router.post(
  '/verification',
  protect,
  singleImageUpload,
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.file) throw badRequest('Choose an image to upload.');
    const kind = String(req.body?.kind ?? 'document');
    const path = await saveVerificationDocument(uidOf(req), kind, req.file);
    res.status(201).json({ success: true, data: { path } });
  })
);

/** Profile photo and work gallery images. Saved publicly and served under /files. */
router.post(
  '/profile-image',
  protect,
  singleImageUpload,
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.file) throw badRequest('Choose an image to upload.');
    const avatar = String(req.body?.avatar) === 'true';
    const url = await saveProfileImage(uidOf(req), req.file, avatar);
    res.status(201).json({ success: true, data: { url } });
  })
);

export default router;

