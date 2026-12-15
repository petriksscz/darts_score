/**
 * Převod nalezeného hrotu na bodovou hodnotu + rozhodnutí, zda je výsledek jistý.
 * Nejistá šipka se nikdy nezapíše sama – aplikace nabídne možnosti k potvrzení.
 */
import { type Dart, dartLabel, dartScore } from '../domain/darts';
import { polar, scoreAt } from './boardGeometry';
import type { Pt } from './homography';

export interface ScoredDart {
  dart: Dart;
  label: string;
  points: number;
  /** Poloha hrotu na terči (mm). */
  mm: Pt;
  /** Vzdálenost hrotu k nejbližšímu drátu (mm). */
  wireMm: number;
  /** Možné hodnoty v okruhu nejistoty polohy hrotu (první = nejpravděpodobnější). */
  options: Dart[];
  certain: boolean;
  /** Proč není jistá (pro zobrazení). */
  reason: string | null;
}

export const MISS: Dart = { segment: 0, multiplier: 1 };

export function labelOf(d: Dart): string {
  return d.segment === 0 ? 'Vedle' : dartLabel(d);
}

const key = (d: Dart) => `${d.segment}x${d.multiplier}`;

/**
 * @param tipMm hrot v mm
 * @param confidence jistota tvaru/hrotu z detektoru (0–1)
 * @param occluded hrot mohl být zakrytý jinou šipkou
 * @param tipErrMm odhad nejistoty polohy hrotu (mm) – okolí, ve kterém se hledají jiné hodnoty
 * @param farMm nejvzdálenější možná poloha hrotu po ose (mm), pokud je hrot špatně vidět
 */
export function scoreTip(tipMm: Pt, confidence: number, occluded = false, tipErrMm = 1.0, farMm?: Pt): ScoredDart {
  const s = scoreAt(tipMm);
  const dart = s.dart.segment === 0 ? MISS : s.dart;
  const seen = new Map<string, Dart>([[key(dart), dart]]);
  let faint = false;
  if (farMm) {
    // hrot může pokračovat až k farMm (slabě viditelná ocel) – projdi celý úsek
    const len = Math.hypot(farMm.x - tipMm.x, farMm.y - tipMm.y);
    for (let k = 1; k <= Math.ceil(len / 0.5); k++) {
      const f = Math.min(1, (k * 0.5) / len);
      const d = scoreAt({ x: tipMm.x + (farMm.x - tipMm.x) * f, y: tipMm.y + (farMm.y - tipMm.y) * f }).dart;
      const dd = d.segment === 0 ? MISS : d;
      if (!seen.has(key(dd))) {
        seen.set(key(dd), dd);
        faint = true;
      }
    }
  }
  for (let a = 0; a < 360; a += 30)
    for (const r of [tipErrMm * 0.5, tipErrMm]) {
      const o = polar(a, r);
      const d = scoreAt({ x: tipMm.x + o.x, y: tipMm.y + o.y }).dart;
      const dd = d.segment === 0 ? MISS : d;
      if (!seen.has(key(dd))) seen.set(key(dd), dd);
    }
  const options = [...seen.values()];
  let reason: string | null = null;
  if (occluded) reason = 'hrot u jiné šipky';
  else if (confidence < 0.5) reason = 'nejasný tvar šipky';
  else if (faint) reason = 'hrot špatně vidět';
  else if (options.length > 1) reason = 'hrot u drátu';
  return {
    dart,
    label: labelOf(dart),
    points: dart.segment === 0 ? 0 : dartScore(dart),
    mm: tipMm,
    wireMm: s.wireDistance,
    options,
    certain: reason === null,
    reason,
  };
}
