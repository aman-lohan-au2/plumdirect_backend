import { Schema, model, type InferSchemaType } from 'mongoose';

/**
 * Sign-in attempt counts kept in the database, keyed by phone number.
 * The window survives a server restart and is shared by every server.
 */
const authAttemptSchema = new Schema({
  key: { type: String, required: true, unique: true },
  count: { type: Number, required: true },
  windowStartedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
});

authAttemptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type AuthAttemptFields = InferSchemaType<typeof authAttemptSchema>;
export const AuthAttempt = model('AuthAttempt', authAttemptSchema);
