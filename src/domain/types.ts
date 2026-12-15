export type PlayerIndex = 0 | 1;

export const other = (p: PlayerIndex): PlayerIndex => (p === 0 ? 1 : 0);

/** Formát zápasu. "Best of N" se převádí na "first to ceil(N/2)". */
export type MatchFormat =
  | { readonly kind: 'legs'; readonly legsToWin: number }
  | { readonly kind: 'sets'; readonly setsToWin: number; readonly legsToWinSet: number };

export interface MatchConfig {
  readonly players: readonly [string, string];
  /** 501 (výchozí) nebo 301 */
  readonly startScore: number;
  readonly format: MatchFormat;
  /** Kdo hází první v prvním legu zápasu. */
  readonly firstThrower: PlayerIndex;
}

export type VisitOutcome = 'scored' | 'bust' | 'checkout';
export type InputSource = 'manual' | 'voice' | 'camera';

/**
 * Jediný zdroj pravdy: neměnný záznam jedné návštěvy (transakce).
 * Celý stav zápasu se z těchto událostí deterministicky přepočítá (event sourcing),
 * takže "zpět" = odebrání posledního záznamu a statistiky nemohou "ujet".
 */
export interface VisitEvent {
  readonly id: string;
  readonly player: PlayerIndex;
  readonly outcome: VisitOutcome;
  /** Body, které hráč nahlásil (u bustu může být > zbytek). */
  readonly declared: number;
  /** Body skutečně odečtené (bust = 0). */
  readonly points: number;
  /** Počet hozených šipek (3, u checkoutu 1–3). */
  readonly darts: number;
  readonly source: InputSource;
  readonly at: number;
}

/** Vstup od uživatele (hlas nebo klávesnice) – před validací. */
export type VisitInput =
  | { readonly kind: 'score'; readonly points: number }
  | { readonly kind: 'bust'; readonly declared?: number }
  | { readonly kind: 'checkout'; readonly darts: number };

/** Návštěva obohacená o odvozený kontext (pro UI a statistiky). */
export interface VisitRecord extends VisitEvent {
  readonly legIndex: number;
  readonly startRemaining: number;
  readonly endRemaining: number;
}

export interface LegState {
  readonly index: number;
  readonly setIndex: number;
  /** Pořadí legu v rámci setu (0-based). V režimu legů = index. */
  readonly legInSet: number;
  readonly starter: PlayerIndex;
  readonly visits: VisitRecord[];
  readonly remaining: [number, number];
  winner: PlayerIndex | null;
}

export interface MatchState {
  readonly config: MatchConfig;
  readonly legs: LegState[];
  /** Kdo je právě na tahu (null po skončení zápasu). */
  readonly currentPlayer: PlayerIndex | null;
  readonly setsWon: [number, number];
  /** Legy vyhrané v aktuálním setu (v režimu legů = celkové legy). */
  readonly legsWonInSet: [number, number];
  readonly legsWonTotal: [number, number];
  readonly winner: PlayerIndex | null;
}

export type EngineError =
  | 'MATCH_OVER'
  | 'INVALID_NUMBER'
  | 'OUT_OF_RANGE'
  | 'IMPOSSIBLE_SCORE'
  | 'CHECKOUT_NEEDS_CONFIRMATION'
  | 'NOT_FINISHABLE'
  | 'INVALID_DARTS';

export type ValidationResult =
  | { readonly ok: true; readonly event: Omit<VisitEvent, 'id' | 'at' | 'source'> }
  | { readonly ok: false; readonly error: EngineError };
