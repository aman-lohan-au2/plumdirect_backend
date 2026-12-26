import { Router } from 'express';

import { authorize, protect } from '../../middleware/auth';
import { asyncHandler } from '../../middleware/errorHandler';
import * as c from './admin.controller';

const router = Router();
router.use(protect, authorize('admin'));

router.post('/plumbers', asyncHandler(c.createPlumber));
router.get('/plumbers/pending', asyncHandler(c.pendingPlumbers));
router.get('/plumbers/:plumberId/photo-id', asyncHandler(c.plumberPhotoId));
router.post('/plumbers/:plumberId/review', asyncHandler(c.reviewPlumber));
router.get('/jobs/active', asyncHandler(c.activeJobs));
router.get('/reviews/disputed', asyncHandler(c.disputedReviews));
router.post('/reviews/:reviewId/resolve', asyncHandler(c.resolveDispute));
router.get('/metrics', asyncHandler(c.metrics));

export default router;
