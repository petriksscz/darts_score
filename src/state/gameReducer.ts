import { minDartsToFinish } from '../domain/checkout';
import { currentLeg, describeError, replay, validateVisit } from '../domain/match';
import type { InputSource, MatchConfig, MatchState, VisitEvent, VisitInput } from '../domain/types';
import { other } from '../domain/types';

/**
 * Aplikační vrstva nad herním enginem. Jediný vstupní bod pro hlas i klávesnici:
 * oba zdroje posílají stejné `GameCommand` → stejná validace → stejný zápis.
 *
 * Reducer je čistý (bez side-effectů). Každý příkaz je jedna atomická transakce.
 * Příkazy s `commandId` (hlas) se díky `processedIds` zpracují maximálně jednou.
 */

export type GameCommand =
  | { type: 'score'; points: number; darts?: number; endsOnDouble?: boolean }
  | { type: 'checkout'; darts?: number }
  | { type: 'darts'; darts: number }
  | { type: 'bust' }
  | { type: 'undo' }
  | { type: 'confirm' }
  | { type: 'cancel' };

export type FeedbackKind = 'ok' | 'bust' | 'error' | 'info' | 'leg' | 'match' | 'undo';

export interface Feedback {
  id: number;
  kind: FeedbackKind;
  text: string;
  source?: InputSource;
}

export interface PendingCheckout {
  player: 0 | 1;
  remaining: number;
  minDarts: number;
}

export interface AppState {
  config: MatchConfig | null;
  events: VisitEvent[];
  pendingCheckout: PendingCheckout | null;
  feedback: Feedback | null;
  processedIds: string[];
  feedbackSeq: number;
}

export type AppAction =
  | { type: 'start'; config: MatchConfig }
  | { type: 'command'; command: GameCommand; source: InputSource; commandId?: string }
  | { type: 'feedback'; kind: FeedbackKind; text: string }
  | { type: 'rematch' }
  | { type: 'exit' };

export const emptyAppState: AppState = {
  config: null,
  events: [],
  pendingCheckout: null,
  feedback: null,
  processedIds: [],
  feedbackSeq: 0,
};

let idCounter = 0;
function newId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${(++idCounter).toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function withFeedback(s: AppState, kind: FeedbackKind, text: string, source?: InputSource): AppState {
  const id = s.feedbackSeq + 1;
  return { ...s, feedbackSeq: id, feedback: { id, kind, text, source } };
}

function matchOf(s: AppState): MatchState | null {
  return s.config ? replay(s.config, s.events) : null;
}

/** Zapíše validovanou návštěvu a vytvoří zpětnou vazbu. */
function commit(s: AppState, match: MatchState, input: VisitInput, source: InputSource): AppState {
  const res = validateVisit(match, input);
  if (!res.ok) return withFeedback({ ...s, pendingCheckout: null }, 'error', describeError(res.error), source);

  const event: VisitEvent = { ...res.event, id: newId(), at: Date.now(), source };
  const events = [...s.events, event];
  const next = replay(s.config!, events);
  const name = s.config!.players[event.player];
  const base: AppState = { ...s, events, pendingCheckout: null };

  if (event.outcome === 'bust') {
    const detail = event.declared > 0 ? ` (${event.declared})` : '';
    return withFeedback(base, 'bust', `BUST – ${name}${detail}. Skóre zůstává ${currentLegRemainingOf(next, event.player)}.`, source);
  }
  if (event.outcome === 'checkout') {
    if (next.winner !== null) return withFeedback(base, 'match', `${name} vyhrává zápas! Zavřeno ${event.points}.`, source);
    const prevLeg = next.legs[next.legs.length - 2];
    const setDone = next.config.format.kind === 'sets' && prevLeg && prevLeg.setIndex !== currentLeg(next).setIndex;
    return withFeedback(
      base,
      'leg',
      `${name} vyhrává ${setDone ? 'set' : 'leg'}! Zavřeno ${event.points} (${event.darts} ${dartsWord(event.darts)}).`,
      source,
    );
  }
  return withFeedback(base, 'ok', `${name}: ${event.points} → zbývá ${currentLegRemainingOf(next, event.player)}`, source);
}

function currentLegRemainingOf(m: MatchState, p: 0 | 1): number {
  return currentLeg(m).remaining[p];
}

export function dartsWord(n: number): string {
  return n === 1 ? 'šipka' : n < 5 ? 'šipky' : 'šipek';
}

function handleCommand(s: AppState, cmd: GameCommand, source: InputSource): AppState {
  const match = matchOf(s);
  if (!match) return s;

  // --- Undo / cancel fungují vždy ---------------------------------------
  if (cmd.type === 'undo') {
    if (s.pendingCheckout) return withFeedback({ ...s, pendingCheckout: null }, 'info', 'Zavření zrušeno.', source);
    if (s.events.length === 0) return withFeedback(s, 'error', 'Není co vrátit.', source);
    const removed = s.events[s.events.length - 1];
    const name = s.config!.players[removed.player];
    const what = removed.outcome === 'bust' ? 'bust' : removed.outcome === 'checkout' ? `zavření ${removed.points}` : `${removed.points}`;
    return withFeedback({ ...s, events: s.events.slice(0, -1) }, 'undo', `Vráceno: ${name} – ${what}.`, source);
  }
  if (cmd.type === 'cancel') {
    if (!s.pendingCheckout) return s;
    return withFeedback({ ...s, pendingCheckout: null }, 'info', 'Zavření zrušeno.', source);
  }

  if (match.winner !== null || match.currentPlayer === null)
    return withFeedback(s, 'error', 'Zápas skončil. Použijte "Zpět" nebo začněte nový zápas.', source);

  const player = match.currentPlayer;
  const remaining = currentLeg(match).remaining[player];

  // --- Probíhá potvrzení zavření ----------------------------------------
  if (s.pendingCheckout) {
    switch (cmd.type) {
      case 'darts':
        return commit(s, match, { kind: 'checkout', darts: cmd.darts }, source);
      case 'checkout':
        return commit(s, match, { kind: 'checkout', darts: cmd.darts ?? 3 }, source);
      case 'confirm':
        return commit(s, match, { kind: 'checkout', darts: 3 }, source);
      case 'bust':
        return commit(s, match, { kind: 'bust', declared: remaining }, source);
      case 'score':
        // Hráč může zopakovat zbývající skóre – zůstáváme v dialogu.
        if (cmd.points === remaining) return s;
        return withFeedback(s, 'error', 'Nejdřív potvrďte nebo zrušte zavření legu.', source);
    }
  }

  switch (cmd.type) {
    case 'score': {
      const res = validateVisit(match, { kind: 'score', points: cmd.points });
      if (!res.ok && res.error === 'CHECKOUT_NEEDS_CONFIRMATION') {
        // Šipky nadiktované jednotlivě: víme, zda poslední byl double → bez dotazu.
        if (cmd.darts !== undefined) {
          return cmd.endsOnDouble
            ? commit(s, match, { kind: 'checkout', darts: cmd.darts }, source)
            : commit(s, match, { kind: 'bust', declared: cmd.points }, source);
        }
        return openCheckout(s, player, remaining, source);
      }
      return commit(s, match, { kind: 'score', points: cmd.points }, source);
    }
    case 'checkout': {
      const min = minDartsToFinish(remaining);
      if (min === null) {
        return withFeedback(s, 'error', `"Konec" nelze: ${remaining} nejde legálně zavřít. Skóre beze změny.`, source);
      }
      if (cmd.darts !== undefined) return commit(s, match, { kind: 'checkout', darts: cmd.darts }, source);
      return openCheckout(s, player, remaining, source);
    }
    case 'darts':
      return withFeedback(s, 'error', 'Nerozumím – řekněte počet bodů.', source);
    case 'bust':
      return commit(s, match, { kind: 'bust' }, source);
    case 'confirm':
      return s;
  }
}

function openCheckout(s: AppState, player: 0 | 1, remaining: number, source: InputSource): AppState {
  const minDarts = minDartsToFinish(remaining)!;
  return withFeedback(
    { ...s, pendingCheckout: { player, remaining, minDarts } },
    'info',
    `${s.config!.players[player]} zavírá ${remaining}? Kolik šipek?`,
    source,
  );
}

const MAX_PROCESSED = 200;

export function appReducer(s: AppState, a: AppAction): AppState {
  switch (a.type) {
    case 'start':
      return { ...emptyAppState, config: a.config, feedbackSeq: s.feedbackSeq };
    case 'exit':
      return { ...emptyAppState, feedbackSeq: s.feedbackSeq };
    case 'rematch': {
      if (!s.config) return s;
      const config = { ...s.config, firstThrower: other(s.config.firstThrower) };
      return { ...emptyAppState, config, feedbackSeq: s.feedbackSeq };
    }
    case 'feedback':
      return withFeedback(s, a.kind, a.text);
    case 'command': {
      if (a.commandId && s.processedIds.includes(a.commandId)) return s; // duplicitní promluva
      const next = handleCommand(s, a.command, a.source);
      if (!a.commandId) return next;
      return { ...next, processedIds: [...next.processedIds, a.commandId].slice(-MAX_PROCESSED) };
    }
  }
}
