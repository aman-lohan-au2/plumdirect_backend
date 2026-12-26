import { Router } from 'express';

import { authorize, protect } from '../../middleware/auth';
import { asyncHandler } from '../../middleware/errorHandler';
import * as c from './plumber.controller';

const router = Router();
router.use(protect, authorize('plumber'));

router.get('/me', asyncHandler(c.getMe));
router.patch('/me', asyncHandler(c.updateMe));
router.put('/me/coverage', asyncHandler(c.updateCoverage));
router.post('/me/saved-jobs/:jobId/toggle', asyncHandler(c.toggleSaved));

router.get('/feed', asyncHandler(c.feed));
router.get('/my-jobs', asyncHandler(c.myJobs));
router.get('/jobs/:jobId', asyncHandler(c.getJob));
router.get('/jobs/:jobId/contact', asyncHandler(c.getContact));

export default router;
