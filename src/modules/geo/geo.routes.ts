import { Router } from 'express';

import { protect } from '../../middleware/auth';
import { asyncHandler } from '../../middleware/errorHandler';
import * as c from './geo.controller';

const router = Router();
router.use(protect);

router.get('/postcodes', asyncHandler(c.lookup));

export default router;
