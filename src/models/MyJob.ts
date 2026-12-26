import { Schema, model, type InferSchemaType } from 'mongoose';

export type MyJobStage = 'interested' | 'shortlisted' | 'hiredPending' | 'won' | 'archived';

/** The plumber's own record of a job he acted on. Drives his Jobs tab. */
const myJobSchema = new Schema(
  {
    plumberId: { type: String, required: true },
    jobId: { type: String, required: true },
    title: { type: String, default: '' },
    categoryName: { type: String, default: '' },
    areaLabel: { type: String, default: '' },
    isEmergency: { type: Boolean, default: false },
    customerFirstName: { type: String, default: '' },
    stage: { type: String, enum: ['interested', 'shortlisted', 'hiredPending', 'won', 'archived'], required: true },
    archivedReason: { type: String, default: null },
  },
  { timestamps: true }
);

myJobSchema.index({ plumberId: 1, jobId: 1 }, { unique: true });

export type MyJobFields = InferSchemaType<typeof myJobSchema>;
export const MyJob = model('MyJob', myJobSchema);
