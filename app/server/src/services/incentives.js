// Incentive model (simulated: nothing here moves real money).
//
// 1. Individual targets. A farmer's cumulative tonnes sold this year unlock a tier, and the tier's
//    bonus is a percentage of that farmer's sales revenue.
// 2. Community profit share. Each district has a collection target. When the district reaches it, a
//    pool of COMMUNITY_POOL_PCT of the district's sales revenue is shared among its farmers in
//    proportion to the tonnes each one sold.
//
// Everything is a pure function of its inputs, so it is unit-tested without a database.

import { round } from './impact.js';

export const TIERS = [
  { name: 'Starter', minTonnes: 0, bonusPct: 0 },
  { name: 'Bronze', minTonnes: 10, bonusPct: 2 },
  { name: 'Silver', minTonnes: 50, bonusPct: 5 },
  { name: 'Gold', minTonnes: 100, bonusPct: 8 },
];

export const COMMUNITY_POOL_PCT = 1;

/** Highest tier whose threshold `tonnes` reaches, and the next one (or null at the top). */
export function tierFor(tonnes) {
  let index = 0;
  TIERS.forEach((t, i) => { if (tonnes >= t.minTonnes) index = i; });
  return { tier: TIERS[index], next: TIERS[index + 1] ?? null };
}

/**
 * @param {object} p
 * @param {number} p.tonnes           tonnes this farmer sold this year
 * @param {number} p.revenue          INR this farmer earned from those sales
 * @param {number} p.districtTonnes   tonnes sold by everyone in the farmer's district this year
 * @param {number} p.districtRevenue  INR of all sales in that district this year
 * @param {number|null} p.districtTarget  the district's collection target in tonnes (null = none set)
 */
export function computeIncentives({ tonnes, revenue, districtTonnes, districtRevenue, districtTarget }) {
  for (const [k, v] of Object.entries({ tonnes, revenue, districtTonnes, districtRevenue })) {
    if (!Number.isFinite(v) || v < 0) throw new RangeError(`${k} must be a non-negative number`);
  }
  const { tier, next } = tierFor(tonnes);
  const bonus = round((revenue * tier.bonusPct) / 100);

  const hasTarget = districtTarget != null && districtTarget > 0;
  const reached = hasTarget && districtTonnes >= districtTarget;
  const pool = reached ? round((districtRevenue * COMMUNITY_POOL_PCT) / 100) : 0;
  const share = reached && districtTonnes > 0 ? round(pool * (tonnes / districtTonnes)) : 0;

  return {
    tonnes: round(tonnes),
    revenue: round(revenue),
    tier: tier.name,
    bonusPct: tier.bonusPct,
    bonus,
    nextTier: next && { name: next.name, minTonnes: next.minTonnes, bonusPct: next.bonusPct, tonnesToGo: round(next.minTonnes - tonnes) },
    community: {
      target: hasTarget ? districtTarget : null,
      districtTonnes: round(districtTonnes),
      progressPct: hasTarget ? round(Math.min(100, (districtTonnes / districtTarget) * 100), 1) : null,
      reached,
      poolPct: COMMUNITY_POOL_PCT,
      pool,
      share,
    },
    total: round(revenue + bonus + share),
  };
}
