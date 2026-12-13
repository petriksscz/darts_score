import { ALL_DARTS, MAX_VISIT, dartScore } from './darts';

/**
 * Množina součtů, kterých lze dosáhnout 0–3 šipkami (netrefa = 0 bodů).
 * Počítáno algoritmicky – nepoužívá žádný ručně psaný seznam.
 */
function computeReachableVisitTotals(): Set<number> {
  const singleValues = new Set<number>([0, ...ALL_DARTS.map(dartScore)]);
  const totals = new Set<number>();
  for (const a of singleValues)
    for (const b of singleValues)
      for (const c of singleValues) totals.add(a + b + c);
  return totals;
}

const REACHABLE = computeReachableVisitTotals();

/** Je tento součet jedné návštěvy (3 šipky) fyzicky možný? (např. 179, 163 nejsou) */
export function isPossibleVisitScore(points: number): boolean {
  return Number.isInteger(points) && points >= 0 && points <= MAX_VISIT && REACHABLE.has(points);
}

/** Seznam nemožných součtů 0–180 (pro nápovědu v UI a testy). */
export function impossibleVisitScores(): number[] {
  const out: number[] = [];
  for (let i = 0; i <= MAX_VISIT; i++) if (!REACHABLE.has(i)) out.push(i);
  return out;
}
