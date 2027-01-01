import type { Request, Response } from 'express';

import { uidOf } from '../../middleware/auth';
import { badRequest, forbidden, notFound } from '../../middleware/errorHandler';
import { FeedEntry } from '../../models/FeedEntry';
import { Job } from '../../models/Job';
import { MyJob } from '../../models/MyJob';
import { Plumber } from '../../models/Plumber';
import { signalsForCustomers, signalsOf } from '../../services/customerSignals.service';
import { distanceKm, fromPoint, lookupPostcode, toPoint } from '../../services/geo.service';
import { notifyAdmins } from '../../services/notify.service';
import { contactDto, feedJobDto, myJobDto, plumberJobDto, plumberSelfDto } from '../../utils/dto';

export async function getMe(req: Request, res: Response) {
  const p = await Plumber.findById(uidOf(req)).lean();
  if (!p) throw notFound('Finish setting up your account first.');
  res.json({ success: true, data: plumberSelfDto(p) });
}

const PROFILE_FIELDS = new Set([
  'displayName',
  'businessName',
  'photoUrl',
  'bio',
  'gallery',
  'services',
  'workingHours',
  'alerts',
  'offersGuarantee',
  'gasSafeNumber',
  'documents',
  'verification',
]);

/**
 * The plumber edits his own presentation and preferences. Verification,
 * subscription, Gas Safe status, ratings, job counts and location are
 * server-owned. He may only ever move himself INTO 'pending' (re-checking
 * after uploading a new document), never to 'approved'.
 */
export async function updateMe(req: Request, res: Response) {
  const uid = uidOf(req);
  const body = (req.body ?? {}) as Record<string, unknown>;
  const set: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(body)) {
    if (!PROFILE_FIELDS.has(key)) throw badRequest(`${key} can't be changed here.`);
    switch (key) {
      case 'verification':
        if (value !== 'pending') throw forbidden('Only our team can approve an account.');
        set.verification = 'pending';
        break;
      case 'alerts':
        for (const [k, v] of Object.entries((value ?? {}) as Record<string, unknown>)) {
          set[`alerts.${k.replace(/[^\w]/g, '')}`] = v === true;
        }
        break;
      case 'gasSafeNumber': {
        const n = String(value ?? '').replace(/\D/g, '').slice(0, 7) || null;
        set.gasSafeNumber = n;
        // A new number has not been checked yet, so the badge goes until an admin does.
        const current = await Plumber.findById(uid, { gasSafeNumber: 1 }).lean();
        if ((current?.gasSafeNumber ?? null) !== n) set.gasSafeVerified = false;
        break;
      }
      case 'documents': {
        const docs = (value ?? {}) as Record<string, unknown>;
        for (const [k, v] of Object.entries(docs)) {
          const path = String(v ?? '');
          if (!path.startsWith(`verification/${uid}/`)) throw badRequest('Upload the document first.');
          set[`documents.${k.replace(/[^\w]/g, '')}`] = path;
        }
        break;
      }
      case 'gallery':
      case 'services':
        set[key] = (Array.isArray(value) ? value : []).map(String).slice(0, 24);
        break;
      case 'bio':
        set.bio = String(value ?? '').slice(0, 1000);
        break;
      case 'displayName':
      case 'businessName':
        set[key] = String(value ?? '').trim().slice(0, 80) || (key === 'businessName' ? null : '');
        break;
      case 'offersGuarantee':
        set.offersGuarantee = value === null ? null : value === true;
        break;
      default:
        set[key] = value;
    }
  }

  const p = await Plumber.findByIdAndUpdate(uid, { $set: set }, { returnDocument: 'after' }).lean();
  if (!p) throw notFound('Finish setting up your account first.');
  if (set.verification === 'pending') {
    await notifyAdmins(
      { title: 'A plumber needs checking again', body: `${p.displayName || 'A plumber'} sent a new document for review.` },
      { type: 'admin_plumber', plumberId: uid }
    );
  }
  res.json({ success: true, data: plumberSelfDto(p) });
}

/** A plumber changes his base postcode or travel distance. */
export async function updateCoverage(req: Request, res: Response) {
  const uid = uidOf(req);
  const place = await lookupPostcode(String(req.body?.postcode ?? ''));
  const radiusMiles = Math.min(50, Math.max(5, Number(req.body?.radiusMiles) || 15));
  const p = await Plumber.findByIdAndUpdate(
    uid,
    {
      $set: {
        baseTown: place.town,
        basePostcode: place.postcode,
        baseAddress: place.address,
        baseLocation: toPoint(place.lat, place.lng),
        serviceRadiusKm: Math.round(radiusMiles / 0.621371),
      },
    },
    { returnDocument: 'after' }
  ).lean();
  if (!p) throw notFound('Finish setting up your account first.');
  res.json({
    success: true,
    data: { town: place.town, postcode: place.postcode, address: place.address, plumber: plumberSelfDto(p) },
  });
}

export async function toggleSaved(req: Request, res: Response) {
  const uid = uidOf(req);
  const jobId = String(req.params.jobId);
  const p = await Plumber.findById(uid, { savedJobIds: 1 }).lean();
  if (!p) throw notFound('Finish setting up your account first.');
  const saved = (p.savedJobIds ?? []).includes(jobId);
  await Plumber.updateOne({ _id: uid }, saved ? { $pull: { savedJobIds: jobId } } : { $addToSet: { savedJobIds: jobId } });
  res.json({ success: true, data: { saved: !saved } });
}

/**
 * The Home feed. A job that has been filled, closed or has expired is no
 * longer one anyone can take, so it drops out here.
 */
export async function feed(req: Request, res: Response) {
  const uid = uidOf(req);
  const entries = await FeedEntry.find({ plumberId: uid }).sort({ createdAt: -1 }).limit(100).lean();
  const jobs = await Job.find({ _id: { $in: entries.map((e) => e.jobId) }, status: { $in: ['open', 'hiredPending'] } }).lean();
  const byId = new Map(jobs.map((j) => [String(j._id), j]));
  const signals = await signalsForCustomers(jobs.map((j) => j.customerId));
  const data = entries.flatMap((e) => {
    const job = byId.get(e.jobId);
    return job ? [feedJobDto(e, job, signalsOf(signals, job.customerId))] : [];
  });
  res.json({ success: true, data });
}

export async function myJobs(req: Request, res: Response) {
  const list = await MyJob.find({ plumberId: uidOf(req) }).sort({ updatedAt: -1 }).lean();
  res.json({ success: true, data: list.map(myJobDto) });
}

/**
 * One job, for a plumber who reached it from his feed, a push or his Jobs
 * tab. Approved plumbers only; never includes customer details.
 */
export async function getJob(req: Request, res: Response) {
  const uid = uidOf(req);
  const p = await Plumber.findById(uid).lean();
  if (!p || p.verification !== 'approved') throw forbidden('Your account is still being checked.');
  const job = await Job.findById(String(req.params.jobId)).lean();
  if (!job) throw notFound('That job no longer exists.');

  const entry = await FeedEntry.findOne({ plumberId: uid, jobId: String(job._id) }).lean();
  const base = fromPoint(p.baseLocation);
  const exact = fromPoint(job.contact?.exactLocation);
  const km = entry?.distanceKm ?? (base && exact ? distanceKm(base, exact) : null);
  const signals = await signalsForCustomers([job.customerId]);
  res.json({ success: true, data: plumberJobDto(job, km, entry?.invited ?? false, signalsOf(signals, job.customerId)) });
}

/** The customer's details, only once they tapped Interested on this plumber. */
export async function getContact(req: Request, res: Response) {
  const uid = uidOf(req);
  const job = await Job.findById(String(req.params.jobId)).lean();
  if (!job) throw notFound('That job no longer exists.');
  if (!(job.shortlistedIds ?? []).includes(uid)) throw forbidden('The customer has not shared their details with you.');
  res.json({ success: true, data: contactDto(job) });
}
