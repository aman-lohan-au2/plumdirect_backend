import type { Request, Response } from 'express';
import { Types } from 'mongoose';

import { JOB_RULES, URGENCIES, categoryOf, nextRadiusKm, type Urgency } from '../../constants/rules';
import { uidOf } from '../../middleware/auth';
import { badRequest } from '../../middleware/errorHandler';
import { Customer } from '../../models/Customer';
import { Job } from '../../models/Job';
import { coarsen, lookupPostcode, toPoint } from '../../services/geo.service';
import { broadcast, findEligiblePlumbers } from '../../services/matching.service';
import { notifyUser } from '../../services/notify.service';
import { deleteJobPhotos, saveJobPhotos } from '../../services/storage.service';

/**
 * Creates a job and sends its first wave.
 *
 * Sent as multipart: a `payload` field holding the job as JSON, and up to six
 * `photos`. Every job goes into nearby plumbers' feeds straight away;
 * emergencies also go out as high-priority pushes. For non-emergency work the
 * customer can then invite specific plumbers (see invite.controller.ts).
 *
 * The customer's name, mobile, full postcode and exact location are kept in
 * `job.contact`, which only plumbers the customer tapped Interested on get.
 */
export async function postJob(req: Request, res: Response) {
  const uid = uidOf(req);
  const user = req.user!;

  let d: Record<string, unknown>;
  try {
    d = typeof req.body?.payload === 'string' ? JSON.parse(req.body.payload) : (req.body ?? {});
  } catch {
    throw badRequest('The job details were not valid.');
  }

  const category = categoryOf(String(d.category ?? ''));
  if (!category) throw badRequest('Choose what kind of job it is.');

  const urgency = String(d.urgency ?? 'flexible') as Urgency;
  if (!URGENCIES.includes(urgency)) throw badRequest('Tell us how soon you need a plumber.');
  const isEmergency = urgency === 'emergency';

  const title = String(d.title ?? '').trim().slice(0, 60);
  if (title.length < 5) throw badRequest('Give your job a short headline.');

  const description = String(d.description ?? '').trim().slice(0, 1000);
  if (description.length < 15) throw badRequest('Please describe the job.');

  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length > JOB_RULES.maxPhotos) throw badRequest(`Add up to ${JOB_RULES.maxPhotos} photos.`);

  const answers: Record<string, string> = {};
  if (d.answers && typeof d.answers === 'object') {
    for (const [k, v] of Object.entries(d.answers as Record<string, unknown>).slice(0, 10)) {
      answers[String(k).slice(0, 80)] = String(v).slice(0, 120);
    }
  }

  const place = await lookupPostcode(String(d.postcode ?? ''));
  const customer = await Customer.findById(uid).lean();
  const customerName = String(customer?.name ?? d.customerName ?? '').trim();
  const firstName = customerName.split(' ')[0] || 'The customer';

  const jobId = new Types.ObjectId();
  const photoUrls = await saveJobPhotos(String(jobId), files);

  const now = new Date();
  const radiusKm = nextRadiusKm(isEmergency, undefined)!;
  const approx = coarsen(place.lat, place.lng);

  let job;
  try {
    job = await Job.create({
      _id: jobId,
      customerId: uid,
      customerFirstName: firstName,
      category: category.id,
      categoryName: category.name,
      gasSafeOnly: category.gasSafeOnly,
      title,
      description,
      answers,
      urgency,
      isEmergency,
      property: String(d.property ?? '').slice(0, 40),
      photoUrls,
      areaLabel: place.town,
      outcode: place.outcode,
      approxLocation: approx,
      status: 'open',
      currentRadiusKm: radiusKm,
      lastBroadcastAt: now,
      expiresAt: isEmergency ? new Date(now.getTime() + JOB_RULES.emergencyExpiryMs) : null,
      contact: {
        customerName: customerName || firstName,
        customerPhone: user.phone,
        postcode: place.postcode,
        town: place.town,
        address: place.address,
        exactLocation: toPoint(place.lat, place.lng),
      },
    });
  } catch (e) {
    await deleteJobPhotos(String(jobId));
    throw e;
  }

  const plumbers = await findEligiblePlumbers({ category, isEmergency, lat: place.lat, lng: place.lng, radiusKm });
  const notified = await broadcast(String(jobId), job, plumbers);
  if (notified.length > 0) {
    await Job.updateOne({ _id: jobId }, { $addToSet: { notifiedIds: { $each: notified } }, $inc: { rev: 1 } });
  }

  // Tell the customer it is live, and how far it reached.
  await notifyUser(
    'customer',
    uid,
    {
      title: isEmergency ? 'Your emergency job is live' : 'Your job is live',
      body:
        notified.length > 0
          ? `"${title}" was sent to ${notified.length} plumber${notified.length === 1 ? '' : 's'} near ${place.town}. We'll tell you when someone is interested.`
          : `"${title}" is live in ${place.town}. No plumbers are nearby yet, so we'll keep widening the search.`,
    },
    { jobId: String(jobId), type: 'job_posted' }
  );

  res.status(201).json({
    success: true,
    data: { jobId: String(jobId), notified: notified.length, areaLabel: place.town, isEmergency },
  });
}
