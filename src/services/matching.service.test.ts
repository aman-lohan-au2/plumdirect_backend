import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nextRadiusKm } from '../constants/rules';
import { canReceiveJobs, isWithinWorkingHours } from './matching.service';

const future = new Date(Date.now() + 86_400_000);
const past = new Date(Date.now() - 86_400_000);

test('canReceiveJobs needs approval and a live subscription or trial', () => {
  assert.equal(canReceiveJobs({ verification: 'approved', subscription: 'trialing', trialEndsAt: future }), true);
  assert.equal(canReceiveJobs({ verification: 'approved', subscription: 'trialing', trialEndsAt: past }), false);
  assert.equal(canReceiveJobs({ verification: 'approved', subscription: 'active', trialEndsAt: null }), true);
  assert.equal(canReceiveJobs({ verification: 'pending', subscription: 'active', trialEndsAt: null }), false);
  assert.equal(canReceiveJobs({ verification: 'approved', subscription: 'pastDue', trialEndsAt: null }), false);
});

test('working hours are read in UK time', () => {
  // Wednesday 1 July 2026, 08:30 UTC is 09:30 in London (BST).
  const at = new Date(Date.UTC(2026, 6, 1, 8, 30));
  assert.equal(isWithinWorkingHours({ '3': { start: 9 * 60, end: 17 * 60 } }, at), true);
  assert.equal(isWithinWorkingHours({ '3': { start: 10 * 60, end: 17 * 60 } }, at), false);
  assert.equal(isWithinWorkingHours({ '3': null }, at), false);
  assert.equal(isWithinWorkingHours(null, at), true);
});

test('broadcast radius widens step by step and then stops', () => {
  assert.equal(nextRadiusKm(true, undefined), 8);
  assert.equal(nextRadiusKm(true, 8), 16);
  assert.equal(nextRadiusKm(true, 48), null);
  assert.equal(nextRadiusKm(false, undefined), 32);
  assert.equal(nextRadiusKm(false, 64), null);
});
