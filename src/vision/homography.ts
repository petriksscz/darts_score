/**
 * Homografie (perspektivní transformace roviny) – 3×3 matice H, p' ~ H·p.
 * Výpočet metodou DLT s normalizací (Hartley) a nejmenšími čtverci pro ≥ 4 body.
 * Bez závislostí, deterministické, testované.
 */

export type Mat3 = [number, number, number, number, number, number, number, number, number];

export interface Pt {
  x: number;
  y: number;
}

export function applyH(h: Mat3, p: Pt): Pt {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

export function multiplyH(a: Mat3, b: Mat3): Mat3 {
  const r = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r as Mat3;
}

export function invertH(m: Mat3): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) throw new Error('Singulární homografie');
  const inv = [
    A, -(b * i - c * h), b * f - c * e,
    B, a * i - c * g, -(a * f - c * d),
    C, -(a * h - b * g), a * e - b * d,
  ].map((v) => v / det);
  return inv as Mat3;
}

/** Normalizace bodů: těžiště do 0, průměrná vzdálenost √2 (zlepšuje numerickou stabilitu DLT). */
function normalization(pts: readonly Pt[]): Mat3 {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const d = pts.reduce((s, p) => s + Math.hypot(p.x - cx, p.y - cy), 0) / pts.length || 1;
  const k = Math.SQRT2 / d;
  return [k, 0, -k * cx, 0, k, -k * cy, 0, 0, 1];
}

/** Řešení soustavy A·x = b Gaussovou eliminací s pivotací. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    if (Math.abs(M[piv][col]) < 1e-12) throw new Error('Degenerované body (např. 3 na jedné přímce)');
    [M[col], M[piv]] = [M[piv], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/**
 * Homografie z ≥ 4 dvojic bodů (src → dst). Pro > 4 bodů nejmenší čtverce
 * (normální rovnice, h33 = 1). Body nesmí ležet 3 na jedné přímce.
 */
export function computeHomography(src: readonly Pt[], dst: readonly Pt[]): Mat3 {
  if (src.length !== dst.length || src.length < 4) throw new Error('Potřeba alespoň 4 dvojice bodů');
  const Ts = normalization(src);
  const Td = normalization(dst);
  const s = src.map((p) => applyH(Ts, p));
  const d = dst.map((p) => applyH(Td, p));

  // Každý bod dává 2 rovnice pro 8 neznámých (h33 = 1).
  const rows: number[][] = [];
  const rhs: number[] = [];
  s.forEach((p, i) => {
    const q = d[i];
    rows.push([p.x, p.y, 1, 0, 0, 0, -q.x * p.x, -q.x * p.y]);
    rhs.push(q.x);
    rows.push([0, 0, 0, p.x, p.y, 1, -q.y * p.x, -q.y * p.y]);
    rhs.push(q.y);
  });
  // Normální rovnice AᵀA h = Aᵀb
  const AtA = Array.from({ length: 8 }, () => new Array<number>(8).fill(0));
  const Atb = new Array<number>(8).fill(0);
  rows.forEach((r, k) => {
    for (let i = 0; i < 8; i++) {
      Atb[i] += r[i] * rhs[k];
      for (let j = 0; j < 8; j++) AtA[i][j] += r[i] * r[j];
    }
  });
  const h = solve(AtA, Atb);
  const Hn: Mat3 = [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
  // Denormalizace: H = Td⁻¹ · Hn · Ts
  const H = multiplyH(multiplyH(invertH(Td), Hn), Ts);
  const k = H[8];
  return H.map((v) => v / k) as Mat3;
}

/** Průměrná a maximální chyba zpětné projekce (v jednotkách dst) – kontrola kvality kalibrace. */
export function reprojectionError(h: Mat3, src: readonly Pt[], dst: readonly Pt[]): { mean: number; max: number } {
  const errs = src.map((p, i) => {
    const q = applyH(h, p);
    return Math.hypot(q.x - dst[i].x, q.y - dst[i].y);
  });
  return { mean: errs.reduce((a, b) => a + b, 0) / errs.length, max: Math.max(...errs) };
}
