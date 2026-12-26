/**
 * Plumb Direct domain rules: the server-side half.
 *
 * Mirrors the category list and review questions in the app
 * (`plumbdirect_app/src/constants/categories.ts` and `reviewQuestions.ts`).
 * The app copy is what the UI renders; this copy is what actually decides
 * anything. Change one, change both.
 */

export const JOB_RULES = {
  emergencyResponderCap: 5,
  nonEmergencyDailyResponderCap: 12,

  emergencyExpiryMs: 3 * 60 * 60 * 1000,
  emergencyRenotifyIntervalMs: 15 * 60 * 1000,
  nonEmergencyRadiusWidenAfterMs: 24 * 60 * 60 * 1000,

  /** After a confirmed hire, nudge the customer to close the job and review. */
  reviewPromptDelayMs: 24 * 60 * 60 * 1000,

  minPhotos: 0,
  maxPhotos: 6,

  /** How many plumbers a customer may invite directly to one job. */
  maxInvites: 10,

  /** Stepped through on each re-notify, widening the broadcast. */
  emergencyRadiusStepsKm: [8, 16, 32, 48],
  nonEmergencyRadiusStepsKm: [32, 64],

  /** Closed jobs are deleted by a TTL index after this long. */
  closedJobRetentionDays: 90,
} as const;

export const SUBSCRIPTION_RULES = {
  monthlyPenceGbp: 8900,
  freeTrialDays: 30,
  paymentGracePeriodDays: 7,
} as const;

export type JobStatus = 'open' | 'hiredPending' | 'hired' | 'closed' | 'expired';

export interface CategorySpec {
  id: string;
  name: string;
  gasSafeOnly: boolean;
}

/** Plumbing categories. Gas work only ever reaches Gas Safe verified plumbers. */
export const CATEGORIES: Record<string, CategorySpec> = {
  leaks: { id: 'leaks', name: 'Leaks & burst pipes', gasSafeOnly: false },
  drains: { id: 'drains', name: 'Blocked drains & toilets', gasSafeOnly: false },
  boilers: { id: 'boilers', name: 'Boilers & heating', gasSafeOnly: true },
  bathrooms: { id: 'bathrooms', name: 'Bathrooms & showers', gasSafeOnly: false },
  taps: { id: 'taps', name: 'Taps, sinks & toilets', gasSafeOnly: false },
  radiators: { id: 'radiators', name: 'Radiators', gasSafeOnly: false },
  pressure: { id: 'pressure', name: 'Water pressure & pipework', gasSafeOnly: false },
  hotwater: { id: 'hotwater', name: 'Hot water & cylinders', gasSafeOnly: false },
  kitchen: { id: 'kitchen', name: 'Kitchen & appliances', gasSafeOnly: false },
  outside: { id: 'outside', name: 'Outside taps & drains', gasSafeOnly: false },
  gas: { id: 'gas', name: 'Gas appliances', gasSafeOnly: true },
  other: { id: 'other', name: 'Something else', gasSafeOnly: false },
};

export const URGENCIES = ['emergency', 'twoDays', 'twoWeeks', 'flexible'] as const;
export type Urgency = (typeof URGENCIES)[number];

export function categoryOf(id: string): CategorySpec | null {
  return CATEGORIES[id] ?? null;
}

/** The responder cap that applies to a given job. */
export function responderCap(isEmergency: boolean): number {
  return isEmergency ? JOB_RULES.emergencyResponderCap : JOB_RULES.nonEmergencyDailyResponderCap;
}

/**
 * The next broadcast radius for a job that hasn't filled up yet.
 * Returns null once the widest step has already been used.
 */
export function nextRadiusKm(isEmergency: boolean, currentKm: number | undefined | null): number | null {
  const steps: readonly number[] = isEmergency ? JOB_RULES.emergencyRadiusStepsKm : JOB_RULES.nonEmergencyRadiusStepsKm;
  if (currentKm === undefined || currentKm === null) return steps[0];
  return steps.find((km) => km > currentKm) ?? null;
}

/**
 * The questions every review answers, each scored 1 to 10. A single star
 * rating says little; separate questions make a fake or lazy review obvious
 * and give other homeowners the detail they actually care about.
 */
export const REVIEW_QUESTIONS = ['quality', 'reliability', 'tidiness', 'professionalism', 'value'] as const;
export type ReviewQuestion = (typeof REVIEW_QUESTIONS)[number];

export const REVIEW_RULES = {
  minScore: 1,
  maxScore: 10,
  minTextLength: 30,
} as const;

export const CLOSE_REASONS = ['hired_plumbnow', 'hired_elsewhere', 'not_needed', 'fixed_myself', 'other'] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

export const MILES_PER_KM = 0.621371;
