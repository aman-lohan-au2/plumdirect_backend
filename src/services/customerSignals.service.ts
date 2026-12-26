import { Job } from '../models/Job';

export type CustomerSignals = {
  /** Posted in at least two different months, so this is a repeat customer. */
  frequentUser: boolean;
  /** Every finished job so far ended with a hire. */
  highHiringIntent: boolean;
};

const NONE: CustomerSignals = { frequentUser: false, highHiringIntent: false };

const FINISHED = new Set(['hired', 'closed', 'expired']);

function monthKey(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit' }).formatToParts(d);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  return year && month ? `${year}-${month}` : null;
}

function hired(job: { status?: string | null; hiredPlumberId?: string | null }): boolean {
  return Boolean(job.hiredPlumberId) || job.status === 'hired';
}

/**
 * Badges for plumbers, worked out from the jobs still on file.
 * Closed jobs are kept for 90 days, so this looks at recent history only.
 *
 * Frequent user: posted in two or more calendar months.
 * High hiring intent: has finished at least one job, and hired a plumber on every one.
 */
export async function signalsForCustomers(customerIds: string[]): Promise<Map<string, CustomerSignals>> {
  const ids = [...new Set(customerIds.filter(Boolean))];
  const out = new Map<string, CustomerSignals>();
  for (const id of ids) out.set(id, { ...NONE });
  if (ids.length === 0) return out;

  const jobs = await Job.find(
    { customerId: { $in: ids } },
    { customerId: 1, createdAt: 1, status: 1, hiredPlumberId: 1 }
  ).lean();

  const byCustomer = new Map<string, typeof jobs>();
  for (const job of jobs) {
    const list = byCustomer.get(job.customerId) ?? [];
    list.push(job);
    byCustomer.set(job.customerId, list);
  }

  for (const [id, list] of byCustomer) {
    const months = new Set(list.map((j) => monthKey(j.createdAt)).filter((m): m is string => m != null));
    const finished = list.filter((j) => FINISHED.has(String(j.status)) || hired(j));
    out.set(id, {
      frequentUser: months.size >= 2,
      highHiringIntent: finished.length > 0 && finished.every(hired),
    });
  }
  return out;
}

export function signalsOf(map: Map<string, CustomerSignals>, customerId: string | undefined): CustomerSignals {
  return (customerId && map.get(customerId)) || NONE;
}
