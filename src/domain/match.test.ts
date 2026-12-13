import { describe, expect, it } from 'vitest';
import { currentLeg, legStarter, replay, validateVisit } from './match';
import { bestOfLegs, bestOfSets, firstTo } from './format';
import { CO, cfg, nineDarterFor, play } from './testUtils';

describe('základní odečítání a střídání', () => {
  it('odečte skóre a přepne hráče', () => {
    const { state } = play(cfg(), [65]);
    expect(currentLeg(state).remaining).toEqual([436, 501]);
    expect(state.currentPlayer).toBe(1);
    const s2 = play(cfg(), [65, 100]).state;
    expect(currentLeg(s2).remaining).toEqual([436, 401]);
    expect(s2.currentPlayer).toBe(0);
  });

  it('0 je platný nához', () => {
    const { state } = play(cfg(), [0]);
    expect(currentLeg(state).remaining[0]).toBe(501);
    expect(state.currentPlayer).toBe(1);
  });

  it('odmítne nemožné součty a hodnoty mimo rozsah bez změny stavu', () => {
    const s = replay(cfg(), []);
    for (const p of [179, 178, 176, 175, 173, 172, 169, 166, 163])
      expect(validateVisit(s, { kind: 'score', points: p })).toEqual({ ok: false, error: 'IMPOSSIBLE_SCORE' });
    expect(validateVisit(s, { kind: 'score', points: 181 })).toEqual({ ok: false, error: 'OUT_OF_RANGE' });
    expect(validateVisit(s, { kind: 'score', points: -5 })).toEqual({ ok: false, error: 'OUT_OF_RANGE' });
    expect(validateVisit(s, { kind: 'score', points: 2.5 })).toEqual({ ok: false, error: 'INVALID_NUMBER' });
  });
});

describe('bust', () => {
  // A: 180,180 → 141; B nic.
  const base = [180, 0, 180, 0];

  it('přehození přes nulu = bust, skóre se vrací, tah končí', () => {
    const { state } = play(cfg(), [...base, 100, 0, 140]);
    // A 141 → 41 ; B 501 ; A hodí 140 > 41 → bust
    const leg = currentLeg(state);
    expect(leg.remaining[0]).toBe(41);
    const last = leg.visits[leg.visits.length - 1];
    expect(last.outcome).toBe('bust');
    expect(last.points).toBe(0);
    expect(last.declared).toBe(140);
    expect(state.currentPlayer).toBe(1);
  });

  it('skončení na 1 bodu = bust', () => {
    const { state } = play(cfg(), [...base, 100, 0, 40]); // 41 - 40 = 1
    expect(currentLeg(state).remaining[0]).toBe(41);
    expect(currentLeg(state).visits.at(-1)!.outcome).toBe('bust');
  });

  it('přesná nula z nezavíratelného skóre (např. 159) = bust', () => {
    // A: 180, 162 → 501-180-162 = 159
    const { state } = play(cfg(), [180, 0, 162, 0, 159]);
    expect(currentLeg(state).remaining[0]).toBe(159);
    expect(currentLeg(state).visits.at(-1)!.outcome).toBe('bust');
  });

  it('přesná nula ze zavíratelného skóre vyžaduje potvrzení checkoutu', () => {
    const { state } = play(cfg(), [...base, 100, 0]); // A má 41
    expect(validateVisit(state, { kind: 'score', points: 41 })).toEqual({
      ok: false,
      error: 'CHECKOUT_NEEDS_CONFIRMATION',
    });
  });

  it('explicitní bust (např. netrefil double)', () => {
    const { state } = play(cfg(), [...base, 100, 0, { kind: 'bust' }]);
    expect(currentLeg(state).remaining[0]).toBe(41);
    expect(state.currentPlayer).toBe(1);
  });
});

describe('checkout / double out', () => {
  it('zavření legu doublem', () => {
    const { state } = play(cfg(), [180, 0, 180, 0, CO(3)]); // 141 = T20 T19 D12
    expect(state.legs[0].winner).toBe(0);
    expect(state.legsWonTotal).toEqual([1, 0]);
    expect(state.legs).toHaveLength(2);
  });

  it('Bull (50) jako zakončení', () => {
    // A: 180,180,91 → 50
    const { state } = play(cfg(), [180, 0, 180, 0, 91, 0, CO(1)]);
    expect(state.legs[0].winner).toBe(0);
    expect(state.legs[0].visits.at(-1)!.points).toBe(50);
  });

  it('odmítne checkout z bogey čísla nebo > 170', () => {
    const s = replay(cfg(), []);
    expect(validateVisit(s, CO(3))).toEqual({ ok: false, error: 'NOT_FINISHABLE' });
    const { state } = play(cfg(), [180, 0, 162, 0]); // 159
    expect(validateVisit(state, CO(3))).toEqual({ ok: false, error: 'NOT_FINISHABLE' });
  });

  it('odmítne checkout s příliš málo šipkami (170 jen na 3)', () => {
    const { state } = play(cfg(), [180, 0, 151, 0]); // 501-331 = 170
    expect(currentLeg(state).remaining[0]).toBe(170);
    expect(validateVisit(state, CO(2))).toEqual({ ok: false, error: 'INVALID_DARTS' });
    expect(validateVisit(state, CO(3)).ok).toBe(true);
  });

  it('nelze zadat událost hráče mimo pořadí (replay to odhalí)', () => {
    const config = cfg();
    expect(() =>
      replay(config, [{ id: 'x', player: 1, outcome: 'scored', declared: 60, points: 60, darts: 3, source: 'manual', at: 0 }]),
    ).toThrow();
  });
});

describe('střídání začínajícího hráče', () => {
  it('v režimu legů se začínající hráč střídá každý leg', () => {
    const c = cfg({ format: bestOfLegs(7) });
    expect([0, 1, 2, 3].map((i) => legStarter(c, 0, i, i))).toEqual([0, 1, 0, 1]);
    // Po vyhraném prvním legu začíná B.
    const { state } = play(c, nineDarterFor());
    expect(state.currentPlayer).toBe(1);
    expect(currentLeg(state).starter).toBe(1);
  });

  it('v setech střídá začínající hráč set, uvnitř setu legy', () => {
    const c = cfg({ format: bestOfSets(5, 5) });
    expect(legStarter(c, 0, 0, 0)).toBe(0);
    expect(legStarter(c, 0, 1, 1)).toBe(1);
    expect(legStarter(c, 1, 0, 3)).toBe(1); // set 2 začíná B
    expect(legStarter(c, 1, 1, 4)).toBe(0);
    expect(legStarter(c, 2, 0, 7)).toBe(0);
  });

  it('respektuje volbu prvního hráče', () => {
    const { state } = play(cfg({ firstThrower: 1 }), [60]);
    expect(currentLeg(state).remaining).toEqual([501, 441]);
  });
});

describe('legy, sety a vítěz zápasu', () => {
  it('best of 3 legs: vítěz po 2 legech, další vstupy odmítnuty', () => {
    const c = cfg({ format: bestOfLegs(3) });
    // Leg 1 začíná A a vyhraje. Leg 2 začíná B: B hází 180, A 0, ... A vyhraje? Necháme vyhrát A.
    const leg1 = nineDarterFor(); // A vyhrává
    const leg2 = [0, 180, 0, 180, 0, CO(3)]; // začíná B (0), A hází 180, 180 a zavře 141
    const { state } = play(c, [...leg1, ...leg2]);
    expect(state.winner).toBe(0);
    expect(state.currentPlayer).toBeNull();
    expect(state.legsWonTotal).toEqual([2, 0]);
    expect(validateVisit(state, { kind: 'score', points: 60 })).toEqual({ ok: false, error: 'MATCH_OVER' });
  });

  it('sety: legy v setu se nulují a počítají se sety', () => {
    const c = cfg({ format: { kind: 'sets', setsToWin: 2, legsToWinSet: 2 } });
    const aWinsLegStartedByA = nineDarterFor();
    const aWinsLegStartedByB = [0, 180, 0, 180, 0, CO(3)];
    // Set 1: leg0 start A, leg1 start B → A vyhraje oba → set A.
    let r = play(c, [...aWinsLegStartedByA, ...aWinsLegStartedByB]);
    expect(r.state.setsWon).toEqual([1, 0]);
    expect(r.state.legsWonInSet).toEqual([0, 0]);
    // Set 2 začíná B.
    expect(r.state.currentPlayer).toBe(1);
    expect(currentLeg(r.state).setIndex).toBe(1);
    // Set 2: leg start B (A vyhraje), leg start A (A vyhraje) → zápas A 2:0
    r = play(c, [...aWinsLegStartedByA, ...aWinsLegStartedByB, ...aWinsLegStartedByB, ...aWinsLegStartedByA]);
    expect(r.state.setsWon).toEqual([2, 0]);
    expect(r.state.winner).toBe(0);
    expect(r.state.legsWonTotal).toEqual([4, 0]);
  });

  it('firstTo převádí best-of správně', () => {
    expect([3, 5, 7, 9, 11].map(firstTo)).toEqual([2, 3, 4, 5, 6]);
  });
});

describe('zpět (undo) přes replay', () => {
  it('odebrání poslední události vrátí přesně předchozí stav, i přes hranici legu', () => {
    const c = cfg({ format: bestOfLegs(5) });
    const inputs = [...nineDarterFor(), 100];
    const full = play(c, inputs);
    const before = play(c, inputs.slice(0, -1)).state;
    const undone = replay(c, full.events.slice(0, -1));
    expect(undone).toEqual(before);
    // Undo checkoutu vrátí leg do hry.
    const undoCheckout = replay(c, full.events.slice(0, 4));
    expect(undoCheckout.legs).toHaveLength(1);
    expect(undoCheckout.legs[0].winner).toBeNull();
    expect(undoCheckout.legsWonTotal).toEqual([0, 0]);
    expect(undoCheckout.currentPlayer).toBe(0);
  });

  it('undo po konci zápasu zápas znovu otevře', () => {
    const c = cfg({ format: bestOfLegs(1) });
    const { events, state } = play(c, nineDarterFor());
    expect(state.winner).toBe(0);
    const s = replay(c, events.slice(0, -1));
    expect(s.winner).toBeNull();
    expect(s.currentPlayer).toBe(0);
  });
});

describe('301', () => {
  it('funguje se startem 301', () => {
    const { state } = play(cfg({ startScore: 301 }), [180, 0, 81, 0, CO(1)]); // 301-261 = 40 → D20
    expect(state.legs[0].winner).toBe(0);
  });
});
