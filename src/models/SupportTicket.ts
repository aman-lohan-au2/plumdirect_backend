import { Schema, model } from 'mongoose';

const supportTicketSchema = new Schema(
  {
    userId: { type: String, required: true },
    role: { type: String, default: '' },
    /** contact or feedback. */
    kind: { type: String, default: 'contact' },
    topic: { type: String, default: '' },
    message: { type: String, default: '', maxlength: 5000 },
    /** Feedback only: how likely to recommend, 1 to 10. */
    rating: { type: Number, default: null },
    status: { type: String, default: 'new' },
    email: { type: String, default: '' },
  },
  { timestamps: true }
);

export const SupportTicket = model('SupportTicket', supportTicketSchema);
