import { badRequest, unavailable } from '../middleware/errorHandler';

export interface PostcodeLocation {
  postcode: string;
  outcode: string;
  lat: number;
  lng: number;
  town: string;
  /** Ward, town, region and country for this postcode. A postcode has no street address. */
  address: string;
  ward: string;
  region: string;
  country: string;
}

function cleanPart(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/, City of$/, '')
    .replace(/, unparished area$/, '')
    .trim();
}

/** Joins the place names a postcode resolves to, skipping blanks and repeats. */
export function formatPlaceAddress(parts: Array<string | null | undefined>): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const text = cleanPart(part);
    if (!text) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out.join(', ');
}

const POSTCODE_RE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;

/** Tidies a UK postcode into the standard "RG1 3AB" shape. */
export function normalisePostcode(raw: string): string {
  const compact = raw.replace(/\s+/g, '').toUpperCase();
  if (compact.length < 5) return compact;
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
}

/**
 * Looks a UK postcode up on postcodes.io, a free public API built on
 * Ordnance Survey and ONS open data. No key, no cost.
 *
 * The customer only ever types a postcode; this turns it into coordinates
 * for matching and a town name to show plumbers instead of the address.
 */
export async function lookupPostcode(raw: string): Promise<PostcodeLocation> {
  const postcode = normalisePostcode(String(raw ?? ''));
  if (!POSTCODE_RE.test(postcode)) {
    throw badRequest('Enter a full UK postcode, for example RG1 3AB.');
  }

  let res: Response;
  try {
    res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(postcode)}`);
  } catch {
    throw unavailable("We couldn't check that postcode just now. Try again.");
  }
  if (res.status === 404) throw badRequest("We couldn't find that postcode. Check it and try again.");
  if (!res.ok) throw unavailable("We couldn't check that postcode just now. Try again.");

  const body = (await res.json()) as {
    result?: {
      postcode: string;
      outcode: string;
      latitude: number | null;
      longitude: number | null;
      admin_district: string | null;
      admin_ward: string | null;
      admin_county: string | null;
      region: string | null;
      country: string | null;
    };
  };
  const r = body.result;
  if (!r || r.latitude === null || r.longitude === null) {
    throw badRequest("We couldn't place that postcode on a map.");
  }

  const town = cleanPart(r.admin_district) || r.outcode;
  const ward = cleanPart(r.admin_ward);
  const region = cleanPart(r.region);
  const country = cleanPart(r.country);
  return {
    postcode: r.postcode,
    outcode: r.outcode,
    lat: r.latitude,
    lng: r.longitude,
    town,
    ward,
    region,
    country,
    address: formatPlaceAddress([ward, town, r.admin_county, region, country]),
  };
}

/** Rounds a coordinate to roughly 500 metres, for what plumbers see. */
export function coarsen(lat: number, lng: number): { lat: number; lng: number } {
  return { lat: Math.round(lat * 200) / 200, lng: Math.round(lng * 200) / 200 };
}

/** Great-circle distance in kilometres. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** GeoJSON point, which stores longitude first. */
export const toPoint = (lat: number, lng: number) => ({ type: 'Point' as const, coordinates: [lng, lat] });

export const fromPoint = (p: { coordinates: number[] } | null | undefined) =>
  p && p.coordinates.length === 2 ? { lat: p.coordinates[1], lng: p.coordinates[0] } : null;
