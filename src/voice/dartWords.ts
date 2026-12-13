import { BULL_SEGMENT, type Dart, type Multiplier } from '../domain/darts';
import { parseCzechNumberTokens } from './czechNumbers';

/**
 * Převod slov na jednotlivé šipky: "triple čtrnáct sedmnáct pět" → [T14, S17, S5].
 *
 * Každé číselné slovo = jedna šipka ("dvacet pět" = S20 + S5; 25 řekněte jako
 * "pětadvacet", "25" nebo "single bull"). Vrací null, pokud promluva obsahuje
 * cokoli, co se šipkami nesouvisí – nic se pak nezapíše.
 */

const TRIPLE = new Set(['t', 'triple', 'tripl', 'tripel', 'trippel', 'treble', 'trebl', 'trojita', 'trojitou', 'trojity', 'trojite', 'trojnasobek', 'trojnasobna', 'trojnasobnou']);
const DOUBLE = new Set(['d', 'double', 'dabl', 'dable', 'dubl', 'dvojita', 'dvojitou', 'dvojity', 'dvojite', 'dvojnasobek', 'dvojnasobna', 'dvojnasobnou']);
const SINGLE = new Set(['s', 'single', 'singl', 'jednoducha', 'jednoduchou']);
const BULL = new Set(['bull', 'bul', 'bulu', 'bullu', 'bulls', 'bullseye', 'bulseye', 'bullsey', 'byk', 'byka']);
const MISS = new Set(['vedle', 'mimo', 'nula', 'nic', 'netrefa']);
/** Spojky mezi šipkami, které ignorujeme. */
const JOINERS = new Set(['a', 'plus', 'pak', 'potom']);

/** Hovorové tvary: "čtrnáctka", "dvacítku", "trojka"… */
const COLLOQUIAL: Array<[string, number]> = [
  ['jednick', 1], ['dvojk', 2], ['trojk', 3], ['ctyrk', 4], ['petk', 5], ['sestk', 6], ['sedmick', 7],
  ['osmick', 8], ['devitk', 9], ['desitk', 10], ['jedenactk', 11], ['dvanactk', 12], ['trinactk', 13],
  ['ctrnactk', 14], ['patnactk', 15], ['sestnactk', 16], ['sedmnactk', 17], ['osmnactk', 18],
  ['devatenactk', 19], ['dvacitk', 20], ['dvacetk', 20],
];
const COLLOQUIAL_ENDINGS = new Set(['a', 'u', 'y', 'ou', 'e']);

export const isMultiplierWord = (w: string) => TRIPLE.has(w) || DOUBLE.has(w) || BULL.has(w) || /^[dt]\d{1,2}$/.test(w);

function numberWord(w: string): number | null {
  for (const [stem, n] of COLLOQUIAL) {
    if (w.startsWith(stem) && COLLOQUIAL_ENDINGS.has(w.slice(stem.length))) return n;
  }
  const n = parseCzechNumberTokens([w]);
  return n;
}

function make(multiplier: Multiplier, segment: number): Dart | null {
  if (segment === BULL_SEGMENT) return multiplier === 3 ? null : { segment, multiplier };
  if (segment === 0) return multiplier === 1 ? { segment: 0, multiplier: 1 } : null;
  if (segment < 1 || segment > 20) return null;
  return { segment, multiplier };
}

/** Max. 3 šipky; null = promluva není čistý popis šipek. */
export function parseDartTokens(tokens: string[]): Dart[] | null {
  const darts: Dart[] = [];
  let mult: Multiplier | null = null;

  for (const w of tokens) {
    if (JOINERS.has(w)) {
      if (mult !== null) return null;
      continue;
    }
    if (TRIPLE.has(w) || DOUBLE.has(w) || SINGLE.has(w)) {
      if (mult !== null) return null;
      mult = TRIPLE.has(w) ? 3 : DOUBLE.has(w) ? 2 : 1;
      continue;
    }
    let dart: Dart | null;
    const glued = /^([sdt])(\d{1,2})$/.exec(w);
    if (glued) {
      if (mult !== null) return null;
      dart = make(glued[1] === 't' ? 3 : glued[1] === 'd' ? 2 : 1, parseInt(glued[2], 10));
    } else if (BULL.has(w)) {
      // "bull" = bullseye (50), "single bull" = 25
      dart = mult === 3 ? null : make(mult === 1 ? 1 : 2, BULL_SEGMENT);
    } else if (MISS.has(w) && mult === null) {
      dart = { segment: 0, multiplier: 1 };
    } else {
      const n = numberWord(w);
      if (n === null) return null;
      dart = make(mult ?? 1, n);
    }
    if (!dart) return null;
    darts.push(dart);
    mult = null;
    if (darts.length > 3) return null;
  }
  if (mult !== null) return null; // "triple" bez čísla
  return darts;
}

export function dartsTotal(darts: readonly Dart[]): number {
  return darts.reduce((s, d) => s + d.segment * d.multiplier, 0);
}
