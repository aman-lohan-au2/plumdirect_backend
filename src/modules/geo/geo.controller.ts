import type { Request, Response } from 'express';

import { lookupPostcode } from '../../services/geo.service';

/** Turns a UK postcode into the town, address and map point we store with it. */
export async function lookup(req: Request, res: Response) {
  const place = await lookupPostcode(String(req.query.postcode ?? req.params.postcode ?? ''));
  res.json({
    success: true,
    data: {
      postcode: place.postcode,
      town: place.town,
      address: place.address,
      ward: place.ward,
      region: place.region,
      country: place.country,
      lat: place.lat,
      lng: place.lng,
    },
  });
}
