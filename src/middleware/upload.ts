import multer from 'multer';

import { JOB_RULES } from '../constants/rules';
import { badRequest } from './errorHandler';

const imagesOnly: multer.Options['fileFilter'] = (_req, file, cb) => {
  if (/^image\/(jpeg|jpg|png|webp|heic|heif)$/.test(file.mimetype)) cb(null, true);
  else cb(badRequest('Photos must be JPEG, PNG or WebP images.'));
};

/** Files stay in memory until the request is validated, then go to disk. */
export const jobPhotosUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: JOB_RULES.maxPhotos },
  fileFilter: imagesOnly,
}).array('photos', JOB_RULES.maxPhotos);

export const singleImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  fileFilter: imagesOnly,
}).single('file');
