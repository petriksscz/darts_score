import { type Dart, isDouble } from '../domain/darts';
import { dartsTotal } from './dartWords';

/**
 * Rozhodnutí, zda je hlasový součet šipek hotový (čistá funkce, testovaná).
 *
 *  - 3 šipky → hotovo
 *  - přesně na nulu doublem / Bullem → hotovo (zavření legu)
 *  - přehození, zbytek 1, nula bez doublu → hotovo (bust)
 *  - jinak čekáme na další šipku (po krátké pauze se zapíše i 1–2 šipky)
 */
export type SumStatus = 'wait' | 'complete' | 'checkout' | 'bust';

export function sumStatus(darts: readonly Dart[], remaining: number | null): SumStatus {
  const total = dartsTotal(darts);
  if (remaining !== null) {
    const left = remaining - total;
    if (left === 0) return darts.length > 0 && isDouble(darts[darts.length - 1]) ? 'checkout' : 'bust';
    if (left < 0 || left === 1) return 'bust';
  }
  return darts.length >= 3 ? 'complete' : 'wait';
}
