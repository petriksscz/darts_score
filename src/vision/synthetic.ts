/**
 * Generátor syntetických snímků terče pro automatické testy (a testovací video).
 * Umí perspektivu (homografie terč → obraz), osvětlení, šum a posun kamery.
 * Nenahrazuje skutečné fotky – slouží k ověření matematiky a k regresním testům.
 */
import { BOARD_MM, angleOf, sectorIndex } from './boardGeometry';
import { type Mat3, applyH, invertH } from './homography';

export type RGB = [number, number, number];

const CREAM: RGB = [236, 222, 186];
const BLACK: RGB = [28, 28, 30];
const RED: RGB = [200, 40, 40];
const GREEN: RGB = [30, 140, 70];
const SURROUND: RGB = [20, 20, 22]; // černý okraj s čísly
const WALL: RGB = [150, 140, 128];

/** Barva terče v bodě (mm, y nahoru). */
export function boardColor(x: number, y: number): RGB {
  const r = Math.hypot(x, y);
  if (r <= BOARD_MM.bull) return RED;
  if (r <= BOARD_MM.outerBull) return GREEN;
  if (r > 225) return WALL;
  if (r > BOARD_MM.doubleOuter) return SURROUND;
  const idx = sectorIndex(angleOf({ x, y }));
  const even = idx % 2 === 0; // 20, 18, 13 … černé
  const ring = (r >= BOARD_MM.tripleInner && r <= BOARD_MM.tripleOuter) || r >= BOARD_MM.doubleInner;
  if (ring) return even ? RED : GREEN;
  // tenké dráty (≈1 mm) mezi výsečemi a na kruzích
  return even ? BLACK : CREAM;
}

export interface RenderOptions {
  /** Násobek jasu (světlo). */
  light?: number;
  /** Amplituda šumu 0–255. */
  noise?: number;
  /** Deterministické semínko šumu. */
  seed?: number;
  /** Supersampling (vyhlazení hran). */
  ss?: number;
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

/** Vykreslí RGBA snímek w×h; `boardToImage` mapuje mm terče na pixely. */
export function renderBoard(w: number, h: number, boardToImage: Mat3, o: RenderOptions = {}): Uint8ClampedArray {
  const light = o.light ?? 1;
  const noise = o.noise ?? 0;
  const ss = o.ss ?? 2;
  const rand = rng(o.seed ?? 7);
  const toBoard = invertH(boardToImage);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < ss; sy++)
        for (let sx = 0; sx < ss; sx++) {
          const p = applyH(toBoard, { x: x + (sx + 0.5) / ss - 0.5, y: y + (sy + 0.5) / ss - 0.5 });
          const c = boardColor(p.x, p.y);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      const n = ss * ss;
      const k = (x + y * w) * 4;
      const e = noise ? rand() * noise : 0;
      out[k] = (r / n) * light + e;
      out[k + 1] = (g / n) * light + e;
      out[k + 2] = (b / n) * light + e;
      out[k + 3] = 255;
    }
  }
  return out;
}

/**
 * Typická kamera: terč o průměru ~`scale`·340 px uprostřed snímku, pohled šikmo zdola/zboku.
 * Vrací homografii terč (mm, y nahoru) → obraz (px, y dolů).
 */
export function cameraHomography(
  w: number,
  h: number,
  { scale = 0.85, rotDeg = 0, tiltX = 0, tiltY = 0, cx = w / 2, cy = h / 2 } = {},
): Mat3 {
  const s = (scale * Math.min(w, h)) / 340;
  const r = (rotDeg * Math.PI) / 180;
  const c = Math.cos(r);
  const si = Math.sin(r);
  // perspektiva: w' = 1 + tiltX·x + tiltY·y (x, y v mm)
  return [s * c + cx * tiltX, s * si + cx * tiltY, cx, s * si + cy * tiltX, -s * c + cy * tiltY, cy, tiltX, tiltY, 1];
}

