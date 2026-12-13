import { replay } from '../domain/match';
import type { MatchConfig, VisitEvent } from '../domain/types';

const KEY = 'darts-scorer:match:v1';
const SETUP_KEY = 'darts-scorer:setup:v1';
const PREFS_KEY = 'darts-scorer:prefs:v1';

interface Saved {
  version: 1;
  config: MatchConfig;
  events: VisitEvent[];
}

function storage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

/** Načte rozehraný zápas. Poškozená data (replay selže) zahodí. */
export function loadMatch(): { config: MatchConfig; events: VisitEvent[] } | null {
  const raw = storage()?.getItem(KEY);
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Saved;
    if (data.version !== 1 || !data.config || !Array.isArray(data.events)) return null;
    replay(data.config, data.events); // ověří konzistenci
    return { config: data.config, events: data.events };
  } catch {
    return null;
  }
}

export function saveMatch(config: MatchConfig | null, events: VisitEvent[]): void {
  const st = storage();
  if (!st) return;
  try {
    if (!config) st.removeItem(KEY);
    else st.setItem(KEY, JSON.stringify({ version: 1, config, events } satisfies Saved));
  } catch {
    /* plné úložiště apod. – hra pokračuje i bez uložení */
  }
}

export function loadJSON<T>(key: 'setup' | 'prefs', fallback: T): T {
  const raw = storage()?.getItem(key === 'setup' ? SETUP_KEY : PREFS_KEY);
  if (!raw) return fallback;
  try {
    return { ...fallback, ...(JSON.parse(raw) as T) };
  } catch {
    return fallback;
  }
}

export function saveJSON(key: 'setup' | 'prefs', value: unknown): void {
  try {
    storage()?.setItem(key === 'setup' ? SETUP_KEY : PREFS_KEY, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}
