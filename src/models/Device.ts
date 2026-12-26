import { Schema, model, type InferSchemaType } from 'mongoose';

/** A phone's push token, registered against whoever is signed in on it. */
const deviceSchema = new Schema(
  {
    token: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    role: { type: String, enum: ['customer', 'plumber', 'admin'], required: true },
    platform: { type: String, default: '' },
  },
  { timestamps: true }
);

export type DeviceFields = InferSchemaType<typeof deviceSchema>;
export const Device = model('Device', deviceSchema);
