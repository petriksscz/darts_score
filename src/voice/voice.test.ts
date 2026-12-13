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
