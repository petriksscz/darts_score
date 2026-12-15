import { BULL_SEGMENT, type Dart } from '../domain/darts';

/**
 * Skutečná geometrie standardního terče (WDF/BDO/PDC regulace, v milimetrech).
 * Souřadnice terče: počátek ve středu, x doprava, y NAHORU, 20 je nahoře.
 *
 * Poloměry jsou měřeny k vnějším hranám drátů:
 *  - Bull (inner bull, D25):   průměr 12.7 mm
 *  - Outer bull (S25):         průměr 31.8 mm
 *  - Triple:                   vnitřní 99 mm,  vnější 107 mm
 *  - Double:                   vnitřní 162 mm, vnější 170 mm (= hrana bodované plochy)
 */
export const BOARD_MM = {
  bull: 6.35,
  outerBull: 15.9,
  tripleInner: 99,
  tripleOuter: 107,
  doubleInner: 162,
  doubleOuter: 170,
} as const;

/** Pořadí čísel po směru hodinových ručiček od 20 nahoře. */
export const SEGMENT_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5] as const;

export const SECTOR_DEG = 18;

export type Ring = 'bull' | 'outerBull' | 'innerSingle' | 'triple' | 'outerSingle' | 'double' | 'miss';

export interface BoardPoint {
  x: number;
  y: number;
}

export interface ScoredPoint {
  /** Výsledná šipka (miss = segment 0). */
  dart: Dart;
  ring: Ring;
  /** Číslo výseče (1–20), pro bull 25, pro miss 0. */
  sector: number;
  /** Vzdálenost od středu v mm. */
  radius: number;
  /** Úhel ve stupních po směru hodinových ručiček od svislice nahoru (0–360). */
  angle: number;
  /**
   * Nejkratší vzdálenost (mm) k nejbližšímu drátu – kruhovému nebo radiálnímu.
   * Malá hodnota = hrot u drátu = nejisté hodnocení (rozpoznávání musí žádat potvrzení).
   */
  wireDistance: number;
}

const toDeg = (r: number) => (r * 180) / Math.PI;
const toRad = (d: number) => (d * Math.PI) / 180;

/** Úhel (°) bodu: 0 = nahoru (20), 90 = doprava (6), po směru hodinových ručiček. */
export function angleOf(p: BoardPoint): number {
  const a = toDeg(Math.atan2(p.x, p.y));
  return (a + 360) % 360;
}

/** Index výseče 0–19 pro úhel (výseč 20 je středěná na 0°, tedy -9° až +9°). */
export function sectorIndex(angle: number): number {
  return Math.floor(((angle + SECTOR_DEG / 2) % 360) / SECTOR_DEG) % 20;
}

function ringOf(r: number): Ring {
  if (r <= BOARD_MM.bull) return 'bull';
  if (r <= BOARD_MM.outerBull) return 'outerBull';
  if (r < BOARD_MM.tripleInner) return 'innerSingle';
  if (r <= BOARD_MM.tripleOuter) return 'triple';
  if (r < BOARD_MM.doubleInner) return 'outerSingle';
  if (r <= BOARD_MM.doubleOuter) return 'double';
  return 'miss';
}

const RING_EDGES = [
  BOARD_MM.bull,
  BOARD_MM.outerBull,
  BOARD_MM.tripleInner,
  BOARD_MM.tripleOuter,
  BOARD_MM.doubleInner,
  BOARD_MM.doubleOuter,
];

/** Bodová hodnota hrotu podle jeho skutečné polohy na terči (mm). */
export function scoreAt(p: BoardPoint): ScoredPoint {
  const radius = Math.hypot(p.x, p.y);
  const angle = angleOf(p);
  const ring = ringOf(radius);
  const idx = sectorIndex(angle);
  const number = SEGMENT_ORDER[idx];

  let dart: Dart;
  let sector: number = number;
  switch (ring) {
    case 'bull':
      dart = { segment: BULL_SEGMENT, multiplier: 2 };
      sector = BULL_SEGMENT;
      break;
    case 'outerBull':
      dart = { segment: BULL_SEGMENT, multiplier: 1 };
      sector = BULL_SEGMENT;
      break;
    case 'triple':
      dart = { segment: number, multiplier: 3 };
      break;
    case 'double':
      dart = { segment: number, multiplier: 2 };
      break;
    case 'miss':
      dart = { segment: 0, multiplier: 1 };
      sector = 0;
      break;
    default:
      dart = { segment: number, multiplier: 1 };
  }

  // Vzdálenost ke kruhovým drátům.
  let wire = Math.min(...RING_EDGES.map((e) => Math.abs(radius - e)));
  // Vzdálenost k radiálním drátům (jen mimo bull, kde radiální dráty nejsou).
  if (radius > BOARD_MM.outerBull) {
    const local = (angle + SECTOR_DEG / 2) % SECTOR_DEG; // 0..18 v rámci výseče
    const degToEdge = Math.min(local, SECTOR_DEG - local);
    wire = Math.min(wire, radius * Math.sin(toRad(degToEdge)));
  }
  return { dart, ring, sector, radius, angle, wireDistance: wire };
}

/** Bod na terči z polárních souřadnic (úhel od 20 po směru hodin, mm). */
export function polar(angleDeg: number, radius: number): BoardPoint {
  const a = toRad(angleDeg);
  return { x: radius * Math.sin(a), y: radius * Math.cos(a) };
}

/** Úhel středu výseče daného čísla. */
export function sectorCenterAngle(number: number): number {
  const i = SEGMENT_ORDER.indexOf(number as (typeof SEGMENT_ORDER)[number]);
  if (i < 0) throw new Error(`Neplatné číslo výseče ${number}`);
  return i * SECTOR_DEG;
}

/**
 * Kalibrační body, které uživatel snadno najde: střed bullu a vnější hrana
 * double ringu uprostřed výsečí 20 (nahoře), 6 (vpravo), 3 (dole), 11 (vlevo).
 */
export const CALIBRATION_POINTS: ReadonlyArray<{ id: string; label: string; board: BoardPoint }> = [
  { id: 'bull', label: 'Střed bullu', board: { x: 0, y: 0 } },
  { id: 'd20', label: 'Vnější hrana double 20 (nahoře)', board: polar(sectorCenterAngle(20), BOARD_MM.doubleOuter) },
  { id: 'd6', label: 'Vnější hrana double 6 (vpravo)', board: polar(sectorCenterAngle(6), BOARD_MM.doubleOuter) },
  { id: 'd3', label: 'Vnější hrana double 3 (dole)', board: polar(sectorCenterAngle(3), BOARD_MM.doubleOuter) },
  { id: 'd11', label: 'Vnější hrana double 11 (vlevo)', board: polar(sectorCenterAngle(11), BOARD_MM.doubleOuter) },
];
