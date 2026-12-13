import { MAX_VISIT } from './darts';
import { isFinishable, minDartsToFinish } from './checkout';
import { isPossibleVisitScore } from './scoring';
import {
  type LegState,
  type MatchConfig,
  type MatchState,
  type PlayerIndex,
  type ValidationResult,
  type VisitEvent,
  type VisitInput,
  other,
} from './types';

/**
 * Herní engine 501 Double Out.
 *
 * Princip: stav zápasu = replay(config, events). Engine je čistý (bez side-effectů),
 * proto je deterministický, snadno testovatelný a "zpět" nemůže poškodit statistiky.
 */

/** Kdo začíná daný leg (střídání dle PDC). */
export function legStarter(
  config: MatchConfig,
  setIndex: number,
  legInSet: number,
  legIndex: number,
): PlayerIndex {
  const flip = (p: PlayerIndex, n: number): PlayerIndex => (n % 2 === 0 ? p : other(p));
  if (config.format.kind === 'legs') return flip(config.firstThrower, legIndex);
  // V setech: začátek setu se střídá po setech, uvnitř setu se střídají legy.
  const setStarter = flip(config.firstThrower, setIndex);
  return flip(setStarter, legInSet);
}

function newLeg(config: MatchConfig, index: number, setIndex: number, legInSet: number): LegState {
  return {
    index,
    setIndex,
    legInSet,
    starter: legStarter(config, setIndex, legInSet, index),
    visits: [],
    remaining: [config.startScore, config.startScore],
    winner: null,
  };
}

export function initialState(config: MatchConfig): MatchState {
  const leg = newLeg(config, 0, 0, 0);
  return {
    config,
    legs: [leg],
    currentPlayer: leg.starter,
    setsWon: [0, 0],
    legsWonInSet: [0, 0],
    legsWonTotal: [0, 0],
    winner: null,
  };
}

export function currentLeg(state: MatchState): LegState {
  return state.legs[state.legs.length - 1];
}

/** Zbývající skóre hráče na tahu. */
export function currentRemaining(state: MatchState): number | null {
  if (state.currentPlayer === null) return null;
  return currentLeg(state).remaining[state.currentPlayer];
}

/**
 * Validace vstupu proti aktuálnímu stavu – NIKDY nemění stav.
 * Vrací buď hotovou událost, nebo chybu (skóre se pak nemění).
 */
export function validateVisit(state: MatchState, input: VisitInput): ValidationResult {
  const player = state.currentPlayer;
  if (state.winner !== null || player === null) return { ok: false, error: 'MATCH_OVER' };
  const remaining = currentLeg(state).remaining[player];

  switch (input.kind) {
    case 'score': {
      const pts = input.points;
      if (!Number.isInteger(pts)) return { ok: false, error: 'INVALID_NUMBER' };
      if (pts < 0 || pts > MAX_VISIT) return { ok: false, error: 'OUT_OF_RANGE' };
      if (!isPossibleVisitScore(pts)) return { ok: false, error: 'IMPOSSIBLE_SCORE' };

      // Přehození, zůstatek 1 → bust.
      if (pts > remaining || remaining - pts === 1) {
        return { ok: true, event: { player, outcome: 'bust', declared: pts, points: 0, darts: 3 } };
      }
      if (pts === remaining) {
        // Přesně na nulu: legální jen pokud skóre jde zavřít (double/Bull) – musí potvrdit uživatel.
        if (isFinishable(remaining)) return { ok: false, error: 'CHECKOUT_NEEDS_CONFIRMATION' };
        return { ok: true, event: { player, outcome: 'bust', declared: pts, points: 0, darts: 3 } };
      }
      return { ok: true, event: { player, outcome: 'scored', declared: pts, points: pts, darts: 3 } };
    }

    case 'bust': {
      const declared = input.declared ?? 0;
      if (!Number.isInteger(declared) || declared < 0 || declared > MAX_VISIT)
        return { ok: false, error: 'INVALID_NUMBER' };
      return { ok: true, event: { player, outcome: 'bust', declared, points: 0, darts: 3 } };
    }

    case 'checkout': {
      const { darts } = input;
      if (!Number.isInteger(darts) || darts < 1 || darts > 3) return { ok: false, error: 'INVALID_DARTS' };
      const min = minDartsToFinish(remaining);
      if (min === null) return { ok: false, error: 'NOT_FINISHABLE' };
      if (darts < min) return { ok: false, error: 'INVALID_DARTS' };
      return {
        ok: true,
        event: { player, outcome: 'checkout', declared: remaining, points: remaining, darts },
      };
    }
  }
}

/**
 * Aplikuje JIŽ validovanou událost na stav (mutuje kopii vytvořenou v replay).
 * Exportováno jen pro replay; zvenku používejte `replay` / `applyEvent`.
 */
function applyInPlace(s: {
  config: MatchConfig;
  legs: LegState[];
  currentPlayer: PlayerIndex | null;
  setsWon: [number, number];
  legsWonInSet: [number, number];
  legsWonTotal: [number, number];
  winner: PlayerIndex | null;
}, e: VisitEvent): void {
  if (s.winner !== null || s.currentPlayer === null) throw new Error('Událost po konci zápasu');
  if (e.player !== s.currentPlayer) throw new Error('Událost hráče, který není na tahu');

  const leg = s.legs[s.legs.length - 1];
  const start = leg.remaining[e.player];
  const end = start - e.points;
  if (end < 0 || end === 1) throw new Error('Nekonzistentní událost (záporné skóre)');
  if (e.outcome === 'checkout' && end !== 0) throw new Error('Checkout nekončí na nule');
  if (e.outcome !== 'checkout' && end === 0) throw new Error('Nula bez checkoutu');

  leg.remaining[e.player] = end;
  leg.visits.push({ ...e, legIndex: leg.index, startRemaining: start, endRemaining: end });

  if (e.outcome !== 'checkout') {
    s.currentPlayer = other(e.player);
    return;
  }

  // Leg vyhrán.
  const w = e.player;
  leg.winner = w;
  s.legsWonTotal[w]++;
  s.legsWonInSet[w]++;
  const f = s.config.format;

  let nextSet = leg.setIndex;
  let nextLegInSet = leg.legInSet + 1;

  if (f.kind === 'legs') {
    if (s.legsWonTotal[w] >= f.legsToWin) {
      s.winner = w;
      s.currentPlayer = null;
      return;
    }
  } else if (s.legsWonInSet[w] >= f.legsToWinSet) {
    s.setsWon[w]++;
    s.legsWonInSet = [0, 0];
    if (s.setsWon[w] >= f.setsToWin) {
      s.winner = w;
      s.currentPlayer = null;
      return;
    }
    nextSet = leg.setIndex + 1;
    nextLegInSet = 0;
  }

  const next = newLeg(s.config, leg.index + 1, nextSet, nextLegInSet);
  s.legs.push(next);
  s.currentPlayer = next.starter;
}

/** Deterministicky přepočítá celý stav zápasu z neměnného seznamu událostí. */
export function replay(config: MatchConfig, events: readonly VisitEvent[]): MatchState {
  const init = initialState(config);
  const s = {
    config,
    legs: init.legs.map((l) => ({ ...l, visits: [...l.visits], remaining: [...l.remaining] as [number, number] })),
    currentPlayer: init.currentPlayer,
    setsWon: [0, 0] as [number, number],
    legsWonInSet: [0, 0] as [number, number],
    legsWonTotal: [0, 0] as [number, number],
    winner: init.winner,
  };
  for (const e of events) applyInPlace(s, e);
  return s;
}

/** Popis chyby pro uživatele. */
export function describeError(err: string): string {
  switch (err) {
    case 'MATCH_OVER':
      return 'Zápas je již ukončen.';
    case 'INVALID_NUMBER':
      return 'Neplatné číslo.';
    case 'OUT_OF_RANGE':
      return 'Nához musí být 0–180.';
    case 'IMPOSSIBLE_SCORE':
      return 'Tento součet nelze třemi šipkami hodit.';
    case 'CHECKOUT_NEEDS_CONFIRMATION':
      return 'Potvrďte zavření legu.';
    case 'NOT_FINISHABLE':
      return 'Z tohoto skóre nelze leg legálně zavřít.';
    case 'INVALID_DARTS':
      return 'Tímto počtem šipek nelze zavřít.';
    default:
      return 'Neznámá chyba.';
  }
}
