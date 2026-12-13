import { describe, expect, it } from 'vitest';
import {
  bestCheckout,
  bogeyNumbers,
  enumerateCheckouts,
  formatRoute,
  isFinishable,
  minDartsToFinish,
  setupAdvice,
} from './checkout';
import { dartScore, isDouble } from './darts';
import { impossibleVisitScores, isPossibleVisitScore } from './scoring';

const best = (n: number, d = 3) => {
  const r = bestCheckout(n, d);
  return r ? formatRoute(r) : null;
};

describe('profesionální checkouty (zadání)', () => {
  it.each([
    [170, 'T20 T20 Bull'],
    [167, 'T20 T19 Bull'],
    [160, 'T20 T20 D20'],
    [121, 'T20 T11 D14'],
    [100, 'T20 D20'],
  ])('%i = %s', (n, route) => expect(best(n)).toBe(route));

  it.each([
    [40, 'D20'],
    [32, 'D16'],
    [50, 'Bull'],
    [36, 'D18'],
    [41, 'S9 D16'],
    [60, 'S20 D20'],
    [64, 'T16 D8'],
    [81, 'T19 D12'],
    [84, 'T20 D12'],
    [96, 'T20 D18'],
    [110, 'T20 Bull'],
    [136, 'T20 T20 D8'],
    [141, 'T20 T19 D12'],
    [164, 'T19 T19 Bull'],
  ])('běžná cesta %i = %s', (n, route) => expect(best(n)).toBe(route));
});

describe('vlastnosti algoritmu', () => {
  it('bogey čísla jsou přesně 159,162,163,165,166,168,169', () => {
    expect(bogeyNumbers()).toEqual([159, 162, 163, 165, 166, 168, 169]);
  });

  it('pro každé zavíratelné skóre 2–170 existuje legální cesta', () => {
    for (let n = 2; n <= 170; n++) {
      const route = bestCheckout(n);
      if (!isFinishable(n)) {
        expect(route).toBeNull();
        continue;
      }
      expect(route, `${n}`).not.toBeNull();
      expect(route!.reduce((s, d) => s + dartScore(d), 0)).toBe(n);
      expect(isDouble(route![route!.length - 1])).toBe(true);
      expect(route!.length).toBeLessThanOrEqual(3);
    }
  });

  it('nic nad 170 ani pod 2 nejde zavřít', () => {
    expect(bestCheckout(171)).toBeNull();
    expect(bestCheckout(1)).toBeNull();
    expect(bestCheckout(0)).toBeNull();
  });

  it('respektuje počet šipek v ruce', () => {
    expect(best(100, 1)).toBeNull();
    expect(best(40, 1)).toBe('D20');
    expect(best(170, 2)).toBeNull();
    for (let n = 2; n <= 170; n++) {
      for (const d of [1, 2]) {
        const r = bestCheckout(n, d);
        if (r) expect(r.length).toBeLessThanOrEqual(d);
      }
    }
  });

  it('minimální počet šipek', () => {
    expect(minDartsToFinish(40)).toBe(1);
    expect(minDartsToFinish(50)).toBe(1);
    expect(minDartsToFinish(41)).toBe(2);
    expect(minDartsToFinish(110)).toBe(2);
    expect(minDartsToFinish(111)).toBe(3);
    expect(minDartsToFinish(170)).toBe(3);
    expect(minDartsToFinish(169)).toBeNull();
    expect(minDartsToFinish(1)).toBeNull();
  });

  it('enumerace obsahuje jen legální cesty', () => {
    for (const r of enumerateCheckouts(121)) {
      expect(r.reduce((s, d) => s + dartScore(d), 0)).toBe(121);
      expect(isDouble(r[r.length - 1])).toBe(true);
    }
  });
});

describe('nahrávka, když nelze zavřít', () => {
  it.each([169, 168, 166, 165, 163, 162, 159, 171, 180, 200, 250, 300])('%i má legální nahrávku', (n) => {
    const a = setupAdvice(n)!;
    expect(a).not.toBeNull();
    expect(a.darts).toHaveLength(3);
    expect(n - a.darts.reduce((s, d) => s + dartScore(d), 0)).toBe(a.leave);
    expect(isFinishable(a.leave)).toBe(true);
  });

  it('pro zavíratelná a vysoká skóre nic nenavrhuje', () => {
    expect(setupAdvice(100)).toBeNull();
    expect(setupAdvice(501)).toBeNull();
  });
});

describe('platné součty návštěvy', () => {
  it('nemožné součty 0–180', () => {
    expect(impossibleVisitScores()).toEqual([163, 166, 169, 172, 173, 175, 176, 178, 179]);
    expect(isPossibleVisitScore(180)).toBe(true);
    expect(isPossibleVisitScore(0)).toBe(true);
    expect(isPossibleVisitScore(181)).toBe(false);
  });
});
