import type { MatchFormat } from './types';

/** "Best of N" → kolik je potřeba vyhrát. */
export const firstTo = (bestOf: number): number => Math.floor(bestOf / 2) + 1;

export function bestOfLegs(n: number): MatchFormat {
  return { kind: 'legs', legsToWin: firstTo(n) };
}

export function bestOfSets(sets: number, legsPerSet = 5): MatchFormat {
  return { kind: 'sets', setsToWin: firstTo(sets), legsToWinSet: firstTo(legsPerSet) };
}

export function describeFormat(f: MatchFormat): string {
  if (f.kind === 'legs') return `Best of ${f.legsToWin * 2 - 1} legs`;
  return `Best of ${f.setsToWin * 2 - 1} sets (sety na ${f.legsToWinSet} legy)`;
}

export function validateFormat(f: MatchFormat): string | null {
  const ok = (n: number) => Number.isInteger(n) && n >= 1 && n <= 50;
  if (f.kind === 'legs') return ok(f.legsToWin) ? null : 'Neplatný počet legů';
  if (!ok(f.setsToWin)) return 'Neplatný počet setů';
  if (!ok(f.legsToWinSet)) return 'Neplatný počet legů v setu';
  return null;
}
