import { Schema, model, type InferSchemaType } from 'mongoose';

/** One review per job, written only when the customer closes it. Public. */
const reviewSchema = new Schema(
  {
    jobId: { type: String, required: true, unique: true },
    plumberId: { type: String, required: true },
    customerId: { type: String, required: true },
    customerFirstName: { type: String, default: '' },
    areaLabel: { type: String, default: '' },
    jobTitle: { type: String, default: '' },
    categoryName: { type: String, default: '' },
    scores: { type: Schema.Types.Mixed, required: true },
    overall: { type: Number, required: true },
    text: { type: String, required: true },
    recommend: { type: Boolean, default: true },
    status: { type: String, enum: ['live', 'disputed', 'removed'], default: 'live' },
    plumberResponse: { type: String, default: null },
    respondedAt: { type: Date, default: null },
    disputeReason: { type: String, default: null },
    disputedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

reviewSchema.index({ plumberId: 1, createdAt: -1 });
reviewSchema.index({ status: 1, createdAt: 1 });

export type ReviewFields = InferSchemaType<typeof reviewSchema>;
export const Review = model('Review', reviewSchema);
