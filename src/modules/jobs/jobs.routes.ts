import { Router } from 'express';

import { authorize, protect } from '../../middleware/auth';
import { asyncHandler } from '../../middleware/errorHandler';
import { jobPhotosUpload } from '../../middleware/upload';
import * as hiring from './hiring.controller';
import * as interest from './interest.controller';
import * as invite from './invite.controller';
import { postJob } from './postJob.controller';

/**
 * Every job state change. The app never edits a job directly; each action is
 * one of these routes, so the server owns the rules.
 */
const router = Router();
router.use(protect);

const customer = authorize('customer');
const plumber = authorize('plumber');

// Customer
router.post('/', customer, jobPhotosUpload, asyncHandler(postJob));
router.get('/:jobId/recommended-plumbers', customer, asyncHandler(invite.recommendPlumbers));
router.post('/:jobId/invites', customer, asyncHandler(invite.invitePlumbers));
router.post('/:jobId/responders/:plumberId/respond', customer, asyncHandler(interest.respondToInterest));
router.post('/:jobId/confirm-hired', customer, asyncHandler(hiring.confirmHired));
router.post('/:jobId/close', customer, asyncHandler(hiring.closeJob));

// Plumber
router.post('/:jobId/interest', plumber, asyncHandler(interest.expressInterest));
router.delete('/:jobId/interest', plumber, asyncHandler(interest.withdrawInterest));
router.post('/:jobId/hired', plumber, asyncHandler(hiring.markHired));
router.post('/:jobId/not-hired', plumber, asyncHandler(hiring.markNotHired));
router.post('/:jobId/progress', plumber, asyncHandler(hiring.setJobProgress));

export default router;
