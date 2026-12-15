/**
 * Kalibrace kamery: 5 bodů ťuknutých v obraze ↔ známé body terče → homografie obraz → terč (mm).
 * Ověřuje konzistenci bodů, orientaci (záměna 6 ↔ 11) a ukládá se do localStorage.
 */
import { CALIBRATION_POINTS } from './boardGeometry';
import { type Mat3, type Pt, applyH, computeHomography, invertH, multiplyH, reprojectionError } from './homography';
import { type Gray, decodeGray, encodeGray, estimateShift } from './image';

export interface Calibration {
  version: 1;
  /** Rozlišení videa, ve kterém byly body zadány. */
  width: number;
  height: number;
  /** Body v pixelech videa, pořadí jako CALIBRATION_POINTS. */
  points: Pt[];
  /** obraz (px) → terč (mm). */
  imageToBoard: Mat3;
  /** terč (mm) → obraz (px). */
  boardToImage: Mat3;
  /** Průměrná / max chyba bodů po proložení (mm). */
  errorMean: number;
  errorMax: number;
  createdAt: number;
  /** Výsledek automatického zpřesnění podle hran terče (null = jen ruční body). */
  refined: { ringEdges: number; wireEdges: number; rmsMm: number } | null;
  /** Otisk hran scény (pro detekci posunu kamery). */
  fingerprint: string | null;
}

export type CalibrationCheck =
  | { ok: true; imageToBoard: Mat3; boardToImage: Mat3; errorMean: number; errorMax: number; warning: string | null }
  | { ok: false; error: string };

/** Max. přípustná chyba proložení (mm). Nad ní je některý bod zjevně špatně. */
export const MAX_ERROR_MM = 6;
/** Nad tímto prahem kalibraci přijmeme, ale upozorníme. */
export const WARN_ERROR_MM = 3;

function cross(a: Pt, b: Pt, c: Pt): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

export function checkCalibration(points: readonly Pt[]): CalibrationCheck {
  if (points.length !== CALIBRATION_POINTS.length) return { ok: false, error: 'Zadejte všech 5 bodů.' };
  const board = CALIBRATION_POINTS.map((c) => c.board);
  // Orientace: v terči (y nahoru) jde 20 → 6 → 3 po směru hodin; v obraze (y dolů) musí znaménko vyjít opačně.
  const sImg = cross(points[1], points[2], points[3]);
  const sBoard = cross(board[1], board[2], board[3]);
  if (sImg === 0 || Math.sign(sImg) === Math.sign(sBoard))
    return { ok: false, error: 'Body jsou zrcadlově – nezaměnili jste 6 (vpravo) a 11 (vlevo)?' };
  let imageToBoard: Mat3;
  let boardToImage: Mat3;
  try {
    imageToBoard = computeHomography(points, board);
    boardToImage = invertH(imageToBoard);
  } catch {
    return { ok: false, error: 'Body leží příliš blízko u sebe nebo na jedné přímce.' };
  }
  // střed musí ležet uvnitř čtyřúhelníku okrajů
  const quad = [points[1], points[2], points[3], points[4]];
  const signs = quad.map((p, i) => Math.sign(cross(p, quad[(i + 1) % 4], points[0])));
  if (!signs.every((s) => s === signs[0])) return { ok: false, error: 'Střed bullu musí ležet mezi čtyřmi okrajovými body.' };

  const { mean, max } = reprojectionError(imageToBoard, points, board);
  if (max > MAX_ERROR_MM)
    return { ok: false, error: `Body si neodpovídají (chyba ${max.toFixed(1)} mm). Zkontrolujte, že jste ťukli ve správném pořadí a přesně na vnější hranu double.` };
  return {
    ok: true,
    imageToBoard,
    boardToImage,
    errorMean: mean,
    errorMax: max,
    warning: max > WARN_ERROR_MM ? `Kalibrace je méně přesná (chyba ${max.toFixed(1)} mm). Zkuste body doladit.` : null,
  };
}

export function buildCalibration(
  width: number,
  height: number,
  points: Pt[],
  fingerprint: Gray | null,
  refined: { imageToBoard: Mat3; ringEdges: number; wireEdges: number; rmsMm: number } | null = null,
): Calibration | null {
  const c = checkCalibration(points);
  if (!c.ok) return null;
  const imageToBoard = refined?.imageToBoard ?? c.imageToBoard;
  return {
    version: 1,
    width,
    height,
    points: points.map((p) => ({ x: p.x, y: p.y })),
    imageToBoard,
    boardToImage: invertH(imageToBoard),
    errorMean: refined ? refined.rmsMm : c.errorMean,
    errorMax: refined ? refined.rmsMm : c.errorMax,
    refined: refined ? { ringEdges: refined.ringEdges, wireEdges: refined.wireEdges, rmsMm: refined.rmsMm } : null,
    createdAt: Date.now(),
    fingerprint: fingerprint ? encodeGray(fingerprint) : null,
  };
}

/** Přizpůsobí kalibraci jinému rozlišení se stejným poměrem stran (např. 1280×720 → 1920×1080). */
export function adaptToResolution(cal: Calibration, width: number, height: number): Calibration | null {
  if (cal.width === width && cal.height === height) return cal;
  if (Math.abs(cal.width / cal.height - width / height) > 0.01) return null;
  const k = width / cal.width;
  const points = cal.points.map((p) => ({ x: p.x * k, y: p.y * k }));
  // obraz' = k · obraz  →  (obraz' → terč) = (obraz → terč) · diag(1/k, 1/k, 1)
  const imageToBoard = multiplyH(cal.imageToBoard, [1 / k, 0, 0, 0, 1 / k, 0, 0, 0, 1]);
  return { ...cal, width, height, points, imageToBoard, boardToImage: invertH(imageToBoard) };
}

/** Pixel videa → milimetry na terči. */
export function imageToBoardMm(cal: Calibration, p: Pt): Pt {
  return applyH(cal.imageToBoard, p);
}

// ---------- detekce posunu kamery ----------

export type MoveVerdict = 'stable' | 'moved' | 'blocked';

export interface MoveCheck {
  verdict: MoveVerdict;
  dx: number;
  dy: number;
  correlation: number;
}

/**
 * Porovná hrany aktuální scény s otiskem z kalibrace.
 * – posun ≥ 2 px (na ~192 px široké zmenšenině ≈ 1 % šířky) s výrazně lepší korelací → kamera se pohnula;
 * – nízká korelace bez jasného posunu → něco zakrývá výhled (hráč před kamerou) nebo velká změna.
 * Prahy jsou výchozí odhad – doladí se na skutečných záznamech (fáze 8).
 */
export function checkMovement(reference: Gray, current: Gray, maxShift = 6): MoveCheck {
  const s = estimateShift(reference, current, maxShift);
  const moved = Math.max(Math.abs(s.dx), Math.abs(s.dy)) >= 2 && s.best - s.atZero > 0.05;
  const verdict: MoveVerdict = moved ? 'moved' : s.atZero < 0.35 ? 'blocked' : 'stable';
  return { verdict, dx: s.dx, dy: s.dy, correlation: moved ? s.best : s.atZero };
}

export function fingerprintOf(cal: Calibration): Gray | null {
  return cal.fingerprint ? decodeGray(cal.fingerprint) : null;
}

// ---------- uložení ----------

const KEY = 'darts-scorer:camera-calibration:v1';

export function loadCalibration(): Calibration | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Calibration;
    if (c.version !== 1 || !Array.isArray(c.points) || c.points.length !== CALIBRATION_POINTS.length) return null;
    if (!Array.isArray(c.imageToBoard) || c.imageToBoard.length !== 9 || !checkCalibration(c.points).ok) return null;
    return { ...c, refined: c.refined ?? null };
  } catch {
    return null;
  }
}

export function saveCalibration(c: Calibration | null): void {
  try {
    if (c) localStorage.setItem(KEY, JSON.stringify(c));
    else localStorage.removeItem(KEY);
  } catch {
    /* plné úložiště / anonymní režim – kalibrace jen do zavření */
  }
}
