import type { FeedEntryFields } from '../models/FeedEntry';
import type { JobFields } from '../models/Job';
import type { MyJobFields } from '../models/MyJob';
import type { PlumberFields } from '../models/Plumber';
import type { ReviewFields } from '../models/Review';
import type { NotificationFields } from '../models/Notification';
import { fromPoint } from '../services/geo.service';
import { MILES_PER_KM } from '../constants/rules';

type WithId<T> = T & { _id: unknown };
/** `.lean()` returns Maps as plain objects, so accept either. */
type JobLike = WithId<Omit<JobFields, 'plumberPhones'> & { plumberPhones?: unknown }>;

const iso = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString() : null);

function phonesOf(m: unknown): Record<string, string> {
  if (!m) return {};
  if (m instanceof Map) return Object.fromEntries(m.entries());
  return { ...(m as Record<string, string>) };
}

/**
 * A job as its customer sees it: everything except the plumbers' private
 * data, plus the numbers of plumbers they tapped Interested on.
 */
export function customerJobDto(j: JobLike) {
  return {
    id: String(j._id),
    category: j.category,
    categoryName: j.categoryName,
    title: j.title,
    description: j.description,
    answers: j.answers ?? {},
    urgency: j.urgency,
    isEmergency: j.isEmergency,
    property: j.property ?? '',
    photoUrls: j.photoUrls ?? [],
    areaLabel: j.areaLabel,
    outcode: j.outcode,
    postcode: j.contact?.postcode ?? '',
    address: j.contact?.address ?? '',
    status: j.status,
    responders: (j.responders ?? []).map((r) => ({
      plumberId: r.plumberId,
      name: r.name,
      businessName: r.businessName,
      photoUrl: r.photoUrl,
      rating: r.rating ?? null,
      reviewCount: r.reviewCount ?? 0,
      completedJobs: r.completedJobs ?? 0,
      gasSafeVerified: r.gasSafeVerified ?? false,
      status: r.status,
      respondedAt: iso(r.respondedAt),
      comment: r.comment ?? '',
      declineReason: r.declineReason ?? null,
    })),
    invitedIds: j.invitedIds ?? [],
    notifiedCount: (j.notifiedIds ?? []).length,
    hiredPendingPlumberId: j.hiredPendingPlumberId ?? null,
    hiredPlumberId: j.hiredPlumberId ?? null,
    progress: j.progress ?? null,
    etaMinutes: j.etaMinutes ?? null,
    createdAt: iso(j.createdAt),
    closedAt: iso(j.closedAt),
    closeReason: j.closeReason ?? null,
    reviewed: j.reviewed ?? false,
    plumberPhones: phonesOf(j.plumberPhones),
  };
}

export type CustomerJobSignals = { frequentUser?: boolean; highHiringIntent?: boolean };

/** A job as a plumber sees it in his feed or on the job screen. No customer details, ever. */
export function plumberJobDto(j: JobLike, km: number | null, invited: boolean, signals: CustomerJobSignals = {}) {
  return {
    id: String(j._id),
    title: j.title,
    category: j.category,
    categoryName: j.categoryName,
    description: j.description,
    answers: j.answers ?? {},
    urgency: j.urgency,
    isEmergency: j.isEmergency,
    gasSafeOnly: j.gasSafeOnly,
    property: j.property ?? '',
    photoUrls: j.photoUrls ?? [],
    areaLabel: j.areaLabel,
    outcode: j.outcode,
    approxLocation: j.approxLocation?.lat != null ? { lat: j.approxLocation.lat, lng: j.approxLocation.lng } : null,
    distanceMiles: km === null ? null : Math.max(1, Math.round(km * MILES_PER_KM * 10) / 10),
    createdAt: iso(j.createdAt),
    status: j.status,
    responderCount: (j.interestedIds ?? []).length,
    invited,
    customerFirstName: j.customerFirstName ?? '',
    hiredPlumberId: j.hiredPlumberId ?? null,
    progress: j.progress ?? null,
    frequentUser: signals.frequentUser === true,
    highHiringIntent: signals.highHiringIntent === true,
  };
}

export function feedJobDto(entry: FeedEntryFields, job: JobLike, signals: CustomerJobSignals = {}) {
  return plumberJobDto(job, entry.distanceKm, entry.invited ?? false, signals);
}

/** The customer's details, for a plumber they tapped Interested on. */
export function contactDto(j: JobLike) {
  return {
    customerName: j.contact?.customerName ?? '',
    customerPhone: j.contact?.customerPhone ?? '',
    postcode: j.contact?.postcode ?? '',
    address: j.contact?.address ?? '',
    town: j.contact?.town ?? '',
    exactLocation: fromPoint(j.contact?.exactLocation),
  };
}

export function myJobDto(m: WithId<MyJobFields>) {
  return {
    id: m.jobId,
    title: m.title,
    categoryName: m.categoryName,
    areaLabel: m.areaLabel,
    isEmergency: m.isEmergency,
    customerFirstName: m.customerFirstName,
    stage: m.stage,
    archivedReason: m.archivedReason ?? null,
    updatedAt: iso(m.updatedAt),
  };
}

export function notificationDto(u: WithId<NotificationFields>) {
  return {
    id: String(u._id),
    title: u.title,
    body: u.body,
    type: u.type,
    jobId: u.jobId ?? null,
    plumberId: u.plumberId ?? null,
    read: u.read,
    createdAt: iso(u.createdAt),
  };
}

export function reviewDto(r: WithId<ReviewFields>) {
  return {
    id: String(r._id),
    jobId: r.jobId,
    plumberId: r.plumberId,
    customerFirstName: r.customerFirstName,
    areaLabel: r.areaLabel,
    jobTitle: r.jobTitle,
    categoryName: r.categoryName,
    scores: r.scores,
    overall: r.overall,
    text: r.text,
    recommend: r.recommend,
    status: r.status,
    plumberResponse: r.plumberResponse ?? null,
    respondedAt: iso(r.respondedAt),
    disputeReason: r.disputeReason ?? null,
    createdAt: iso(r.createdAt),
  };
}

/** The plumber's own full record, for his Account tab. */
export function plumberSelfDto(p: WithId<PlumberFields>) {
  return {
    id: String(p._id),
    displayName: p.displayName,
    businessName: p.businessName ?? null,
    phone: p.phone,
    email: p.email,
    emailVerified: p.emailVerified,
    documents: p.documents ?? {},
    gasSafeNumber: p.gasSafeNumber ?? null,
    gasSafeVerified: p.gasSafeVerified,
    verification: p.verification,
    rejectionReason: p.rejectionReason ?? null,
    baseTown: p.baseTown,
    basePostcode: p.basePostcode,
    baseAddress: p.baseAddress || [p.baseTown, p.basePostcode].filter(Boolean).join(', '),
    baseLocation: fromPoint(p.baseLocation),
    serviceRadiusKm: p.serviceRadiusKm,
    subscription: p.subscription,
    trialEndsAt: iso(p.trialEndsAt),
    completedJobs: p.completedJobs,
    rating: p.rating ?? null,
    reviewCount: p.reviewCount,
    services: p.services ?? [],
    bio: p.bio ?? '',
    photoUrl: p.photoUrl ?? '',
    gallery: p.gallery ?? [],
    offersGuarantee: p.offersGuarantee ?? null,
    workingHours: p.workingHours ?? null,
    alerts: p.alerts ?? {},
    savedJobIds: p.savedJobIds ?? [],
    createdAt: iso(p.createdAt),
  };
}
