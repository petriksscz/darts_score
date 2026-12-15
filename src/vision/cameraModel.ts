/**
 * Model kamery odvozený z kalibrace (homografie terč → obraz).
 *
 * Homografie roviny terče H = λ·K·[r1 r2 t]. Při známé (nebo odhadnuté) ohniskové vzdálenosti f
 * a středu obrazu jako hlavním bodě z ní lze dopočítat polohu a natočení kamery. Díky tomu víme,
 * kam v obraze z daného místa na terči míří šipka (kolmo z terče ke kameře): letka leží tímto směrem,
 * hrot na opačném konci. To je spolehlivější než šířka šipky (letka může splývat s pozadím).
 */
import { type Mat3, type Pt, invertH } from './homography';

export type Vec3 = [number, number, number];

export interface CameraModel {
  f: number;
  cx: number;
  cy: number;
  /** Rotace (sloupce r1, r2, r3) – terč → kamera. */
  R: [Vec3, Vec3, Vec3];
  t: Vec3;
  /** Znaménko osy z terče, na které je kamera (šipky trčí k ní). */
  side: 1 | -1;
  /** Zda byla f odhadnuta z homografie (jinak výchozí odhad pro telefon). */
  focalEstimated: boolean;
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Odhad f z homografie (ortogonalita r1 ⟂ r2 a |r1| = |r2|); null, když je pohled skoro kolmý. */
export function estimateFocal(boardToImage: Mat3, cx: number, cy: number): number | null {
  // posun hlavního bodu do počátku
  const H = boardToImage;
  const g = (r: number, c: number) => H[r * 3 + c];
  const h = (r: number, c: number) => (r === 0 ? g(0, c) - cx * g(2, c) : r === 1 ? g(1, c) - cy * g(2, c) : g(2, c));
  const [a1, b1, c1] = [h(0, 0), h(1, 0), h(2, 0)];
  const [a2, b2, c2] = [h(0, 1), h(1, 1), h(2, 1)];
  const cands: Array<{ f2: number; w: number }> = [];
  if (Math.abs(c1 * c2) > 1e-14) cands.push({ f2: -(a1 * a2 + b1 * b2) / (c1 * c2), w: Math.abs(c1 * c2) });
  const den = c1 * c1 - c2 * c2;
  if (Math.abs(den) > 1e-14) cands.push({ f2: -(a1 * a1 + b1 * b1 - a2 * a2 - b2 * b2) / den, w: Math.abs(den) });
  const ok = cands.filter((c) => c.f2 > 0).sort((p, q) => q.w - p.w);
  return ok.length ? Math.sqrt(ok[0].f2) : null;
}

/**
 * Sestaví model kamery. Pokud f nelze odhadnout (pohled skoro zpředu) nebo vyjde nesmyslně,
 * použije typickou hodnotu hlavní kamery telefonu (≈ 26 mm ekv. → f ≈ 0,8 × delší strana).
 */
export function cameraFromHomography(boardToImage: Mat3, width: number, height: number, focal?: number): CameraModel {
  const cx = width / 2;
  const cy = height / 2;
  const maxSide = Math.max(width, height);
  let f = focal ?? estimateFocal(boardToImage, cx, cy) ?? NaN;
  let focalEstimated = focal === undefined && Number.isFinite(f);
  if (!(f > 0.4 * maxSide && f < 3 * maxSide)) {
    f = 0.8 * maxSide;
    focalEstimated = false;
  }
  const H = boardToImage;
  const kinv = (c: number): Vec3 => [(H[c] - cx * H[6 + c]) / f, (H[3 + c] - cy * H[6 + c]) / f, H[6 + c]];
  let h1 = kinv(0);
  let h2 = kinv(1);
  let h3 = kinv(2);
  const lam = 2 / (norm(h1) + norm(h2));
  h1 = h1.map((v) => v * lam) as Vec3;
  h2 = h2.map((v) => v * lam) as Vec3;
  h3 = h3.map((v) => v * lam) as Vec3;
  // terč musí být před kamerou (t_z > 0)
  if (h3[2] < 0) {
    h1 = h1.map((v) => -v) as Vec3;
    h2 = h2.map((v) => -v) as Vec3;
    h3 = h3.map((v) => -v) as Vec3;
  }
  const r3 = cross(h1, h2);
  const R: [Vec3, Vec3, Vec3] = [h1, h2, r3.map((v) => v / norm(r3)) as Vec3];
  // poloha kamery v souřadnicích terče: C = −Rᵀ t → z-složka = −r3·t
  const cz = -dot(R[2], h3);
  return { f, cx, cy, R, t: h3, side: cz >= 0 ? 1 : -1, focalEstimated };
}

/** Promítne bod terče (mm; z = výška nad terčem ke straně kamery) do obrazu. */
export function project(cam: CameraModel, x: number, y: number, z: number): Pt {
  const zz = z * cam.side;
  const [r1, r2, r3] = cam.R;
  const X = r1[0] * x + r2[0] * y + r3[0] * zz + cam.t[0];
  const Y = r1[1] * x + r2[1] * y + r3[1] * zz + cam.t[1];
  const Z = r1[2] * x + r2[2] * y + r3[2] * zz + cam.t[2];
  return { x: cam.cx + (cam.f * X) / Z, y: cam.cy + (cam.f * Y) / Z };
}

/**
 * Očekávaný směr šipky v obraze (jednotkový vektor hrot → letka) pro šipku kolmo v bodě terče,
 * a kolik pixelů zabere 10 mm její délky. Pro pohled skoro zpředu je `pxPer10mm` malé → nespolehlivé.
 */
export function dartDirection(cam: CameraModel, boardMm: Pt): { dir: Pt; pxPer10mm: number } {
  const a = project(cam, boardMm.x, boardMm.y, 0);
  const b = project(cam, boardMm.x, boardMm.y, 10);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const n = Math.hypot(dx, dy) || 1;
  return { dir: { x: dx / n, y: dy / n }, pxPer10mm: n };
}

/** Pomůcka pro detektor: obraz (px) → očekávaný směr šipky v obraze. */
export function expectedDirFn(cam: CameraModel, boardToImage: Mat3): (p: Pt) => Pt | null {
  const toBoard = invertH(boardToImage);
  return (p: Pt) => {
    const w = toBoard[6] * p.x + toBoard[7] * p.y + toBoard[8];
    const bm = { x: (toBoard[0] * p.x + toBoard[1] * p.y + toBoard[2]) / w, y: (toBoard[3] * p.x + toBoard[4] * p.y + toBoard[5]) / w };
    const d = dartDirection(cam, bm);
    return d.pxPer10mm >= 1.5 ? d.dir : null;
  };
}

// ---------- syntetická kamera pro testy ----------

/**
 * Fyzická kamera: poloha `pos` (mm, souřadnice terče: x doprava, y nahoru, z od terče k hráči),
 * míří na `target`, ohnisko f (px), obraz w×h. Vrací model i homografii terč → obraz.
 */
export function syntheticCamera(w: number, h: number, f: number, pos: Vec3, target: Vec3 = [0, 0, 0]): { cam: CameraModel; boardToImage: Mat3 } {
  const fwd: Vec3 = [target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]];
  const zc = fwd.map((v) => v / norm(fwd)) as Vec3; // osa z kamery (dopředu)
  // osa y kamery míří v obraze dolů ≈ −y terče
  const down: Vec3 = [0, -1, 0];
  let xc = cross(down, zc);
  xc = xc.map((v) => v / norm(xc)) as Vec3;
  const yc = cross(zc, xc);
  // R: řádky = osy kamery v souřadnicích terče → sloupce r_i = (xc_i, yc_i, zc_i)
  const col = (i: number): Vec3 => [xc[i], yc[i], zc[i]];
  const R: [Vec3, Vec3, Vec3] = [col(0), col(1), col(2)];
  const t: Vec3 = [-dot(xc, pos), -dot(yc, pos), -dot(zc, pos)];
  const cam: CameraModel = { f, cx: w / 2, cy: h / 2, R, t, side: 1, focalEstimated: false };
  const k = (c: Vec3): Vec3 => [f * c[0] + (w / 2) * c[2], f * c[1] + (h / 2) * c[2], c[2]];
  const c1 = k(R[0]);
  const c2 = k(R[1]);
  const c3 = k(t);
  const Hm: Mat3 = [c1[0], c2[0], c3[0], c1[1], c2[1], c3[1], c1[2], c2[2], c3[2]];
  const s = Hm[8];
  return { cam, boardToImage: Hm.map((v) => v / s) as Mat3 };
}
