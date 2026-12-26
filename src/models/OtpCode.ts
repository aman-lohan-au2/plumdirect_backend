import { Schema, model, type InferSchemaType } from 'mongoose';

/** A sign-in code texted to a mobile. Only the hash is kept. */
const otpCodeSchema = new Schema({
  phone: { type: String, required: true, unique: true },
  hash: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  sentAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
});

// MongoDB removes the document once the code has expired.
otpCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type OtpCodeFields = InferSchemaType<typeof otpCodeSchema>;
export const OtpCode = model('OtpCode', otpCodeSchema);
