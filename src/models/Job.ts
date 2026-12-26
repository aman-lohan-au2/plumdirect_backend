import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

import { pointSchema } from './Plumber';

export type ResponderStatus = 'interested' | 'shortlisted' | 'declined' | 'withdrawn';

/** One plumber's card on a job, as the customer sees it. */
const responderSchema = new Schema(
  {
    plumberId: { type: String, required: true },
    name: { type: String, default: '' },
    businessName: { type: String, default: '' },
    photoUrl: { type: String, default: '' },
    rating: { type: Number, default: null },
    reviewCount: { type: Number, default: 0 },
    completedJobs: { type: Number, default: 0 },
    gasSafeVerified: { type: Boolean, default: false },
    status: { type: String, enum: ['interested', 'shortlisted', 'declined', 'withdrawn'], required: true },
    respondedAt: { type: Date, required: true },
    /** A short note from the plumber with his interest, shown to the customer. */
    comment: { type: String, default: '' },
    /** Why the customer said Not interested, if they told us. */
    declineReason: { type: String, default: null },
  },
  { _id: false }
);

/**
 * The customer's private details. Only the customer and plumbers they tapped
 * Interested on may see these; every DTO strips them out (see jobDto.ts).
 */
const contactSchema = new Schema(
  {
    customerName: { type: String, default: '' },
    customerPhone: { type: String, default: '' },
    postcode: { type: String, default: '' },
    town: { type: String, default: '' },
    address: { type: String, default: '' },
    exactLocation: { type: pointSchema, required: true },
  },
  { _id: false }
);

const jobSchema = new Schema(
  {
    customerId: { type: String, required: true, index: true },
    customerFirstName: { type: String, default: '' },
    category: { type: String, required: true },
    categoryName: { type: String, required: true },
    gasSafeOnly: { type: Boolean, default: false },
    title: { type: String, required: true },
    description: { type: String, required: true },
    answers: { type: Schema.Types.Mixed, default: {} },
    urgency: { type: String, enum: ['emergency', 'twoDays', 'twoWeeks', 'flexible'], required: true },
    isEmergency: { type: Boolean, default: false },
    property: { type: String, default: '' },
    photoUrls: { type: [String], default: [] },
    areaLabel: { type: String, default: '' },
    outcode: { type: String, default: '' },
    /** Rounded to about 500 m, so it shows the area, not the house. */
    approxLocation: { lat: Number, lng: Number },

    status: { type: String, enum: ['open', 'hiredPending', 'hired', 'closed', 'expired'], default: 'open' },
    responders: { type: [responderSchema], default: [] },
    interestedIds: { type: [String], default: [] },
    shortlistedIds: { type: [String], default: [] },
    invitedIds: { type: [String], default: [] },
    notifiedIds: { type: [String], default: [] },
    hiredPendingPlumberId: { type: String, default: null },
    hiredPendingSince: { type: Date, default: null },
    hiredPlumberId: { type: String, default: null },
    hiredAt: { type: Date, default: null },
    reviewPromptSent: { type: Boolean, default: false },

    currentRadiusKm: { type: Number, default: null },
    lastBroadcastAt: { type: Date, default: null },
    broadcastStopped: { type: Boolean, default: false },
    /** Emergencies stop broadcasting after 3 hours; other jobs never expire. */
    expiresAt: { type: Date, default: null },
    expiredAt: { type: Date, default: null },

    progress: { type: String, enum: ['enRoute', 'arrived', null], default: null },
    progressAt: { type: Date, default: null },
    etaMinutes: { type: Number, default: null },

    closedAt: { type: Date, default: null },
    closeReason: { type: String, default: null },
    reviewed: { type: Boolean, default: false },
    /** Set on close. A TTL index deletes the job (and its contact details) after this. */
    deleteAt: { type: Date, default: null },

    contact: { type: contactSchema, required: true },
    /** plumberId → mobile, filled when the customer taps Interested. Customer only. */
    plumberPhones: { type: Map, of: String, default: {} },

    /** Bumped on every state change, for optimistic concurrency (see withJob). */
    rev: { type: Number, default: 0 },
  },
  { timestamps: true, minimize: false }
);

jobSchema.index({ customerId: 1, createdAt: -1 });
jobSchema.index({ status: 1, lastBroadcastAt: 1 });
jobSchema.index({ status: 1, expiresAt: 1 });
jobSchema.index({ deleteAt: 1 }, { expireAfterSeconds: 0 });

export type JobFields = InferSchemaType<typeof jobSchema>;
export type JobDoc = HydratedDocument<JobFields>;
export type Responder = InferSchemaType<typeof responderSchema>;
export const Job = model('Job', jobSchema);
