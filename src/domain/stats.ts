import { isFinishable } from './checkout';
import type { MatchState, PlayerIndex, VisitRecord } from './types';

export interface PlayerStats {
  /** 3-dart average = body / šipky × 3 (bust = 0 bodů, 3 šipky). */
  average: number | null;
  /** Průměr prvních 9 šipek každého legu. */
  first9Average: number | null;
  /** Průměr v aktuálním legu. */
  legAverage: number | null;
  points: number;
  darts: number;
  visits: number;
  highestVisit: number;
  count180: number;
  /** 140–179 */
  count140: number;
  /** 100–139 */
  count100: number;
  busts: number;
  checkouts: number;
  /** Návštěvy začínající na zavíratelném skóre (≤170, ne bogey). */
  checkoutChances: number;
  /** checkouts / checkoutChances v % */
  checkoutPercent: number | null;
  highestCheckout: number;
  legsWon: number;
  /** Nejlepší (nejkratší) vyhraný leg v šipkách. */
  bestLegDarts: number | null;
}

const avg = (points: number, darts: number): number | null =>
  darts > 0 ? (points / darts) * 3 : null;

export function playerVisits(state: MatchState, player: PlayerIndex): VisitRecord[] {
  return state.legs.flatMap((l) => l.visits.filter((v) => v.player === player));
}

export function computePlayerStats(state: MatchState, player: PlayerIndex): PlayerStats {
  let points = 0;
  let darts = 0;
  let f9Points = 0;
  let f9Darts = 0;
  let highestVisit = 0;
  let count180 = 0;
  let count140 = 0;
  let count100 = 0;
  let busts = 0;
  let checkouts = 0;
  let chances = 0;
  let highestCheckout = 0;
  let visits = 0;
  let bestLegDarts: number | null = null;

  for (const leg of state.legs) {
    let legVisitNo = 0;
    let legDarts = 0;
    for (const v of leg.visits) {
      if (v.player !== player) continue;
      visits++;
      legVisitNo++;
      points += v.points;
      darts += v.darts;
      legDarts += v.darts;
      if (legVisitNo <= 3) {
        f9Points += v.points;
        f9Darts += v.darts;
      }
      highestVisit = Math.max(highestVisit, v.points);
      if (v.points === 180) count180++;
      else if (v.points >= 140) count140++;
      else if (v.points >= 100) count100++;
      if (v.outcome === 'bust') busts++;
      if (isFinishable(v.startRemaining)) chances++;
      if (v.outcome === 'checkout') {
        checkouts++;
        highestCheckout = Math.max(highestCheckout, v.points);
      }
    }
    if (leg.winner === player) bestLegDarts = bestLegDarts === null ? legDarts : Math.min(bestLegDarts, legDarts);
  }

  const leg = state.legs[state.legs.length - 1];
  const legVisits = leg.visits.filter((v) => v.player === player);
  const legPts = legVisits.reduce((s, v) => s + v.points, 0);
  const legD = legVisits.reduce((s, v) => s + v.darts, 0);

  return {
    average: avg(points, darts),
    first9Average: avg(f9Points, f9Darts),
    legAverage: avg(legPts, legD),
    points,
    darts,
    visits,
    highestVisit,
    count180,
    count140,
    count100,
    busts,
    checkouts,
    checkoutChances: chances,
    checkoutPercent: chances > 0 ? (checkouts / chances) * 100 : null,
    highestCheckout,
    legsWon: state.legsWonTotal[player],
    bestLegDarts,
  };
}

export function legsPlayed(state: MatchState): number {
  return state.legs.filter((l) => l.winner !== null).length;
}

export function formatAverage(n: number | null): string {
  return n === null ? '–' : n.toFixed(2);
}
