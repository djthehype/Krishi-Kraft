// Pure-function tests: no database, no network.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { COMMUNITY_POOL_PCT, TIERS, computeIncentives, tierFor } from '../src/services/incentives.js';
import { CO2_TONNES_PER_TONNE_STRAW, co2AvoidedTonnes, round } from '../src/services/impact.js';

const base = { tonnes: 0, revenue: 0, districtTonnes: 0, districtRevenue: 0, districtTarget: null };

describe('tiers', () => {
  test('thresholds are inclusive and ascending', () => {
    assert.equal(tierFor(0).tier.name, 'Starter');
    assert.equal(tierFor(9.99).tier.name, 'Starter');
    assert.equal(tierFor(10).tier.name, 'Bronze');
    assert.equal(tierFor(49.99).tier.name, 'Bronze');
    assert.equal(tierFor(50).tier.name, 'Silver');
    assert.equal(tierFor(100).tier.name, 'Gold');
    assert.equal(tierFor(5000).tier.name, 'Gold');
    const mins = TIERS.map((t) => t.minTonnes);
    assert.deepEqual(mins, [...mins].sort((a, b) => a - b));
  });

  test('the top tier has no next tier', () => {
    assert.equal(tierFor(150).next, null);
    assert.equal(tierFor(0).next.name, 'Bronze');
  });
});

describe('individual bonus', () => {
  test('bonus is the tier percentage of the farmer\'s own revenue', () => {
    const r = computeIncentives({ ...base, tonnes: 20, revenue: 36_000 }); // Bronze 2%
    assert.equal(r.tier, 'Bronze');
    assert.equal(r.bonus, 720);
    assert.equal(r.total, 36_720);
  });

  test('no sales means no bonus and the next tier is Bronze', () => {
    const r = computeIncentives(base);
    assert.equal(r.bonus, 0);
    assert.equal(r.total, 0);
    assert.deepEqual(r.nextTier, { name: 'Bronze', minTonnes: 10, bonusPct: 2, tonnesToGo: 10 });
  });

  test('tonnes to the next tier counts down', () => {
    const r = computeIncentives({ ...base, tonnes: 42.5, revenue: 80_000 });
    assert.equal(r.tier, 'Bronze');
    assert.equal(r.nextTier.name, 'Silver');
    assert.equal(r.nextTier.tonnesToGo, 7.5);
  });

  test('Gold farmer gets 8% and no next tier', () => {
    const r = computeIncentives({ ...base, tonnes: 120, revenue: 200_000 });
    assert.equal(r.bonus, 16_000);
    assert.equal(r.nextTier, null);
  });
});

describe('community profit share', () => {
  test('no pool until the district reaches its target', () => {
    const r = computeIncentives({ ...base, tonnes: 20, revenue: 36_000, districtTonnes: 99, districtRevenue: 180_000, districtTarget: 100 });
    assert.equal(r.community.reached, false);
    assert.equal(r.community.pool, 0);
    assert.equal(r.community.share, 0);
    assert.equal(r.community.progressPct, 99);
  });

  test('once reached, the pool is shared in proportion to tonnes sold', () => {
    const r = computeIncentives({ ...base, tonnes: 25, revenue: 45_000, districtTonnes: 100, districtRevenue: 200_000, districtTarget: 100 });
    assert.equal(r.community.reached, true);
    assert.equal(r.community.pool, (200_000 * COMMUNITY_POOL_PCT) / 100); // 2000
    assert.equal(r.community.share, 500); // 25 of 100 tonnes
  });

  test('shares of all farmers in a district add up to the pool', () => {
    const farmers = [{ t: 40, r: 70_000 }, { t: 35, r: 60_000 }, { t: 25, r: 45_000 }];
    const districtTonnes = 100;
    const districtRevenue = 175_000;
    const sum = farmers
      .map((f) => computeIncentives({ tonnes: f.t, revenue: f.r, districtTonnes, districtRevenue, districtTarget: 100 }).community.share)
      .reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1750) < 0.05, `shares summed to ${sum}`);
  });

  test('a district with no target never pays a community share', () => {
    const r = computeIncentives({ ...base, tonnes: 10, revenue: 18_000, districtTonnes: 1000, districtRevenue: 1_800_000, districtTarget: null });
    assert.equal(r.community.target, null);
    assert.equal(r.community.reached, false);
    assert.equal(r.community.progressPct, null);
  });

  test('progress is capped at 100%', () => {
    const r = computeIncentives({ ...base, districtTonnes: 300, districtRevenue: 1, districtTarget: 100 });
    assert.equal(r.community.progressPct, 100);
  });
});

describe('input checks and impact maths', () => {
  test('negative or non-numeric inputs are rejected', () => {
    assert.throws(() => computeIncentives({ ...base, tonnes: -1 }), RangeError);
    assert.throws(() => computeIncentives({ ...base, revenue: Number.NaN }), RangeError);
    assert.throws(() => computeIncentives({ ...base, districtTonnes: '5' }), RangeError);
  });

  test('money is rounded to 2 decimals', () => {
    assert.equal(round(0.1 + 0.2), 0.3);
    const r = computeIncentives({ ...base, tonnes: 10, revenue: 1234.567 });
    assert.equal(r.bonus, 24.69);
  });

  test('CO2 avoided scales linearly with the documented factor', () => {
    assert.equal(co2AvoidedTonnes(0), 0);
    assert.equal(co2AvoidedTonnes(100), round(100 * CO2_TONNES_PER_TONNE_STRAW));
    assert.equal(co2AvoidedTonnes(10) * 10, co2AvoidedTonnes(100));
  });
});
