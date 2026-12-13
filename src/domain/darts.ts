/**
 * Model jednotlivých polí terče. Čistá data, žádná závislost na UI.
 */
export type Multiplier = 1 | 2 | 3;

export interface Dart {
  /** 1–20, nebo 25 pro bull (S25 = outer bull, D25 = Bull/bullseye) */
  readonly segment: number;
  readonly multiplier: Multiplier;
}

export const BULL_SEGMENT = 25;

export function dartScore(d: Dart): number {
  return d.segment * d.multiplier;
}

/** Double pole nebo Bull (D25) – jediné legální zakončení v Double Out. */
export function isDouble(d: Dart): boolean {
  return d.multiplier === 2;
}

/** Označení šipky: S20, D16, T19, 25 (outer bull), Bull. */
export function dartLabel(d: Dart): string {
  if (d.segment === BULL_SEGMENT) return d.multiplier === 2 ? 'Bull' : '25';
  const prefix = d.multiplier === 1 ? 'S' : d.multiplier === 2 ? 'D' : 'T';
  return `${prefix}${d.segment}`;
}

function build(): Dart[] {
  const darts: Dart[] = [];
  for (let s = 1; s <= 20; s++) {
    darts.push({ segment: s, multiplier: 1 });
    darts.push({ segment: s, multiplier: 2 });
    darts.push({ segment: s, multiplier: 3 });
  }
  darts.push({ segment: BULL_SEGMENT, multiplier: 1 });
  darts.push({ segment: BULL_SEGMENT, multiplier: 2 });
  return darts;
}

/** Všech 62 bodovaných polí terče (bez netrefy). */
export const ALL_DARTS: readonly Dart[] = build();
export const FINISHING_DARTS: readonly Dart[] = ALL_DARTS.filter(isDouble);
export const SETUP_DARTS: readonly Dart[] = ALL_DARTS;

/** Maximální nához jedné návštěvy. */
export const MAX_VISIT = 180;
/** Nejvyšší možné zavření třemi šipkami (T20 T20 Bull). */
export const MAX_CHECKOUT = 170;
