import { replay, validateVisit } from './match';
import type { MatchConfig, MatchState, VisitEvent, VisitInput } from './types';

/** Pomocník pro testy: aplikuje sérii vstupů přes validaci (jako skutečná aplikace). */
export function play(config: MatchConfig, inputs: (VisitInput | number)[]): { state: MatchState; events: VisitEvent[] } {
  const events: VisitEvent[] = [];
  let state = replay(config, events);
  inputs.forEach((raw, i) => {
    const input: VisitInput = typeof raw === 'number' ? { kind: 'score', points: raw } : raw;
    const res = validateVisit(state, input);
    if (!res.ok) throw new Error(`Vstup #${i} (${JSON.stringify(input)}) odmítnut: ${res.error}`);
    events.push({ ...res.event, id: `e${i}`, at: i, source: 'manual' });
    state = replay(config, events);
  });
  return { state, events };
}

export const cfg = (over: Partial<MatchConfig> = {}): MatchConfig => ({
  players: ['A', 'B'],
  startScore: 501,
  format: { kind: 'legs', legsToWin: 2 },
  firstThrower: 0,
  ...over,
});

export const CO = (darts = 3): VisitInput => ({ kind: 'checkout', darts });

/** 9-darter pro hráče na tahu se soupeřem házejícím mezi tím `opp`. Vrací vstupy pro jeden leg vyhraný startujícím. */
export const nineDarterFor = (opp = 0): (VisitInput | number)[] => [180, opp, 180, opp, CO(3)];
