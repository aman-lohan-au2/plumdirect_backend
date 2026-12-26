import { Schema, model, type InferSchemaType } from 'mongoose';

export const pointSchema = new Schema(
  {
    type: { type: String, enum: ['Point'], default: 'Point' },
    /** GeoJSON order: [longitude, latitude]. */
    coordinates: { type: [Number], required: true },
  },
  { _id: false }
);

/**
 * A plumber's full record. It holds his phone, email, ID document and exact
 * base, so it is private: customers only ever see [publicProfileOf].
 * `_id` is the same as the User's.
 */
const plumberSchema = new Schema(
  {
    _id: { type: Schema.Types.ObjectId, required: true },
    displayName: { type: String, default: '' },
    businessName: { type: String, default: null },
    phone: { type: String, default: '' },
    email: { type: String, default: '' },
    emailVerified: { type: Boolean, default: false },
    documents: { type: Schema.Types.Mixed, default: {} },
    gasSafeNumber: { type: String, default: null },
    gasSafeVerified: { type: Boolean, default: false },
    verification: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    rejectionReason: { type: String, default: null },
    reviewedAt: { type: Date, default: null },

    baseTown: { type: String, default: '' },
    basePostcode: { type: String, default: '' },
    /** Place the postcode resolves to, e.g. "Abbey, Reading, South East, England". */
    baseAddress: { type: String, default: '' },
    baseLocation: { type: pointSchema, required: true },
    serviceRadiusKm: { type: Number, default: 24 },

    subscription: { type: String, enum: ['trialing', 'active', 'pastDue', 'cancelled'], default: 'trialing' },
    trialEndsAt: { type: Date, default: null },

    completedJobs: { type: Number, default: 0 },
    /** Never defaulted to a perfect score: null until the first review. */
    rating: { type: Number, default: null },
    reviewCount: { type: Number, default: 0 },
    ratingTotal: { type: Number, default: 0 },

    services: { type: [String], default: ['General plumbing'] },
    bio: { type: String, default: '' },
    photoUrl: { type: String, default: '' },
    gallery: { type: [String], default: [] },
    offersGuarantee: { type: Boolean, default: null },
    /** ISO weekday "1".."7" → {start, end} in minutes since midnight, UK time; null for a day off. */
    workingHours: { type: Schema.Types.Mixed, default: null },
    alerts: { type: Schema.Types.Mixed, default: {} },
    savedJobIds: { type: [String], default: [] },
  },
  { timestamps: true, minimize: false }
);

plumberSchema.index({ baseLocation: '2dsphere' });
plumberSchema.index({ verification: 1, createdAt: 1 });

export type PlumberFields = InferSchemaType<typeof plumberSchema>;
export const Plumber = model('Plumber', plumberSchema);

/** Fields of a plumber that anyone signed in may see. */
export function publicProfileOf(p: PlumberFields & { _id: unknown }) {
  return {
    id: String(p._id),
    displayName: p.displayName ?? '',
    businessName: p.businessName ?? null,
    photoUrl: p.photoUrl ?? '',
    bio: p.bio ?? '',
    gallery: p.gallery ?? [],
    rating: p.rating ?? null,
    reviewCount: p.reviewCount ?? 0,
    completedJobs: p.completedJobs ?? 0,
    gasSafeVerified: p.gasSafeVerified ?? false,
    baseTown: p.baseTown ?? '',
    services: p.services ?? [],
    offersGuarantee: p.offersGuarantee ?? null,
    createdAt: p.createdAt ?? null,
    verified: p.verification === 'approved',
  };
}
