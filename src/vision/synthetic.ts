/**
 * Generátor syntetických snímků terče pro automatické testy (a testovací video).
 * Umí perspektivu (homografie terč → obraz), osvětlení, šum a posun kamery.
 * Nenahrazuje skutečné fotky – slouží k ověření matematiky a k regresním testům.
 */
import { BOARD_MM, angleOf, sectorIndex } from './boardGeometry';
import { type CameraModel, type Vec3, project } from './cameraModel';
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


export interface DartLook {
  /** Barva letky. */
  flight?: RGB;
  /** Barva těla (barrel). */
  barrel?: RGB;
  /** Celková délka v px (hrot → konec letky). */
  length?: number;
  /** Šířka těla v px. */
  width?: number;
  /** Vrhnout stín (posun v px). */
  shadow?: { dx: number; dy: number } | null;
  /** Nakreslit jen ztmavení tvaru šipky (stín). */
  shadeOnly?: boolean;
}

/**
 * Nakreslí šipku do RGBA snímku: `tip` = místo vpichu (px), `dir` = úhel (°) směru od hrotu k letce
 * v obraze (0 = doprava, 90 = dolů). Profil: hrot → tělo → násadka → letka.
 */
export function drawDart(rgba: Uint8ClampedArray, w: number, h: number, tip: { x: number; y: number }, dirDeg: number, look: DartLook = {}) {
  const L = look.length ?? 120;
  const bw = look.width ?? 7;
  const flight = look.flight ?? [40, 90, 220];
  const barrel = look.barrel ?? [70, 70, 75];
  const ux = Math.cos((dirDeg * Math.PI) / 180);
  const uy = Math.sin((dirDeg * Math.PI) / 180);
  // úseky: [od, do, šířka na začátku, šířka na konci, barva] v násobcích L
  const parts: Array<[number, number, number, number, RGB]> = [
    [0, 0.08, 0.8, 1.6, [205, 205, 210]], // ocelový hrot
    [0.08, 0.45, bw, bw, barrel],
    [0.45, 0.68, 2.6, 2.6, [25, 25, 25]], // násadka
    [0.68, 1, bw * 0.8, bw * 3.4, flight],
  ];
  const widthAt = (s: number): [number, RGB] | null => {
    for (const [a, b, w0, w1, c] of parts) {
      if (s >= a * L && s <= b * L) {
        const f = (s - a * L) / Math.max(1e-6, (b - a) * L);
        return [w0 + (w1 - w0) * f, c];
      }
    }
    return null;
  };
  const paint = (ox: number, oy: number, shade: boolean) => {
    const minX = Math.max(0, Math.floor(Math.min(tip.x, tip.x + ux * L) + ox - bw * 3));
    const maxX = Math.min(w - 1, Math.ceil(Math.max(tip.x, tip.x + ux * L) + ox + bw * 3));
    const minY = Math.max(0, Math.floor(Math.min(tip.y, tip.y + uy * L) + oy - bw * 3));
    const maxY = Math.min(h - 1, Math.ceil(Math.max(tip.y, tip.y + uy * L) + oy + bw * 3));
    for (let y = minY; y <= maxY; y++)
      for (let x = minX; x <= maxX; x++) {
        const px = x - tip.x - ox;
        const py = y - tip.y - oy;
        const s = px * ux + py * uy;
        const t = Math.abs(-px * uy + py * ux);
        const wc = widthAt(s);
        if (!wc) continue;
        const cover = Math.max(0, Math.min(1, wc[0] / 2 - t + 0.5));
        if (cover <= 0) continue;
        const k = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const target = shade ? rgba[k + c] * 0.6 : wc[1][c];
          rgba[k + c] = rgba[k + c] * (1 - cover) + target * cover;
        }
      }
  };
  if (look.shadow) paint(look.shadow.dx, look.shadow.dy, true);
  paint(0, 0, !!look.shadeOnly);
}

/** Přidá šum do kopie snímku (simulace šumu kamery mezi snímky). */
export function withNoise(rgba: Uint8ClampedArray, amp: number, seed: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba);
  if (!amp) return out;
  const r = rng(seed);
  for (let i = 0; i < out.length; i += 4) {
    const e = r() * amp;
    out[i] += e;
    out[i + 1] += e;
    out[i + 2] += e;
  }
  return out;
}

export interface Dart3D {
  /** Místo vpichu na terči (mm). */
  tip: { x: number; y: number };
  /** Odklon šipky od kolmice (stupně) ve směru x a y terče. Šipky obvykle trčí lehce nahoru. */
  tiltX?: number;
  tiltY?: number;
  /** Viditelná délka šipky nad terčem (mm). */
  lengthMm?: number;
  flight?: RGB;
  barrel?: RGB;
}

/**
 * Šipka ve 3D promítnutá fyzickou kamerou; stín dopadá z místa vpichu ve směru světla `light`
 * (vektor šíření světla, z < 0 = ke terči).
 */
export function drawDart3D(rgba: Uint8ClampedArray, w: number, h: number, cam: CameraModel, d: Dart3D, light: Vec3 | null = null) {
  const L = d.lengthMm ?? 115;
  const tx = Math.tan(((d.tiltX ?? 0) * Math.PI) / 180);
  const ty = Math.tan(((d.tiltY ?? 0) * Math.PI) / 180);
  const n = Math.hypot(tx, ty, 1);
  const dir: Vec3 = [tx / n, ty / n, 1 / n];
  const tip = project(cam, d.tip.x, d.tip.y, 0);
  const tail3: Vec3 = [d.tip.x + dir[0] * L, d.tip.y + dir[1] * L, dir[2] * L];
  const tail = project(cam, tail3[0], tail3[1], tail3[2]);
  const ref = project(cam, d.tip.x + 1, d.tip.y, 0);
  const pxPerMm = Math.hypot(ref.x - tip.x, ref.y - tip.y);
  const width = Math.max(2, 7 * pxPerMm);
  if (light && light[2] < 0) {
    const s = -tail3[2] / light[2];
    const sh = project(cam, tail3[0] + light[0] * s, tail3[1] + light[1] * s, 0);
    const len = Math.hypot(sh.x - tip.x, sh.y - tip.y);
    if (len > 3) drawDart(rgba, w, h, tip, (Math.atan2(sh.y - tip.y, sh.x - tip.x) * 180) / Math.PI, { length: len, width, shadeOnly: true });
  }
  const len = Math.hypot(tail.x - tip.x, tail.y - tip.y);
  drawDart(rgba, w, h, tip, (Math.atan2(tail.y - tip.y, tail.x - tip.x) * 180) / Math.PI, {
    length: len,
    width,
    flight: d.flight,
    barrel: d.barrel,
  });
  return { tip, tail };
}

/**
 * Simulace videa z kamery: převod do YUV, barevná složka v polovičním rozlišení (4:2:0)
 * a zpět do RGB – rozmaže barvy na hranách jako skutečný videostream.
 */
export function simulateVideo(rgba: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2) {
      let u = 0;
      let v = 0;
      let n = 0;
      for (let dy = 0; dy < 2 && y + dy < h; dy++)
        for (let dx = 0; dx < 2 && x + dx < w; dx++) {
          const k = ((y + dy) * w + x + dx) * 4;
          const r = rgba[k];
          const g = rgba[k + 1];
          const b = rgba[k + 2];
          u += -0.1687 * r - 0.3313 * g + 0.5 * b;
          v += 0.5 * r - 0.4187 * g - 0.0813 * b;
          n++;
        }
      u /= n;
      v /= n;
      for (let dy = 0; dy < 2 && y + dy < h; dy++)
        for (let dx = 0; dx < 2 && x + dx < w; dx++) {
          const k = ((y + dy) * w + x + dx) * 4;
          const Y = 0.299 * rgba[k] + 0.587 * rgba[k + 1] + 0.114 * rgba[k + 2];
          out[k] = Y + 1.402 * v;
          out[k + 1] = Y - 0.344 * u - 0.714 * v;
          out[k + 2] = Y + 1.772 * u;
          out[k + 3] = 255;
        }
    }
  return out;
}
