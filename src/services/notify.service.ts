import { Device } from '../models/Device';
import { Notification } from '../models/Notification';
import { User } from '../models/User';
import { logger } from '../utils/logger';
import { sendPush } from './push.service';

export type Role = 'customer' | 'plumber' | 'admin';

type NotificationData = { type: string; jobId?: string; plumberId?: string };

/**
 * Notifies one person. The notification is saved in the `notifications` table
 * first (that is what the in-app Notifications list shows), then pushed to
 * every phone they are signed in on, and the outcome of the push is written
 * back to the same row.
 *
 * Never throws: a failed notification must not undo the action that caused it.
 */
export async function notifyUser(
  role: Role,
  userId: string,
  notification: { title: string; body: string },
  data: NotificationData = { type: 'info' },
  options: { highPriority?: boolean } = {}
): Promise<void> {
  if (!userId) return;
  try {
    const row = await Notification.create({
      recipientId: userId,
      recipientRole: role,
      title: notification.title,
      body: notification.body,
      type: data.type ?? 'info',
      jobId: data.jobId ?? null,
      plumberId: data.plumberId ?? null,
    });

    const devices = await Device.find({ userId }).lean();
    const tokens = devices.map((d) => d.token).filter(Boolean);
    if (tokens.length === 0) {
      await Notification.updateOne({ _id: row._id }, { $set: { 'push.status': 'no_devices' } });
      return;
    }

    const payload: Record<string, string> = { type: data.type, role };
    if (data.jobId) payload.jobId = data.jobId;
    if (data.plumberId) payload.plumberId = data.plumberId;

    try {
      const dead = await sendPush(tokens, { ...notification, data: payload, highPriority: options.highPriority });
      if (dead.length > 0) await Device.deleteMany({ token: { $in: dead } });
      await Notification.updateOne(
        { _id: row._id },
        { $set: { 'push.status': 'sent', 'push.devices': tokens.length - dead.length, 'push.sentAt': new Date() } }
      );
    } catch (e) {
      logger.error('push failed', { userId, error: String(e) });
      await Notification.updateOne({ _id: row._id }, { $set: { 'push.status': 'failed', 'push.devices': tokens.length } });
    }
  } catch (e) {
    logger.error('notifyUser failed', { userId, error: String(e) });
  }
}

/** Notifies every admin, for things waiting on them (a plumber to check, a disputed review). */
export async function notifyAdmins(
  notification: { title: string; body: string },
  data: NotificationData,
  options: { highPriority?: boolean } = {}
): Promise<void> {
  try {
    const admins = await User.find({ accountType: 'admin' }, { _id: 1 }).lean();
    await Promise.all(admins.map((a) => notifyUser('admin', String(a._id), notification, data, options)));
  } catch (e) {
    logger.error('notifyAdmins failed', { error: String(e) });
  }
}
