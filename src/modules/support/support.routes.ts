import { Router, type Request, type Response } from 'express';

import { protect, uidOf } from '../../middleware/auth';
import { asyncHandler, badRequest } from '../../middleware/errorHandler';
import { SupportTicket } from '../../models/SupportTicket';

const router = Router();

/** "Contact us" and feedback from either app. Read by admins. */
router.post(
  '/',
  protect,
  asyncHandler(async (req: Request, res: Response) => {
    const kind = req.body?.kind === 'feedback' ? 'feedback' : 'contact';
    const message = String(req.body?.message ?? '').trim();
    const score = Number(req.body?.rating);
    const rating = Number.isInteger(score) && score >= 1 && score <= 10 ? score : null;
    if (!message && rating === null) throw badRequest(kind === 'feedback' ? 'Add a score or a comment.' : 'Write a message first.');
    if (message.length >= 5000) throw badRequest('That message is too long.');
    await SupportTicket.create({
      userId: uidOf(req),
      role: req.user?.accountType ?? '',
      kind,
      topic: String(req.body?.topic ?? '').slice(0, 80),
      email: String(req.body?.email ?? '').slice(0, 200),
      message,
      rating,
    });
    res.status(201).json({ success: true });
  })
);

export default router;
