import type { Request, Response } from 'express';

import { uidOf } from '../../middleware/auth';
import { notFound } from '../../middleware/errorHandler';
import { Notification } from '../../models/Notification';
import { notificationDto } from '../../utils/dto';

/** The signed-in person's notifications, newest first. */
export async function list(req: Request, res: Response) {
  const items = await Notification.find({ recipientId: uidOf(req) }).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ success: true, data: items.map(notificationDto) });
}

export async function markRead(req: Request, res: Response) {
  const r = await Notification.updateOne(
    { _id: String(req.params.id), recipientId: uidOf(req) },
    { $set: { read: true, readAt: new Date() } }
  );
  if (r.matchedCount === 0) throw notFound('That notification no longer exists.');
  res.json({ success: true });
}

export async function markAllRead(req: Request, res: Response) {
  await Notification.updateMany({ recipientId: uidOf(req), read: false }, { $set: { read: true, readAt: new Date() } });
  res.json({ success: true });
}

export async function remove(req: Request, res: Response) {
  await Notification.deleteOne({ _id: String(req.params.id), recipientId: uidOf(req) });
  res.json({ success: true });
}
