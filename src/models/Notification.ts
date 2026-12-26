import { Schema, model, type InferSchemaType } from 'mongoose';

/**
 * One notification for one person (collection `notifications`).
 *
 * This is the single table behind both the in-app Notifications list and push:
 * every notification is saved here first, then pushed to the person's phones,
 * and the result of that push is written back onto the same row. So nothing is
 * lost if push is switched off, and the admin can see what was actually sent.
 */
const notificationSchema = new Schema(
  {
    /** The customer, plumber or admin user it is for. */
    recipientId: { type: String, required: true },
    recipientRole: { type: String, enum: ['customer', 'plumber', 'admin'], required: true },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    /** What happened, e.g. new_job, interest, admin_plumber. The app uses it to pick the icon and screen. */
    type: { type: String, default: 'info' },
    jobId: { type: String, default: null },
    plumberId: { type: String, default: null },
    read: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
    push: {
      /** pending until we try; sent, no_devices (nobody to send to) or failed after that. */
      status: { type: String, enum: ['pending', 'sent', 'no_devices', 'failed'], default: 'pending' },
      devices: { type: Number, default: 0 },
      sentAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

notificationSchema.index({ recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, read: 1 });

export type NotificationFields = InferSchemaType<typeof notificationSchema>;
export const Notification = model('Notification', notificationSchema);
