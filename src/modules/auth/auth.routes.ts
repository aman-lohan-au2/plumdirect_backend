import { Router } from 'express';
import rateLimit from 'express-rate-limit';

import { protect } from '../../middleware/auth';
import { asyncHandler } from '../../middleware/errorHandler';
import * as c from './auth.controller';

const router = Router();

// Extra guard per internet address. Phone-number counts live in the database.
const codeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many attempts. Please wait a while and try again.', code: 'resource-exhausted' },
});

router.post('/otp/send', codeLimiter, asyncHandler(c.sendOtp));
router.post('/otp/verify', codeLimiter, asyncHandler(c.verifyOtp));
router.get('/me', protect, asyncHandler(c.me));

router.post('/email/check', asyncHandler(c.checkEmail));
router.post('/email/send-code', protect, asyncHandler(c.sendEmailCode));
router.post('/email/verify', protect, codeLimiter, asyncHandler(c.verifyEmailCode));

router.post('/signup/complete', protect, asyncHandler(c.completeSignup));
router.post('/make-admin', protect, asyncHandler(c.makeMeAdmin));

router.post('/devices', protect, asyncHandler(c.registerDevice));
router.delete('/devices/:token', protect, asyncHandler(c.unregisterDevice));

export default router;
