import { describe, expect, it } from 'vitest';
import { parseCzechNumber } from './czechNumbers';
import { parseVoiceCommand, pickCommand } from './commands';

describe('české číslovky', () => {
  it.each([
    ['65', 65],
    ['šedesát pět', 65],
    ['pětašedesát', 65],
    ['pět a šedesát', 65],
    ['nula', 0],
    ['0', 0],
    ['sto', 100],
    ['sto čtyřicet', 140],
    ['sto osmdesát', 180],
    ['stoosmdesát', 180],
    ['sto pětačtyřicet', 145],
    ['sto 40', 140],
    ['sto dvacet jedna', 121],
    ['jednadvacet', 21],
    ['dvaadvacet', 22],
    ['dvacet šest', 26],
    ['šestadvacet', 26],
    ['čtyřicet pět', 45],
    ['devatenáct', 19],
    ['osmdesát pět', 85],
    ['Sto Šedesát', 160],
    ['šedesátpět', 65],
  ])('"%s" = %i', (text, n) => expect(parseCzechNumber(text)).toBe(n));

  it.each(['', 'ahoj', 'šedesát šedesát', 'pět šedesát', 'sto sto', 'pětašedesát pět', 'nula pět', 'dvacet a pět'])(
    'odmítne "%s"',
    (text) => expect(parseCzechNumber(text)).toBeNull(),
  );
});

const PTT = { requireWakeWord: false, awaitingCheckoutDarts: false };
const OPEN_MIC = { requireWakeWord: true, awaitingCheckoutDarts: false };
const DIALOG = { requireWakeWord: false, awaitingCheckoutDarts: true };

describe('hlasové příkazy', () => {
  it('čísla a body', () => {
    expect(parseVoiceCommand('65', PTT)).toEqual({ type: 'score', points: 65 });
    expect(parseVoiceCommand('šedesát pět bodů', PTT)).toEqual({ type: 'score', points: 65 });
    expect(parseVoiceCommand('nula', PTT)).toEqual({ type: 'score', points: 0 });
    expect(parseVoiceCommand('nic', PTT)).toEqual({ type: 'score', points: 0 });
    expect(parseVoiceCommand('sto osmdesát', PTT)).toEqual({ type: 'score', points: 180 });
  });

  it('příkazy', () => {
    expect(parseVoiceCommand('Konec', PTT)).toEqual({ type: 'checkout' });
    expect(parseVoiceCommand('konec dvěma šipkami', PTT)).toEqual({ type: 'checkout', darts: 2 });
    expect(parseVoiceCommand('zpět', PTT)).toEqual({ type: 'undo' });
    expect(parseVoiceCommand('přes', PTT)).toEqual({ type: 'bust' });
    expect(parseVoiceCommand('bust', PTT)).toEqual({ type: 'bust' });
  });

  it('konverzace a šum nic nezapíšou', () => {
    for (const t of [
      'dal jsem šedesát',
      'to bylo sto čtyřicet že jo',
      'kolik ti zbývá',
      'šedesát a pak dvacet',
      'pět šest',
      'konec hry teda',
      '200',
      'dvě stě',
    ])
      expect(parseVoiceCommand(t, PTT).type, t).toBe('unknown');
  });

  it('stálý poslech vyžaduje klíčové slovo', () => {
    expect(parseVoiceCommand('65', OPEN_MIC)).toEqual({ type: 'unknown', reason: 'no-wake-word' });
    expect(parseVoiceCommand('zapiš 65', OPEN_MIC)).toEqual({ type: 'score', points: 65 });
    expect(parseVoiceCommand('skóre sto čtyřicet', OPEN_MIC)).toEqual({ type: 'score', points: 140 });
    expect(parseVoiceCommand('zapiš konec', OPEN_MIC)).toEqual({ type: 'checkout' });
  });

  it('v dialogu checkoutu se čte počet šipek', () => {
    expect(parseVoiceCommand('dvě', DIALOG)).toEqual({ type: 'darts', darts: 2 });
    expect(parseVoiceCommand('třemi šipkami', DIALOG)).toEqual({ type: 'darts', darts: 3 });
    expect(parseVoiceCommand('jedna šipka', DIALOG)).toEqual({ type: 'darts', darts: 1 });
    expect(parseVoiceCommand('zrušit', DIALOG)).toEqual({ type: 'cancel' });
  });

  it('pickCommand vybere první platnou alternativu', () => {
    const r = pickCommand(
      [
        { transcript: 'šedesát pěti', confidence: 0.6 },
        { transcript: 'šedesát pět', confidence: 0.5 },
      ],
      PTT,
    );
    expect(r.command).toEqual({ type: 'score', points: 65 });
  });

  it('pickCommand nezapíše, když top výsledek je jistě konverzace', () => {
    const r = pickCommand(
      [
        { transcript: 'to je dobrý', confidence: 0.95 },
        { transcript: '82', confidence: 0.1 },
      ],
      PTT,
    );
    expect(r.command.type).toBe('unknown');
  });
});

import { dartLabel } from '../domain/darts';
import { dartsTotal, parseDartTokens } from './dartWords';
import { sumStatus } from './dartSum';
import { normalize } from './czechNumbers';

const darts = (t: string) => {
  const d = parseDartTokens(normalize(t).split(' ').filter(Boolean));
  return d && d.map(dartLabel).join(' ');
};
const cmd = (t: string, ctx = PTT) => parseVoiceCommand(t, ctx);
const total = (t: string, ctx = PTT) => {
  const c = cmd(t, ctx);
  return c.type === 'dart-list' ? dartsTotal(c.darts) : c.type;
};

describe('jednotlivé šipky', () => {
  it.each([
    ['triple čtrnáct sedmnáct pět', 'T14 S17 S5'],
    ['T14 17 5', 'T14 S17 S5'],
    ['t 14, 17 a 5', 'T14 S17 S5'],
    ['dvacet pět a sedmnáct a triple čtrnáct', '25 S17 T14'],
    ['triple dvacet a dvacet a pět', 'T20 S20 S5'],
    ['double dvacet pět a bull', 'Bull Bull'],
    ['dvacet plus pět', 'S20 S5'],
    ['a dvacet a a pět a', 'S20 S5'],
    ['vedle a D16', 'S0 D16'],
    ['triple dvacet pět a 1', 'T20 S5 S1'],
    ['trojitá čtrnáctka a pětka', 'T14 S5'],
    ['double dvacet', 'D20'],
    ['bull', 'Bull'],
    ['single bull', '25'],
    ['pětadvacet', '25'],
    ['dvacet pět', 'S20 S5'],
    ['trojitá dvacítka, jednička, pětka', 'T20 S1 S5'],
    ['tripl 19 vedle D16', 'T19 S0 D16'],
    ['dvojitá šestnáctka', 'D16'],
  ])('"%s" → %s', (t, out) => expect(darts(t)).toBe(out));

  it.each(['dvacet a sto', 'pět šest a sedm osm', '1 a 2 a 3 a 4', 'triple a 20',
    'triple', 'triple 25', 'double 21', 'triple nula', '20 20 20 20', 'dvacet a ahoj', 'treble bull'])('odmítne "%s"', (t) =>
    expect(darts(t)).toBeNull(),
  );
});

describe('sčítání hlasem', () => {
  it('"spočítej" + 1–3 šipky', () => {
    expect(total('spočítej triple čtrnáct sedmnáct pět')).toBe(64);
    expect(total('sečti T20 T20 20')).toBe(140);
    expect(total('spočítej 20 1')).toBe(21);
    expect(cmd('spočítej')).toEqual({ type: 'dart-list', darts: [] });
    expect(total('spočítej dvacet pět a sedmnáct a triple čtrnáct')).toBe(25 + 17 + 42);
    expect(total('spočítej pět a dvacet')).toBe(25); // "a" vždy odděluje: 5 + 20
  });

  it('s double/triple/bull i bez "spočítej", samotné číslo zůstává součtem', () => {
    expect(total('triple dvacet pět jedna')).toBe(66);
    expect(total('T19 D12')).toBe(81);
    expect(cmd('dvacet pět')).toEqual({ type: 'score', points: 25 });
    expect(cmd('65')).toEqual({ type: 'score', points: 65 });
  });

  it('během sčítání jsou čísla jednotlivé šipky (bez klíčového slova)', () => {
    const collecting = { requireWakeWord: true, awaitingCheckoutDarts: false, collectingDarts: true };
    expect(total('sedmnáct', collecting)).toBe(17);
    expect(total('nic', collecting)).toBe(0);
    expect(cmd('zpět', collecting)).toEqual({ type: 'undo' });
  });

  it('stálý poslech: "spočítej" funguje i bez "zapiš", jiné věty ne', () => {
    expect(total('spočítej T20 1 5', OPEN_MIC)).toBe(66);
    expect(cmd('T20 1 5', OPEN_MIC).type).toBe('unknown');
  });

  it('ignoruje slova, která nesouvisí se šipkami', () => {
    for (const t of ['spočítej mi to', 'triple a pivo', 'ano', 'ne', 'double prosím'])
      expect(cmd(t).type, t).toBe('unknown');
  });

  it('kdy je součet hotový', () => {
    const p = (t: string) => parseDartTokens(normalize(t).split(' '))!;
    expect(sumStatus(p('T20 T20'), 501)).toBe('wait');
    expect(sumStatus(p('T20 T20 20'), 501)).toBe('complete');
    expect(sumStatus(p('T19 D12'), 81)).toBe('checkout');
    expect(sumStatus(p('bull'), 50)).toBe('checkout');
    expect(sumStatus(p('T19 12'), 81)).toBe('wait');
  });

  it('bust při sčítání', () => {
    const p = (t: string) => parseDartTokens(normalize(t).split(' '))!;
    expect(sumStatus(p('T20'), 40)).toBe('bust');
    expect(sumStatus(p('20 19'), 40)).toBe('bust'); // zbude 1
    expect(sumStatus(p('20 20'), 40)).toBe('bust'); // nula bez doublu
  });
});
