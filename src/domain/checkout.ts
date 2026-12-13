import {
  ALL_DARTS,
  BULL_SEGMENT,
  FINISHING_DARTS,
  MAX_CHECKOUT,
  type Dart,
  dartLabel,
  dartScore,
} from './darts';

/**
 * Algoritmický checkout systém pro 501 Double Out.
 *
 * 1) Vygenerují se VŠECHNY legální cesty o 1–3 šipkách (poslední šipka double/Bull).
 * 2) Každá cesta se ohodnotí "profesionální" cenovou funkcí:
 *    - preference zakončovacího double (D16/D20/D18/D12/... jak se hraje na PDC),
 *    - preference nahrávacích polí (T20 > T19 > T18/T17 > ..., single pole jsou snadná),
 *    - penalizace za každou šipku navíc,
 *    - "robustnost": když hráč místo trebla trefí jen single, zbývá mu stále zavření
 *      se zbývajícími šipkami? Pokud ne, cesta se penalizuje (proto 121 = T20 T11 D14).
 * 3) Vybere se cesta s nejnižší cenou.
 *
 * Žádná tabulka natvrdo – pokrývá všechny hodnoty 2–170 a libovolný počet šipek v ruce.
 */

export type CheckoutRoute = readonly Dart[];

/** Preference zakončovacích doublů (nižší = lepší). */
const DOUBLE_COST: Record<number, number> = {
  16: 0,
  20: 0.05,
  18: 0.6,
  12: 0.8,
  10: 0.9,
  8: 1.0,
  14: 1.3,
  4: 1.6,
  6: 1.8,
  2: 2.2,
  19: 2.4,
  17: 2.4,
  15: 2.5,
  [BULL_SEGMENT]: 2.5,
  13: 2.6,
  11: 2.6,
  9: 2.8,
  7: 2.9,
  5: 3.0,
  3: 3.2,
  1: 4.0,
};

/** Preference treblů jako nahrávky. */
const TREBLE_COST: Record<number, number> = {
  20: 0,
  19: 0.3,
  18: 0.8,
  17: 0.8,
  16: 1.0,
  15: 1.2,
  14: 1.5,
  13: 1.5,
  12: 1.5,
  11: 1.5,
  10: 1.5,
};

const EXTRA_DART_PENALTY = 2;
const NOT_ROBUST_PENALTY = 1;

function setupDartCost(d: Dart): number {
  if (d.segment === BULL_SEGMENT) return d.multiplier === 2 ? 3 : 2.5;
  if (d.multiplier === 3) return TREBLE_COST[d.segment] ?? 2.5;
  if (d.multiplier === 2) return 5; // double jako nahrávka – úzké pole, nechceme
  return d.segment <= 5 ? 1.5 : 1; // single – velké pole, snadné
}

function finishDartCost(d: Dart): number {
  return DOUBLE_COST[d.segment] ?? 3;
}

// ---------------------------------------------------------------------------
// Enumerace všech legálních cest
// ---------------------------------------------------------------------------

/** Všechny legální checkout cesty pro dané skóre s nejvýše `maxDarts` šipkami. */
export function enumerateCheckouts(remaining: number, maxDarts = 3): CheckoutRoute[] {
  const routes: CheckoutRoute[] = [];
  if (!Number.isInteger(remaining) || remaining < 2 || maxDarts < 1) return routes;

  for (const fin of FINISHING_DARTS) {
    const f = dartScore(fin);
    if (f === remaining) routes.push([fin]);
  }
  if (maxDarts >= 2) {
    for (const a of ALL_DARTS) {
      const restA = remaining - dartScore(a);
      if (restA < 2) continue;
      for (const fin of FINISHING_DARTS) if (dartScore(fin) === restA) routes.push([a, fin]);
    }
  }
  if (maxDarts >= 3) {
    for (const a of ALL_DARTS) {
      const restA = remaining - dartScore(a);
      if (restA < 3) continue;
      for (const b of ALL_DARTS) {
        const restB = restA - dartScore(b);
        if (restB < 2) continue;
        for (const fin of FINISHING_DARTS) if (dartScore(fin) === restB) routes.push([a, b, fin]);
      }
    }
  }
  return routes;
}

// ---------------------------------------------------------------------------
// Rychlá tabulka: lze zavřít X šipkami?
// ---------------------------------------------------------------------------

/** minDarts[n] = nejmenší počet šipek potřebný k zavření n (0 = nelze do 3 šipek). */
const MIN_DARTS: number[] = (() => {
  const table = new Array<number>(MAX_CHECKOUT + 1).fill(0);
  for (let n = 2; n <= MAX_CHECKOUT; n++) {
    for (let d = 1; d <= 3; d++) {
      if (hasRoute(n, d)) {
        table[n] = d;
        break;
      }
    }
  }
  return table;
})();

function hasRoute(n: number, darts: number): boolean {
  if (n < 2) return false;
  const isFinish = (x: number) => (x >= 2 && x <= 40 && x % 2 === 0) || x === 50;
  if (isFinish(n)) return true;
  if (darts < 2) return false;
  for (const a of ALL_DARTS) {
    const r = n - dartScore(a);
    if (isFinish(r)) return true;
    if (darts >= 3 && r >= 2) {
      for (const b of ALL_DARTS) if (isFinish(r - dartScore(b))) return true;
    }
  }
  return false;
}

/** Nejmenší počet šipek, kterými lze `remaining` zavřít (null = nelze do 3 šipek). */
export function minDartsToFinish(remaining: number): number | null {
  if (!Number.isInteger(remaining) || remaining < 2 || remaining > MAX_CHECKOUT) return null;
  return MIN_DARTS[remaining] || null;
}

/** Lze skóre legálně zavřít s `darts` šipkami (výchozí 3)? */
export function isFinishable(remaining: number, darts = 3): boolean {
  const min = minDartsToFinish(remaining);
  return min !== null && min <= darts;
}

/** Skóre ≤170, která nelze zavřít třemi šipkami ("bogey numbers"). */
export function bogeyNumbers(): number[] {
  const out: number[] = [];
  for (let n = 2; n <= MAX_CHECKOUT; n++) if (!isFinishable(n)) out.push(n);
  return out;
}

// ---------------------------------------------------------------------------
// Hodnocení cest
// ---------------------------------------------------------------------------

/**
 * Cena cesty – nižší je lepší.
 * `dartsInHand` = kolik šipek má hráč k dispozici (pro výpočet robustnosti).
 */
export function routeCost(route: CheckoutRoute, dartsInHand = route.length): number {
  let cost = (route.length - 1) * EXTRA_DART_PENALTY;
  let remaining = route.reduce((s, d) => s + dartScore(d), 0);

  route.forEach((dart, i) => {
    const isLast = i === route.length - 1;
    if (isLast) {
      cost += finishDartCost(dart);
      return;
    }
    cost += setupDartCost(dart);
    // Robustnost: míří-li hráč na treble a trefí jen single, má ještě zavření?
    if (dart.multiplier === 3) {
      const afterSingle = remaining - dart.segment;
      const dartsLeft = Math.max(dartsInHand, route.length) - i - 1;
      if (!isFinishable(afterSingle, dartsLeft)) cost += NOT_ROBUST_PENALTY;
    }
    remaining -= dartScore(dart);
  });
  // Hráči házejí nejdřív "lepší" nahrávku (T20 před T13 apod.).
  if (route.length === 3 && setupDartCost(route[0]) > setupDartCost(route[1])) cost += 0.05;
  return cost;
}

const bestCache = new Map<string, CheckoutRoute | null>();

/**
 * Doporučená checkout cesta pro `remaining` s `dartsInHand` šipkami.
 * Vrací null, pokud zavřít nelze.
 */
export function bestCheckout(remaining: number, dartsInHand = 3): CheckoutRoute | null {
  const key = `${remaining}/${dartsInHand}`;
  const cached = bestCache.get(key);
  if (cached !== undefined) return cached;

  let best: CheckoutRoute | null = null;
  let bestCost = Infinity;
  if (isFinishable(remaining, dartsInHand)) {
    for (const route of enumerateCheckouts(remaining, dartsInHand)) {
      const c = routeCost(route, dartsInHand);
      if (c < bestCost - 1e-9) {
        best = route;
        bestCost = c;
      }
    }
  }
  bestCache.set(key, best);
  return best;
}

// ---------------------------------------------------------------------------
// Strategie, když nelze zavřít na 3 šipky
// ---------------------------------------------------------------------------

export interface SetupAdvice {
  /** Šipky, které doporučujeme hodit v této návštěvě. */
  readonly darts: readonly Dart[];
  /** Co po nich zbude. */
  readonly leave: number;
  /** Doporučené zavření v příští návštěvě. */
  readonly nextCheckout: CheckoutRoute;
}

/** Kandidáti na nahrávku – rozumná pole, která hráči reálně volí. */
const SETUP_CANDIDATES: readonly Dart[] = ALL_DARTS.filter(
  (d) =>
    d.multiplier === 1 ||
    (d.multiplier === 3 && d.segment >= 10) ||
    (d.segment === BULL_SEGMENT && d.multiplier === 2),
);

/** Hodnota "nechávky" – jak dobré je skóre pro příští návštěvu. */
function leaveCost(leave: number): number {
  const route = bestCheckout(leave, 3);
  if (!route) return Infinity;
  return routeCost(route);
}

const adviceCache = new Map<number, SetupAdvice | null>();

/**
 * Pro skóre, které nejde zavřít touto návštěvou (>170 nebo bogey číslo),
 * navrhne 3 nahrávací šipky tak, aby zbylo co nejlepší zavření.
 * Pro vysoká skóre (nedosažitelný checkout příští kolo) vrací null.
 */
export function setupAdvice(remaining: number): SetupAdvice | null {
  if (adviceCache.has(remaining)) return adviceCache.get(remaining)!;
  let best: SetupAdvice | null = null;
  if (remaining > 2 && !isFinishable(remaining) && remaining <= MAX_CHECKOUT + 180) {
    let bestCost = Infinity;
    const c = SETUP_CANDIDATES;
    for (let i = 0; i < c.length; i++) {
      for (let j = i; j < c.length; j++) {
        for (let k = j; k < c.length; k++) {
          const darts = [c[i], c[j], c[k]];
          const leave = remaining - darts.reduce((s, d) => s + dartScore(d), 0);
          if (leave < 2 || leave > MAX_CHECKOUT) continue;
          const lc = leaveCost(leave);
          if (!Number.isFinite(lc)) continue;
          const cost = lc + darts.reduce((s, d) => s + setupDartCost(d), 0) * 0.5;
          if (cost < bestCost - 1e-9) {
            bestCost = cost;
            best = {
              darts: sortSetup(darts),
              leave,
              nextCheckout: bestCheckout(leave, 3)!,
            };
          }
        }
      }
    }
  }
  adviceCache.set(remaining, best);
  return best;
}

/** Seřadí nahrávací šipky tak, jak by je hráč házel (nejvyšší treble první). */
function sortSetup(darts: Dart[]): Dart[] {
  return [...darts].sort((a, b) => dartScore(b) - dartScore(a));
}

export function formatRoute(route: readonly Dart[]): string {
  return route.map(dartLabel).join(' ');
}
