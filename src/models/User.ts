import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

export type AccountType = 'customer' | 'plumber' | 'admin' | null;

/**
 * A signed-in identity: one per mobile number. Which half of the app it sees
 * is [accountType], set once by sign-up and never changed from the phone.
 */
const userSchema = new Schema(
  {
    phone: { type: String, required: true, unique: true },
    accountType: { type: String, enum: ['customer', 'plumber', 'admin', null], default: null },
    lastSignInAt: { type: Date, default: null },
    /** Rotated on every sign-in; tokens carrying an older id are rejected, so only one phone stays signed in. */
    sessionId: { type: String, default: null },
  },
  { timestamps: true }
);

export type UserFields = InferSchemaType<typeof userSchema> & { accountType: AccountType };
export type UserDoc = HydratedDocument<UserFields>;
export const User = model<UserFields>('User', userSchema);
