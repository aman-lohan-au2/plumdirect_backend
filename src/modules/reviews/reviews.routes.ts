import { Router } from 'express';

import { authorize, protect } from '../../middleware/auth';
import { asyncHandler } from '../../middleware/errorHandler';
import * as c from './reviews.controller';

/** Mounted at /plumbers (public profiles and reviews) and /reviews (replies and disputes). */
export const plumbersRouter = Router();
plumbersRouter.use(protect);
plumbersRouter.get('/:plumberId/profile', asyncHandler(c.publicProfile));
plumbersRouter.get('/:plumberId/reviews', asyncHandler(c.listForPlumber));

export const reviewsRouter = Router();
reviewsRouter.use(protect, authorize('plumber'));
reviewsRouter.post('/:reviewId/response', asyncHandler(c.respond));
reviewsRouter.post('/:reviewId/dispute', asyncHandler(c.dispute));
