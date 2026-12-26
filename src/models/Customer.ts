import { Schema, model, type InferSchemaType } from 'mongoose';

const addressSchema = new Schema(
  {
    label: { type: String, default: 'Home' },
    line: { type: String, default: '' },
    postcode: { type: String, default: '' },
    town: { type: String, default: '' },
    /** Place the postcode resolves to. The street line stays whatever the customer typed. */
    address: { type: String, default: '' },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
  },
  { _id: false }
);

/** A homeowner. `_id` is the same as the User's. */
const customerSchema = new Schema(
  {
    _id: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, default: '' },
    email: { type: String, default: '' },
    phone: { type: String, default: '' },
    marketing: { type: Boolean, default: false },
    addresses: { type: [addressSchema], default: [] },
    alerts: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true, minimize: false }
);

export type CustomerFields = InferSchemaType<typeof customerSchema>;
export const Customer = model('Customer', customerSchema);
