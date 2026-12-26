import { Router } from 'express';

import { protect } from '../../middleware/auth';
import { asyncHandler } from '../../middleware/errorHandler';
import * as c from './notifications.controller';

const router = Router();
router.use(protect);

router.get('/', asyncHandler(c.list));
router.post('/read-all', asyncHandler(c.markAllRead));
router.post('/:id/read', asyncHandler(c.markRead));
router.delete('/:id', asyncHandler(c.remove));

export default router;
