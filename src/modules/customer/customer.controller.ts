import type { Request, Response } from 'express';

import { uidOf } from '../../middleware/auth';
import { badRequest, forbidden, notFound } from '../../middleware/errorHandler';
import { Customer } from '../../models/Customer';
import { Job } from '../../models/Job';
import { emailProblem } from '../../services/email.service';
import { lookupPostcode } from '../../services/geo.service';
import { customerJobDto } from '../../utils/dto';

function customerJson(c: { name?: string | null; email?: string | null; phone?: string | null; marketing?: boolean | null; addresses?: unknown; alerts?: unknown }) {
  return {
    name: c.name ?? '',
    email: c.email ?? '',
    phone: c.phone ?? '',
    marketing: c.marketing ?? false,
    addresses: c.addresses ?? [],
    alerts: c.alerts ?? {},
  };
}

export async function getMe(req: Request, res: Response) {
  const c = await Customer.findById(uidOf(req)).lean();
  if (!c) throw notFound('Finish setting up your account first.');
  res.json({ success: true, data: customerJson(c) });
}

/** The customer edits their own details: name, email, marketing, addresses and alerts only. */
export async function updateMe(req: Request, res: Response) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const set: Record<string, unknown> = {};

  if (body.name !== undefined) {
    const name = String(body.name).trim().slice(0, 80);
    if (name.length < 2) throw badRequest('Enter your name.');
    set.name = name;
  }
  if (body.email !== undefined) {
    const email = String(body.email).trim().toLowerCase();
    const problem = await emailProblem(email);
    if (problem) throw badRequest(problem);
    set.email = email;
  }
  if (body.marketing !== undefined) set.marketing = body.marketing === true;
  if (Array.isArray(body.addresses)) {
    const saved = [];
    for (const a of (body.addresses as Record<string, unknown>[]).slice(0, 10)) {
      const place = await lookupPostcode(String(a.postcode ?? ''));
      const line = String(a.line ?? '').trim().slice(0, 120);
      saved.push({
        label: String(a.label ?? 'Home').slice(0, 30),
        line: line || place.address,
        postcode: place.postcode,
        town: place.town,
        address: place.address,
        lat: place.lat,
        lng: place.lng,
      });
    }
    set.addresses = saved;
  }
  if (body.alerts && typeof body.alerts === 'object') {
    for (const [k, v] of Object.entries(body.alerts as Record<string, unknown>)) set[`alerts.${k.replace(/[^\w]/g, '')}`] = v === true;
  }

  const c = await Customer.findByIdAndUpdate(uidOf(req), { $set: set }, { returnDocument: 'after' }).lean();
  if (!c) throw notFound('Finish setting up your account first.');
  res.json({ success: true, data: customerJson(c) });
}

/** The customer's jobs, newest first. Polled by the app in place of a live listener. */
export async function listJobs(req: Request, res: Response) {
  const jobs = await Job.find({ customerId: uidOf(req) }).sort({ createdAt: -1 }).limit(50).lean();
  res.json({ success: true, data: jobs.map(customerJobDto) });
}

export async function getJob(req: Request, res: Response) {
  const job = await Job.findById(String(req.params.jobId)).lean();
  if (!job) throw notFound('That job no longer exists.');
  if (job.customerId !== uidOf(req)) throw forbidden('This is not your job.');
  res.json({ success: true, data: customerJobDto(job) });
}
