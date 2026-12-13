import type { Dart } from '../domain/darts';
import { normalize, parseCzechNumberTokens } from './czechNumbers';
import { isMultiplierWord, parseDartTokens } from './dartWords';

/**
 * Interpretace rozpoznané věty na herní příkaz.
 *
 * Bezpečnostní zásady (ochrana proti zápisu z běžné konverzace):
 *  1. Celá promluva musí být POUZE příkaz – žádná další slova ("dal jsem 60 a pak..." = odmítnuto).
 *  2. Číslo musí být 0–180 (validitu součtu dál kontroluje engine).
 *  3. V režimu stálého poslechu je navíc povinné klíčové slovo ("zapiš 65", "skóre 65").
 *  4. Nejednoznačná promluva = 'unknown' → skóre se nemění.
 *  5. Reaguje jen na čísla 0–180, double/triple/single/bull a pevná slova příkazů.
 *
 * Sčítání šipek: "spočítej T14 17 5" → součet 64. Popis s double/triple/bull
 * ("triple dvacet, pět, jedna") se sčítá i bez slova "spočítej".
 */

export type VoiceCommand =
  /** `darts`/`endsOnDouble` známe, když hráč nadiktoval jednotlivé šipky. */
  | { type: 'score'; points: number; darts?: number; endsOnDouble?: boolean }
  | { type: 'checkout'; darts?: number }
  | { type: 'bust' }
  | { type: 'undo' }
  | { type: 'confirm' }
  | { type: 'cancel' }
  | { type: 'darts'; darts: number }
  /** Jednotlivé šipky k sečtení (0–3; prázdné = "spočítej" a šipky přijdou hned potom). */
  | { type: 'dart-list'; darts: Dart[] }
  | { type: 'unknown'; reason: 'empty' | 'no-wake-word' | 'not-a-command' | 'out-of-range' };

export interface ParseContext {
  /** Vyžadovat klíčové slovo na začátku (stálý poslech). */
  requireWakeWord: boolean;
  /** Probíhá dialog potvrzení checkoutu – očekáváme počet šipek / potvrzení. */
  awaitingCheckoutDarts: boolean;
  /** Probíhá sčítání šipek – čísla se berou jako jednotlivé šipky, klíčové slovo není třeba. */
  collectingDarts?: boolean;
}

export const SUM_WORDS = new Set(['spocitej', 'spocitat', 'spoctej', 'secti', 'sectit', 'soucet', 'secist']);

export const WAKE_WORDS = ['zapis', 'skore', 'body', 'zapsat'];

const FILLER = new Set(['bodu', 'body', 'bod', 'bodiku']);
const DART_WORDS = new Set(['sipka', 'sipky', 'sipkou', 'sipkami', 'sipek', 'sipku']);

const PHRASES: Array<[string[], VoiceCommand]> = [
  [['konec'], { type: 'checkout' }],
  [['checkout'], { type: 'checkout' }],
  [['check', 'out'], { type: 'checkout' }],
  [['zavreno'], { type: 'checkout' }],
  [['hotovo'], { type: 'checkout' }],
  [['game', 'shot'], { type: 'checkout' }],
  [['zpet'], { type: 'undo' }],
  [['vratit'], { type: 'undo' }],
  [['oprava'], { type: 'undo' }],
  [['spet'], { type: 'undo' }], // častá chyba rozpoznávače
  [['bust'], { type: 'bust' }],
  [['bas'], { type: 'bust' }], // "bust" vyslovené česky
  [['pres'], { type: 'bust' }],
  [['prehozeno'], { type: 'bust' }],
  [['nic'], { type: 'score', points: 0 }],
  [['maximum'], { type: 'score', points: 180 }],
  [['zrusit'], { type: 'cancel' }],
  [['storno'], { type: 'cancel' }],
];

/** Slova platná jen v dialogu zavření legu (jinak by "ano"/"ne" z hovoru něco dělala). */
const DIALOG_PHRASES: Array<[string[], VoiceCommand]> = [
  [['ano'], { type: 'confirm' }],
  [['potvrdit'], { type: 'confirm' }],
  [['potvrzuji'], { type: 'confirm' }],
  [['ne'], { type: 'cancel' }],
];

const DARTS_FORMS: Record<string, number> = {
  jedna: 1, jednou: 1, jednu: 1, jeden: 1, '1': 1,
  dve: 2, dva: 2, dvema: 2, dvakrat: 2, '2': 2,
  tri: 3, tremi: 3, trikrat: 3, '3': 3,
};

function eq(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Parsuje "dvě šipky" / "třemi" / "3" → 1–3. */
function parseDartsCount(tokens: string[]): number | null {
  const t = tokens.filter((x) => !DART_WORDS.has(x));
  if (t.length !== 1) return null;
  return DARTS_FORMS[t[0]] ?? null;
}

export function parseVoiceCommand(transcript: string, ctx: ParseContext): VoiceCommand {
  let tokens = normalize(transcript).split(' ').filter(Boolean);
  if (tokens.length === 0) return { type: 'unknown', reason: 'empty' };

  const hasWake = WAKE_WORDS.includes(tokens[0]);
  if (hasWake) tokens = tokens.slice(1);
  const sumWord = tokens.length > 0 && SUM_WORDS.has(tokens[0]);
  if (!hasWake && !sumWord && ctx.requireWakeWord && !ctx.awaitingCheckoutDarts && !ctx.collectingDarts)
    return { type: 'unknown', reason: 'no-wake-word' };

  // "spočítej …" → jednotlivé šipky
  if (sumWord) {
    const darts = parseDartTokens(tokens.slice(1));
    return darts ? { type: 'dart-list', darts } : { type: 'unknown', reason: 'not-a-command' };
  }

  // Odstranit koncové "bodů".
  while (tokens.length > 1 && FILLER.has(tokens[tokens.length - 1])) tokens = tokens.slice(0, -1);
  if (tokens.length === 0) return { type: 'unknown', reason: 'empty' };

  // V dialogu checkoutu: počet šipek.
  if (ctx.awaitingCheckoutDarts) {
    const d = parseDartsCount(tokens);
    if (d !== null) return { type: 'darts', darts: d };
  }

  // Během sčítání je každé číslo jedna šipka ("sedmnáct" = S17).
  if (ctx.collectingDarts) {
    const darts = parseDartTokens(tokens);
    if (darts && darts.length > 0) return { type: 'dart-list', darts };
  }
  for (const [phrase, cmd] of PHRASES) if (eq(tokens, phrase)) return cmd;
  if (ctx.awaitingCheckoutDarts) for (const [phrase, cmd] of DIALOG_PHRASES) if (eq(tokens, phrase)) return cmd;

  // Popis se slovy double/triple/bull se sčítá i bez "spočítej": "triple dvacet pět jedna".
  if (tokens.some(isMultiplierWord)) {
    const darts = parseDartTokens(tokens);
    if (darts && darts.length > 0) return { type: 'dart-list', darts };
  }

  // "konec dvěma šipkami" / "konec 2"
  if (tokens[0] === 'konec' || tokens[0] === 'checkout') {
    const d = parseDartsCount(tokens.slice(1));
    if (d !== null) return { type: 'checkout', darts: d };
    return { type: 'unknown', reason: 'not-a-command' };
  }

  const n = parseCzechNumberTokens(tokens);
  if (n === null) return { type: 'unknown', reason: 'not-a-command' };
  if (n > 180) return { type: 'unknown', reason: 'out-of-range' };
  return { type: 'score', points: n };
}

/**
 * Z více alternativ rozpoznávače vybere první, která dává platný příkaz.
 * Pokud dvě alternativy s vysokou jistotou dávají RŮZNÁ čísla, raději nic nezapíše.
 */
export function pickCommand(
  alternatives: ReadonlyArray<{ transcript: string; confidence: number }>,
  ctx: ParseContext,
): { command: VoiceCommand; transcript: string } {
  const parsed = alternatives.map((a) => ({ ...a, command: parseVoiceCommand(a.transcript, ctx) }));
  const valid = parsed.filter((p) => p.command.type !== 'unknown');
  if (valid.length === 0) {
    return { command: parsed[0]?.command ?? { type: 'unknown', reason: 'empty' }, transcript: alternatives[0]?.transcript ?? '' };
  }
  const first = valid[0];
  // Nejistota: první platná alternativa není top výsledek a top výsledek je nečíselný šum s vysokou jistotou.
  if (parsed[0].command.type === 'unknown' && parsed[0].confidence >= 0.85 && first.confidence < 0.5) {
    return { command: { type: 'unknown', reason: 'not-a-command' }, transcript: parsed[0].transcript };
  }
  return { command: first.command, transcript: first.transcript };
}
