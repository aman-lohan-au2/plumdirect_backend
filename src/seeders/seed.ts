/**
 * Fills a local database with demo data, so both sides of the app have
 * something to show the moment you sign in.
 *
 * Run it with the API already going (`npm run dev`):
 *
 *   npm run seed
 *
 * It wipes the database and the uploads folder first, so you can run it again
 * at any time to get back to a clean starting point. It refuses to run in
 * production.
 *
 * Accounts and plumber profiles are written directly (sign-up needs a real
 * email inbox and an ID photo). Everything that happens to a job goes through
 * the real HTTP API, exactly as the app calls it, so a seed that finishes
 * cleanly also means sign-in, posting, matching, interest, hiring, closing
 * and reviews all work.
 */
import fs from 'node:fs/promises';
import { deflateSync } from 'node:zlib';

import mongoose from 'mongoose';

import { connectDb, disconnectDb } from '../config/db';
import { env } from '../config/env';
import { Customer } from '../models/Customer';
import { Plumber } from '../models/Plumber';
import { User } from '../models/User';
import { toPoint } from '../services/geo.service';
import { saveVerificationDocument } from '../services/storage.service';

const API = process.env.API_URL ?? `http://127.0.0.1:${env.port}/api/v1`;

// ── People ────────────────────────────────────────────────────────────────
// Numbers are in Ofcom's 07700 900xxx drama range, so they can never belong
// to a real person. In the app, sign in with one of these; the code is shown
// in the API terminal (and in a hint on the code screen in debug builds).

const CUSTOMERS = {
  sarah: { name: 'Sarah Thompson', phone: '+447700900001', email: 'sarah@example.com' },
  mark: { name: 'Mark Wilson', phone: '+447700900002', email: 'mark@example.com' },
};

interface SeedPlumber {
  name: string;
  business: string;
  phone: string;
  email: string;
  postcode: string;
  town: string;
  lat: number;
  lng: number;
  radiusMiles: number;
  gasSafe: string | null;
  approved: boolean;
  subscription: 'active' | 'trialing';
  services: string[];
  bio: string;
}

// Locations are the real postcodes.io coordinates for each postcode.
const PLUMBERS: Record<string, SeedPlumber> = {
  dave: {
    name: 'Dave Mitchell',
    business: 'Mitchell Plumbing & Heating',
    phone: '+447700900101',
    email: 'dave@example.com',
    postcode: 'RG1 7JY',
    town: 'Reading',
    lat: 51.454627,
    lng: -0.984687,
    radiusMiles: 15,
    gasSafe: '4567891',
    approved: true,
    subscription: 'active',
    services: ['Boilers & heating', 'Leaks & burst pipes', 'Bathrooms & showers'],
    bio: 'Gas Safe engineer with 14 years in Reading. Boilers, leaks and bathrooms. Tidy, on time, fixed prices.',
  },
  priya: {
    name: 'Priya Shah',
    business: 'Shah Plumbing',
    phone: '+447700900102',
    email: 'priya@example.com',
    postcode: 'RG6 1AA',
    town: 'Wokingham',
    lat: 51.457626,
    lng: -0.945616,
    radiusMiles: 10,
    gasSafe: null,
    approved: true,
    subscription: 'trialing',
    services: ['Taps, sinks & toilets', 'Leaks & burst pipes', 'Kitchen & appliances'],
    bio: 'Friendly local plumber for taps, toilets, leaks and appliance fitting. Same-week visits.',
  },
  tom: {
    name: 'Tom Evans',
    business: 'Evans Drains & Leaks',
    phone: '+447700900103',
    email: 'tom@example.com',
    postcode: 'RG40 1AA',
    town: 'Wokingham',
    lat: 51.410738,
    lng: -0.835061,
    radiusMiles: 20,
    gasSafe: null,
    approved: true,
    subscription: 'trialing',
    services: ['Blocked drains & toilets', 'Leaks & burst pipes', 'Outside taps & drains'],
    bio: 'Drains and leaks specialist. Emergency call-outs across Berkshire.',
  },
  // Waiting for an admin to check her ID, to try the approval flow.
  kemi: {
    name: 'Kemi Adeyemi',
    business: 'KA Plumbing Services',
    phone: '+447700900104',
    email: 'kemi@example.com',
    postcode: 'RG12 1AA',
    town: 'Bracknell Forest',
    lat: 51.416386,
    lng: -0.74701,
    radiusMiles: 15,
    gasSafe: '7654321',
    approved: false,
    subscription: 'trialing',
    services: ['General plumbing'],
    bio: '',
  },
};

const ADMIN = { phone: '+447700900999' };

// ── HTTP, as the app does it ──────────────────────────────────────────────

const tokens = new Map<string, string>();
const ids = new Map<string, string>();

async function http(method: string, path: string, body?: unknown, token?: string): Promise<any> {
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: {
        ...(isForm || body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  } catch {
    throw new Error(`The API is not running at ${API}. Start it first: npm run dev`);
  }
  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = {};
  }
  if (!res.ok) throw new Error(`${method} ${path} failed (${res.status}): ${json?.message ?? text}`);
  return json.data;
}

/** Signs in with the SMS code, exactly like the app. */
async function signIn(phone: string): Promise<string> {
  const cached = tokens.get(phone);
  if (cached) return cached;
  const sent = await http('POST', '/auth/otp/send', { phone });
  if (!sent?.devCode) throw new Error('No devCode returned. Is the API running with NODE_ENV=development and no Twilio keys?');
  const res = await http('POST', '/auth/otp/verify', { phone, code: sent.devCode });
  tokens.set(phone, res.token);
  return res.token as string;
}

const as = async (phone: string) => signIn(phone);

// ── Placeholder photos ────────────────────────────────────────────────────

/** A small PNG with a soft diagonal gradient, so each job has a photo. */
function gradientPng(from: [number, number, number], to: [number, number, number]): Buffer {
  const w = 480;
  const h = 360;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const t = (x / w + y / h) / 2;
      for (let c = 0; c < 3; c++) raw[row + 1 + x * 3 + c] = Math.round(from[c] + (to[c] - from[c]) * t);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(w, 0);
  header.writeUInt32BE(h, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function pngChunk(type: string, data: Buffer): Buffer {
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  let crc = 0xffffffff;
  for (const byte of typeAndData) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  typeAndData.copy(out, 4);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 8 + data.length);
  return out;
}

// ── Accounts ──────────────────────────────────────────────────────────────

async function wipe(): Promise<void> {
  if (env.isProduction) throw new Error('Refusing to wipe a production database.');
  await mongoose.connection.dropDatabase();
  await fs.rm(env.uploadDir, { recursive: true, force: true });
}

async function createAccounts(): Promise<void> {
  for (const c of Object.values(CUSTOMERS)) {
    const user = await User.create({ phone: c.phone, accountType: 'customer' });
    await Customer.create({ _id: user._id, name: c.name, email: c.email, phone: c.phone, marketing: false });
    ids.set(c.phone, String(user._id));
  }

  for (const p of Object.values(PLUMBERS)) {
    const user = await User.create({ phone: p.phone, accountType: 'plumber' });
    const uid = String(user._id);
    ids.set(p.phone, uid);
    const photoId = await saveVerificationDocument(uid, 'photoId', {
      buffer: gradientPng([210, 214, 220], [150, 160, 175]),
      mimetype: 'image/png',
    });

    // The same shape completeSignup writes, plus a filled-in profile.
    await Plumber.create({
      _id: user._id,
      displayName: p.name,
      businessName: p.business,
      phone: p.phone,
      email: p.email,
      emailVerified: true,
      documents: { photoId },
      gasSafeNumber: p.gasSafe,
      gasSafeVerified: p.gasSafe !== null && p.approved,
      verification: p.approved ? 'approved' : 'pending',
      baseTown: p.town,
      basePostcode: p.postcode,
      baseAddress: `${p.town}, ${p.postcode}`,
      baseLocation: toPoint(p.lat, p.lng),
      serviceRadiusKm: Math.round(p.radiusMiles / 0.621371),
      subscription: p.subscription,
      trialEndsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      completedJobs: 0,
      rating: null,
      reviewCount: 0,
      ratingTotal: 0,
      services: p.services,
      bio: p.bio,
    });
  }

  await User.create({ phone: ADMIN.phone, accountType: 'admin' });
  // Indexes (2dsphere, TTL, unique) must exist before matching runs.
  await mongoose.connection.syncIndexes();
}

// ── Jobs ──────────────────────────────────────────────────────────────────

interface JobInput {
  category: string;
  urgency: 'emergency' | 'twoDays' | 'twoWeeks' | 'flexible';
  title: string;
  description: string;
  postcode: string;
  property: string;
  answers: Record<string, string>;
  colours: [[number, number, number], [number, number, number]];
}

async function postJob(customerPhone: string, job: JobInput): Promise<string> {
  const { colours, ...fields } = job;
  const form = new FormData();
  form.append('payload', JSON.stringify(fields));
  form.append('photos', new Blob([gradientPng(...colours)], { type: 'image/png' }), 'photo_0.png');
  const res = await http('POST', '/jobs', form, await as(customerPhone));
  console.log(`  posted "${job.title}" in ${res.areaLabel}, sent to ${res.notified} plumber(s)`);
  return res.jobId as string;
}

const REVIEW = {
  scores: { quality: 9, reliability: 10, tidiness: 9, professionalism: 10, value: 8 },
  text: 'Dave turned up when he said he would, swapped the tap in under an hour and left everything clean.',
  recommend: true,
};

async function seedJobs(): Promise<void> {
  const { sarah, mark } = CUSTOMERS;
  const { dave, priya, tom } = PLUMBERS;
  const id = (p: { phone: string }) => ids.get(p.phone)!;

  // 1. Open job with two plumbers waiting for Sarah's answer.
  const tap = await postJob(sarah.phone, {
    category: 'taps',
    urgency: 'twoDays',
    title: 'Kitchen tap dripping all day',
    description: 'Mixer tap in the kitchen drips constantly even when fully off. Probably needs a new cartridge or a new tap.',
    postcode: 'RG1 3AB',
    property: 'House',
    answers: {},
    colours: [[120, 170, 220], [30, 90, 160]],
  });
  await http('POST', `/jobs/${tap}/interest`, {}, await as(dave.phone));
  await http('POST', `/jobs/${tap}/interest`, {}, await as(priya.phone));

  // 2. Emergency with no responders yet: sign in as a plumber and tap I'm interested.
  await postJob(sarah.phone, {
    category: 'leaks',
    urgency: 'emergency',
    title: 'Water coming through the ceiling',
    description: 'Water is dripping through the kitchen ceiling from the bathroom above. Stopcock is off for now.',
    postcode: 'RG1 1JX',
    property: 'House',
    answers: { 'Where is the leak?': 'Ceiling', 'Is water still escaping?': 'No, I turned the water off' },
    colours: [[200, 120, 110], [140, 40, 40]],
  });

  // 3. Hired and confirmed: Sarah can close it and leave the mandatory review.
  const shower = await postJob(sarah.phone, {
    category: 'bathrooms',
    urgency: 'twoWeeks',
    title: 'Shower tray leaking into the hallway',
    description: 'Water escapes around the shower tray seal and has stained the hallway ceiling below. Needs resealing or a new tray.',
    postcode: 'RG4 8RU',
    property: 'House',
    answers: {},
    colours: [[170, 210, 230], [60, 120, 150]],
  });
  await http('POST', `/jobs/${shower}/interest`, {}, await as(dave.phone));
  await http('POST', `/jobs/${shower}/interest`, {}, await as(tom.phone));
  await http('POST', `/jobs/${shower}/responders/${id(dave)}/respond`, { share: true }, await as(sarah.phone));
  await http('POST', `/jobs/${shower}/hired`, {}, await as(dave.phone));
  await http('POST', `/jobs/${shower}/confirm-hired`, { confirmed: true }, await as(sarah.phone));

  // 4. Gas job: only Dave (Gas Safe verified) receives it.
  await postJob(mark.phone, {
    category: 'boilers',
    urgency: 'twoDays',
    title: 'Combi boiler showing an error code',
    description: 'Worcester combi keeps locking out with an error code and there is no hot water. About 9 years old.',
    postcode: 'RG2 0QX',
    property: 'House',
    answers: {},
    colours: [[230, 200, 150], [180, 110, 40]],
  });

  // 5. Mark has shared his number with Tom on this one; Tom can call and mark hired.
  const toilet = await postJob(mark.phone, {
    category: 'drains',
    urgency: 'flexible',
    title: 'Downstairs toilet slow to drain',
    description: 'Downstairs toilet empties very slowly after flushing and sometimes backs up. Plunger has not helped.',
    postcode: 'RG30 1AA',
    property: 'Flat or apartment',
    answers: {},
    colours: [[180, 200, 190], [70, 110, 95]],
  });
  await http('POST', `/jobs/${toilet}/interest`, {}, await as(tom.phone));
  await http('POST', `/jobs/${toilet}/responders/${id(tom)}/respond`, { share: true }, await as(mark.phone));

  // 6. A finished job, so Dave has a live review and a rating on his profile.
  const outsideTap = await postJob(mark.phone, {
    category: 'outside',
    urgency: 'twoWeeks',
    title: 'Replace leaking outside tap',
    description: 'Garden tap on the back wall leaks from the spindle and drips constantly. Would like it replaced.',
    postcode: 'RG2 0QX',
    property: 'House',
    answers: {},
    colours: [[160, 200, 150], [60, 120, 60]],
  });
  await http('POST', `/jobs/${outsideTap}/interest`, {}, await as(dave.phone));
  await http('POST', `/jobs/${outsideTap}/interest`, {}, await as(priya.phone));
  await http(
    'POST',
    `/jobs/${outsideTap}/responders/${id(priya)}/respond`,
    { share: false, reason: 'Chose another plumber' },
    await as(mark.phone)
  );
  await http('POST', `/jobs/${outsideTap}/responders/${id(dave)}/respond`, { share: true }, await as(mark.phone));
  await http('POST', `/jobs/${outsideTap}/hired`, {}, await as(dave.phone));
  await http('POST', `/jobs/${outsideTap}/confirm-hired`, { confirmed: true }, await as(mark.phone));
  await http('POST', `/jobs/${outsideTap}/close`, { reason: 'hired_plumbnow', review: REVIEW }, await as(mark.phone));

  const profile = await http('GET', `/plumbers/${id(dave)}/profile`, undefined, await as(mark.phone));
  if (profile.reviewCount !== 1) throw new Error(`Expected Dave to have 1 review, found ${profile.reviewCount}.`);
}

async function main(): Promise<void> {
  if (env.isProduction) throw new Error('The seed only runs outside production.');
  await connectDb();
  console.log('Wiping the database and uploads…');
  await wipe();
  console.log('Creating accounts…');
  await createAccounts();
  console.log('Posting jobs through the API…');
  await seedJobs();

  const pad = (s: string) => s.padEnd(30);
  console.log('\nDone. Sign in with any of these numbers. The SMS code is printed in the');
  console.log('API terminal (and shown as a hint on the code screen in debug builds).\n');
  console.log(`  ${pad('Customer: Sarah Thompson')}${CUSTOMERS.sarah.phone}  (2 plumbers waiting, 1 job to close and review)`);
  console.log(`  ${pad('Customer: Mark Wilson')}${CUSTOMERS.mark.phone}  (gas job, shared number with Tom)`);
  console.log(`  ${pad('Plumber: Dave (Gas Safe)')}${PLUMBERS.dave.phone}  (hired job, 1 review)`);
  console.log(`  ${pad('Plumber: Priya')}${PLUMBERS.priya.phone}  (waiting on Sarah, 1 declined)`);
  console.log(`  ${pad('Plumber: Tom')}${PLUMBERS.tom.phone}  (Mark shared his number)`);
  console.log(`  ${pad('Plumber: Kemi (pending)')}${PLUMBERS.kemi.phone}  (waiting for admin approval)`);
  console.log(`  ${pad('Admin')}${ADMIN.phone}`);
}

main()
  .then(async () => {
    await disconnectDb();
    process.exit(0);
  })
  .catch(async (e) => {
    console.error(`\nSeed failed: ${e instanceof Error ? e.message : e}`);
    await disconnectDb().catch(() => undefined);
    process.exit(1);
  });
