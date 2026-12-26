import { Schema, model, type InferSchemaType } from 'mongoose';

/**
 * A job that reached a plumber's Home feed. Only the link and his distance are
 * stored; the job itself is joined in when the feed is read, so a filled,
 * closed or edited job is always shown as it is now.
 */
const feedEntrySchema = new Schema(
  {
    plumberId: { type: String, required: true },
    jobId: { type: String, required: true },
    distanceKm: { type: Number, required: true },
    invited: { type: Boolean, default: false },
  },
  { timestamps: true }
);

feedEntrySchema.index({ plumberId: 1, jobId: 1 }, { unique: true });
feedEntrySchema.index({ plumberId: 1, createdAt: -1 });

export type FeedEntryFields = InferSchemaType<typeof feedEntrySchema>;
export const FeedEntry = model('FeedEntry', feedEntrySchema);
