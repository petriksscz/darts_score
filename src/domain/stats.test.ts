import { describe, expect, it } from 'vitest';
import { replay } from './match';
import { computePlayerStats } from './stats';
import { CO, cfg, play } from './testUtils';

describe('statistiky', () => {
  it('3-dart average, high scores, checkout', () => {
    // A: 180, 140, 100, 81 → 0 (zavře 81 dvěma šipkami)
    const { state } = play(cfg(), [180, 60, 140, 60, 100, 60, CO(2)]);
    // A zbývá 501-180-140-100 = 81 → T19 D12 (2 šipky)
    const a = computePlayerStats(state, 0);
    expect(a.points).toBe(501);
    expect(a.darts).toBe(11);
    expect(a.average).toBeCloseTo((501 / 11) * 3, 10);
    expect(a.first9Average).toBeCloseTo(140, 10);
    expect(a.count180).toBe(1);
    expect(a.count140).toBe(1);
    expect(a.count100).toBe(1);
    expect(a.highestVisit).toBe(180);
    expect(a.checkouts).toBe(1);
    expect(a.checkoutChances).toBe(1);
    expect(a.checkoutPercent).toBe(100);
    expect(a.highestCheckout).toBe(81);
    expect(a.bestLegDarts).toBe(11);
    const b = computePlayerStats(state, 1);
    expect(b.average).toBeCloseTo(60, 10);
    expect(b.legsWon).toBe(0);
  });

  it('bust se počítá jako 3 šipky a 0 bodů, šance na zavření se eviduje', () => {
    const { state } = play(cfg(), [180, 0, 180, 0, 100, 0, 60]); // A: 41 → 60 bust
    const a = computePlayerStats(state, 0);
    expect(a.busts).toBe(1);
    expect(a.darts).toBe(12);
    expect(a.points).toBe(460);
    // Šance: návštěva ze 141 i ze 41 (obě zavíratelná), žádné zavření.
    expect(a.checkoutChances).toBe(2);
    expect(a.checkoutPercent).toBe(0);
  });

  it('undo nezanechá stopu ve statistikách', () => {
    const c = cfg();
    const full = play(c, [180, 0, 100]);
    const undone = replay(c, full.events.slice(0, -1));
    const direct = play(c, [180, 0]).state;
    expect(computePlayerStats(undone, 0)).toEqual(computePlayerStats(direct, 0));
  });
});
