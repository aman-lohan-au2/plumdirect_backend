import { Schema, Types, model, type InferSchemaType } from 'mongoose';

/** The emailed code a plumber uses to prove his address during sign-up. */
const emailCodeSchema = new Schema({
  userId: { type: Types.ObjectId, required: true, unique: true },
  email: { type: String, required: true },
  hash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  verified: { type: Boolean, default: false },
  sentAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  verifiedAt: { type: Date, default: null },
});

export type EmailCodeFields = InferSchemaType<typeof emailCodeSchema>;
export const EmailCode = model('EmailCode', emailCodeSchema);
