import { useEffect, useMemo, useReducer } from 'react';
import { replay } from '../domain/match';
import type { MatchState } from '../domain/types';
import { type AppState, appReducer, emptyAppState } from './gameReducer';
import { loadMatch, saveMatch } from './persistence';

function init(): AppState {
  const saved = loadMatch();
  return saved ? { ...emptyAppState, config: saved.config, events: saved.events } : emptyAppState;
}

export function useGameStore() {
  const [state, dispatch] = useReducer(appReducer, undefined, init);
  const match: MatchState | null = useMemo(
    () => (state.config ? replay(state.config, state.events) : null),
    [state.config, state.events],
  );

  // Uložit po každé změně (obnovení stránky nezničí zápas).
  useEffect(() => saveMatch(state.config, state.events), [state.config, state.events]);

  return { state, match, dispatch };
}
