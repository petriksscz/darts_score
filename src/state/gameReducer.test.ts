import { describe, expect, it } from 'vitest';
import { replay } from '../domain/match';
import { cfg } from '../domain/testUtils';
import { type AppAction, type AppState, appReducer, emptyAppState } from './gameReducer';

const run = (actions: AppAction[], s: AppState = emptyAppState) => actions.reduce(appReducer, s);
const start: AppAction = { type: 'start', config: cfg() };
const score = (points: number, commandId?: string): AppAction => ({
  type: 'command', command: { type: 'score', points }, source: commandId ? 'voice' : 'manual', commandId,
});

describe('aplikační reducer', () => {
  it('hlasový příkaz se stejným id se započítá jen jednou', () => {
    const s = run([start, score(65, 'u1'), score(65, 'u1')]);
    expect(s.events).toHaveLength(1);
  });

  it('nemožné skóre nezmění stav, jen zobrazí chybu', () => {
    const s = run([start, score(179)]);
    expect(s.events).toHaveLength(0);
    expect(s.feedback?.kind).toBe('error');
  });

  it('přesná nula otevře potvrzení, počet šipek leg uzavře', () => {
    let s = run([start, score(180), score(0), score(180), score(0)]); // A 141
    s = appReducer(s, { type: 'command', command: { type: 'score', points: 141 }, source: 'manual' });
    expect(s.pendingCheckout).toEqual({ player: 0, remaining: 141, minDarts: 3 });
    expect(s.events).toHaveLength(4);
    s = appReducer(s, { type: 'command', command: { type: 'darts', darts: 3 }, source: 'voice', commandId: 'x' });
    expect(s.pendingCheckout).toBeNull();
    const m = replay(s.config!, s.events);
    expect(m.legsWonTotal).toEqual([1, 0]);
  });

  it('"konec" z nezavíratelného skóre je odmítnut a nic nemění', () => {
    const s = run([start, { type: 'command', command: { type: 'checkout' }, source: 'voice', commandId: 'k' }]);
    expect(s.events).toHaveLength(0);
    expect(s.pendingCheckout).toBeNull();
    expect(s.feedback?.kind).toBe('error');
  });

  it('bust v dialogu zavření zapíše bust', () => {
    let s = run([start, score(180), score(0), score(180), score(0), score(141)]);
    s = appReducer(s, { type: 'command', command: { type: 'bust' }, source: 'manual' });
    const m = replay(s.config!, s.events);
    expect(m.legs[0].visits.at(-1)!.outcome).toBe('bust');
    expect(m.legs[0].remaining[0]).toBe(141);
    expect(m.currentPlayer).toBe(1);
  });

  it('undo nejdřív zavře dialog, pak maže poslední zápis', () => {
    let s = run([start, score(100), score(141 - 41 + 41)]); // B 141
    s = run([{ type: 'command', command: { type: 'undo' }, source: 'manual' }], s);
    expect(s.events).toHaveLength(1);
    s = run([{ type: 'command', command: { type: 'undo' }, source: 'manual' }], s);
    expect(s.events).toHaveLength(0);
  });

  it('rematch prohodí začínajícího hráče', () => {
    const s = run([start, score(60), { type: 'rematch' }]);
    expect(s.events).toHaveLength(0);
    expect(s.config!.firstThrower).toBe(1);
  });

  it('nadiktované šipky končící doublem zavřou leg bez dotazu', () => {
    let s = run([start, score(180), score(0), score(180), score(0)]); // A 141
    s = appReducer(s, { type: 'command', command: { type: 'score', points: 141, darts: 3, endsOnDouble: true }, source: 'voice', commandId: 'v1' });
    expect(s.pendingCheckout).toBeNull();
    expect(replay(s.config!, s.events).legsWonTotal).toEqual([1, 0]);
  });

  it('nadiktované šipky na nulu bez doublu = bust', () => {
    let s = run([start, score(180), score(0), score(180), score(0)]); // A 141
    s = appReducer(s, { type: 'command', command: { type: 'score', points: 141, darts: 3, endsOnDouble: false }, source: 'voice', commandId: 'v2' });
    const m = replay(s.config!, s.events);
    expect(m.legs[0].visits.at(-1)!.outcome).toBe('bust');
    expect(m.legs[0].remaining[0]).toBe(141);
  });

  it('zavření 1 šipkou se započítá jako 1 šipka', () => {
    let s = run([start, score(180), score(0), score(180), score(0), score(101), score(0)]); // A 40
    s = appReducer(s, { type: 'command', command: { type: 'score', points: 40, darts: 1, endsOnDouble: true }, source: 'voice', commandId: 'v3' });
    const m = replay(s.config!, s.events);
    expect(m.legs[0].visits.at(-1)!.darts).toBe(1);
    expect(m.legs[0].winner).toBe(0);
  });
});
