/**
 * Automatické zpřesnění kalibrace podle obrazu terče.
 *
 * Z hrubé kalibrace (5 ťuknutých bodů) se v obraze hledají skutečné hrany:
 *  – kruhové: vnitřní/vnější okraj triple (99/107 mm) a double (162/170 mm) – barevné (červená/zelená)
 *    kroužky mají vysokou sytost, okolí (černá/krémová/okraj) nízkou;
 *  – radiální: hranice výsečí v single polích – střídání černá ↔ krémová (jas).
 * Nalezené body se iterativně prokládají homografií (ICP: bod → nejbližší bod kružnice/paprsku),
 * odlehlé body se zahazují. Výsledkem je přesnější homografie a odhad, zda uživatel neťukl vedle.
 */
import { BOARD_MM, SECTOR_DEG, angleOf, polar } from './boardGeometry';
import { type Mat3, type Pt, applyH, computeHomography, invertH } from './homography';
import { type Gray, makeGray } from './image';

export interface RgbaImage {
  w: number;
  h: number;
  data: ArrayLike<number>;
}

export interface RefineResult {
  imageToBoard: Mat3;
  boardToImage: Mat3;
  /** Počet použitých hran (kruhové / radiální). */
  ringEdges: number;
  wireEdges: number;
  /** RMS odchylka hran od modelu terče (mm). */
  rmsMm: number;
  /** Jak daleko (mm) od správného místa uživatel ťukl jednotlivé body. */
  userErrorMm: number[];
  /** Nalezené hrany v obraze (pro vykreslení). */
  edges: Pt[];
}

function channelMaps(img: RgbaImage): { sat: Gray; lum: Gray } {
  const sat = makeGray(img.w, img.h);
  const lum = makeGray(img.w, img.h);
  const d = img.data;
  for (let i = 0, j = 0; i < sat.data.length; i++, j += 4) {
    const r = d[j];
    const g = d[j + 1];
    const b = d[j + 2];
    sat.data[i] = Math.max(r, g, b) - Math.min(r, g, b);
    lum.data[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }
  return { sat, lum };
}

function sample(g: Gray, x: number, y: number): number {
  if (x < 0 || y < 0 || x > g.w - 2 || y > g.h - 2) return NaN;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * g.w + x0;
  const d = g.data;
  return (d[i] * (1 - fx) + d[i + 1] * fx) * (1 - fy) + (d[i + g.w] * (1 - fx) + d[i + g.w + 1] * fx) * fy;
}

/**
 * Najde hranu na profilu (vzorky po `step`), kde hodnota roste ve směru `sign`.
 * Vrací posun v jednotkách profilu (sub-vzorkově) nebo null, pokud je kontrast malý.
 */
function findEdge(v: number[], sign: 1 | -1, minGrad: number): number | null {
  const K = 2; // derivace přes ±2 vzorky
  let best = -Infinity;
  let bi = -1;
  const d: number[] = new Array(v.length).fill(NaN);
  for (let j = K; j < v.length - K; j++) {
    const g = sign * (v[j + K] - v[j - K]);
    d[j] = g;
    if (g > best) {
      best = g;
      bi = j;
    }
  }
  if (bi < 0 || !(best >= minGrad) || bi === K || bi === v.length - K - 1) return null;
  const a = d[bi - 1];
  const c = d[bi + 1];
  const den = a - 2 * best + c;
  const off = den < 0 ? (0.5 * (a - c)) / den : 0;
  return bi + Math.max(-0.5, Math.min(0.5, off));
}

const RING_EDGES: Array<{ r: number; sign: 1 | -1 }> = [
  { r: BOARD_MM.tripleInner, sign: 1 },
  { r: BOARD_MM.tripleOuter, sign: -1 },
  { r: BOARD_MM.doubleInner, sign: 1 },
  { r: BOARD_MM.doubleOuter, sign: -1 },
];
const WIRE_RADII = [55, 75, 125, 145];

interface Pair {
  img: Pt;
  kind: 'ring' | 'wire';
  /** poloměr kružnice nebo úhel paprsku */
  target: number;
}

function detectEdges(maps: { sat: Gray; lum: Gray }, boardToImage: Mat3, winMm: number): Pair[] {
  const pairs: Pair[] = [];
  const step = 0.25; // mm
  // kruhové hrany: 3 paprsky na výseč (mimo dráty na ±9°)
  for (let i = 0; i < 20; i++) {
    for (const da of [-4.5, 0, 4.5]) {
      const a = i * SECTOR_DEG + da;
      for (const e of RING_EDGES) {
        const v: number[] = [];
        const pts: Pt[] = [];
        for (let r = e.r - winMm; r <= e.r + winMm + 1e-9; r += step) {
          const p = applyH(boardToImage, polar(a, r));
          pts.push(p);
          v.push(sample(maps.sat, p.x, p.y));
        }
        if (v.some(Number.isNaN)) continue;
        const j = findEdge(v, e.sign, 18);
        if (j === null) continue;
        const j0 = Math.floor(j);
        const f = j - j0;
        const p0 = pts[j0];
        const p1 = pts[Math.min(j0 + 1, pts.length - 1)];
        pairs.push({ img: { x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f }, kind: 'ring', target: e.r });
      }
    }
  }
  // radiální hrany (dráty mezi výsečemi) v single polích
  for (let k = 0; k < 20; k++) {
    const b = k * SECTOR_DEG + SECTOR_DEG / 2;
    const sign: 1 | -1 = k % 2 === 0 ? 1 : -1; // sudé výseče (20, 18, …) jsou černé
    for (const r of WIRE_RADII) {
      const winDeg = Math.min(7, ((winMm / r) * 180) / Math.PI);
      const stepDeg = ((step / r) * 180) / Math.PI;
      const v: number[] = [];
      const pts: Pt[] = [];
      for (let a = b - winDeg; a <= b + winDeg + 1e-9; a += stepDeg) {
        const p = applyH(boardToImage, polar(a, r));
        pts.push(p);
        v.push(sample(maps.lum, p.x, p.y));
      }
      if (v.some(Number.isNaN)) continue;
      const j = findEdge(v, sign, 30);
      if (j === null) continue;
      const j0 = Math.floor(j);
      const f = j - j0;
      const p0 = pts[j0];
      const p1 = pts[Math.min(j0 + 1, pts.length - 1)];
      pairs.push({ img: { x: p0.x + (p1.x - p0.x) * f, y: p0.y + (p1.y - p0.y) * f }, kind: 'wire', target: b });
    }
  }
  return pairs;
}

/** Nejbližší bod modelu terče k bodu q (mm) pro danou hranu. */
function closest(q: Pt, p: Pair): Pt {
  if (p.kind === 'ring') {
    const r = Math.hypot(q.x, q.y) || 1;
    return { x: (q.x / r) * p.target, y: (q.y / r) * p.target };
  }
  // průmět na paprsek pod úhlem target
  const u = polar(p.target, 1);
  const t = q.x * u.x + q.y * u.y;
  return { x: u.x * t, y: u.y * t };
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1] : 0;
}

/**
 * Zpřesní kalibraci. `userPoints`/`userBoard` = ťuknuté body (px) a jejich správná poloha (mm).
 * Vrací null, pokud v obraze není dost spolehlivých hran (pak zůstává ruční kalibrace).
 */
export function refineCalibration(img: RgbaImage, imageToBoard: Mat3, userPoints: readonly Pt[], userBoard: readonly Pt[]): RefineResult | null {
  const maps = channelMaps(img);
  let H = imageToBoard;
  let used: Pair[] = [];
  let rms = Infinity;
  const windows = [16, 10, 6, 4, 3, 3];
  for (const win of windows) {
    let Hinv: Mat3;
    try {
      Hinv = invertH(H);
    } catch {
      return null;
    }
    const pairs = detectEdges(maps, Hinv, win);
    // ICP: několik kroků proložení se zahazováním odlehlých bodů
    let cur = pairs;
    for (let it = 0; it < 3; it++) {
      if (cur.length < 12) return null;
      const res = cur.map((p) => {
        const q = applyH(H, p.img);
        const c = closest(q, p);
        return Math.hypot(q.x - c.x, q.y - c.y);
      });
      const lim = Math.max(1.2, 3 * median(res));
      cur = cur.filter((_, i) => res[i] <= lim);
      if (cur.length < 12) return null;
      const src = cur.map((p) => p.img);
      const dst = cur.map((p) => closest(applyH(H, p.img), p));
      try {
        H = computeHomography(src, dst);
      } catch {
        return null;
      }
    }
    used = cur;
    const res = cur.map((p) => {
      const q = applyH(H, p.img);
      const c = closest(q, p);
      return (q.x - c.x) ** 2 + (q.y - c.y) ** 2;
    });
    rms = Math.sqrt(res.reduce((a, b) => a + b, 0) / res.length);
  }

  const ring = used.filter((p) => p.kind === 'ring');
  const wire = used.filter((p) => p.kind === 'wire');
  // pokrytí: kruhové hrany aspoň ve 3 kvadrantech, dost radiálních hran (určují natočení)
  const quadrants = new Set(ring.map((p) => Math.floor(angleOf(applyH(H, p.img)) / 90)));
  if (ring.length < 40 || wire.length < 10 || quadrants.size < 3 || rms > 2.5) return null;

  const boardToImage = invertH(H);
  const userErrorMm = userPoints.map((p, i) => {
    const q = applyH(H, p);
    return Math.hypot(q.x - userBoard[i].x, q.y - userBoard[i].y);
  });
  return { imageToBoard: H, boardToImage, ringEdges: ring.length, wireEdges: wire.length, rmsMm: rms, userErrorMm, edges: used.map((p) => p.img) };
}
