import { Router } from 'express';

import { authorize, protect } from '../../middleware/auth';
import { asyncHandler } from '../../middleware/errorHandler';
import * as c from './customer.controller';

const router = Router();
router.use(protect, authorize('customer'));

router.get('/me', asyncHandler(c.getMe));
router.patch('/me', asyncHandler(c.updateMe));
router.get('/jobs', asyncHandler(c.listJobs));
router.get('/jobs/:jobId', asyncHandler(c.getJob));

export default router;
