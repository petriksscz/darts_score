/**
 * Základní zpracování obrazu nad šedotónovými poli (bez DOM, běží i ve Web Workeru a ve Vitestu).
 */

export interface Gray {
  w: number;
  h: number;
  data: Float32Array;
}

export function makeGray(w: number, h: number): Gray {
  return { w, h, data: new Float32Array(w * h) };
}

/** RGBA (ImageData) → jas 0–255 (Rec. 601). */
export function grayFromRGBA(rgba: ArrayLike<number>, w: number, h: number): Gray {
  const g = makeGray(w, h);
  for (let i = 0, j = 0; i < g.data.length; i++, j += 4) g.data[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  return g;
}

/** Velikost gradientu (Sobel). Hrany jsou odolnější vůči změně světla než samotný jas. */
export function gradientMagnitude(g: Gray): Gray {
  const { w, h, data: d } = g;
  const out = makeGray(w, h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = d[i - w + 1] + 2 * d[i + 1] + d[i + w + 1] - d[i - w - 1] - 2 * d[i - 1] - d[i + w - 1];
      const gy = d[i + w - 1] + 2 * d[i + w] + d[i + w + 1] - d[i - w - 1] - 2 * d[i - w] - d[i - w + 1];
      out.data[i] = Math.hypot(gx, gy);
    }
  }
  return out;
}

/** Normalizovaná korelace a(x, y) ~ b(x + dx, y + dy) v překryvu (bez okraje `margin`). */
export function nccAt(a: Gray, b: Gray, dx: number, dy: number, margin: number): number {
  const { w, h } = a;
  let n = 0;
  let sa = 0;
  let sb = 0;
  let saa = 0;
  let sbb = 0;
  let sab = 0;
  for (let y = margin; y < h - margin; y++) {
    const yb = y + dy;
    if (yb < 0 || yb >= h) continue;
    for (let x = margin; x < w - margin; x++) {
      const xb = x + dx;
      if (xb < 0 || xb >= w) continue;
      const va = a.data[y * w + x];
      const vb = b.data[yb * w + xb];
      n++;
      sa += va;
      sb += vb;
      saa += va * va;
      sbb += vb * vb;
      sab += va * vb;
    }
  }
  if (n === 0) return 0;
  const cov = sab - (sa * sb) / n;
  const va = saa - (sa * sa) / n;
  const vb = sbb - (sb * sb) / n;
  return va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : 0;
}

export interface ShiftEstimate {
  dx: number;
  dy: number;
  /** Korelace při nejlepším posunu. */
  best: number;
  /** Korelace bez posunu. */
  atZero: number;
}

/** Hledá posun obrazu `cur` vůči `ref` v rozsahu ±maxShift px (hrubá síla, malé obrázky). */
export function estimateShift(ref: Gray, cur: Gray, maxShift: number): ShiftEstimate {
  if (ref.w !== cur.w || ref.h !== cur.h) throw new Error('Rozdílná velikost obrázků');
  const atZero = nccAt(ref, cur, 0, 0, maxShift);
  let best = atZero;
  let bx = 0;
  let by = 0;
  for (let dy = -maxShift; dy <= maxShift; dy++) {
    for (let dx = -maxShift; dx <= maxShift; dx++) {
      if (dx === 0 && dy === 0) continue;
      const c = nccAt(ref, cur, dx, dy, maxShift);
      if (c > best + 1e-9) {
        best = c;
        bx = dx;
        by = dy;
      }
    }
  }
  return { dx: bx, dy: by, best, atZero };
}

/** Kompaktní uložení (0–255) pro localStorage. */
export function encodeGray(g: Gray): string {
  let max = 0;
  for (const v of g.data) if (v > max) max = v;
  const bytes = new Uint8Array(g.data.length);
  const k = max > 0 ? 255 / max : 0;
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(g.data[i] * k);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `${g.w}x${g.h}:${btoa(s)}`;
}

export function decodeGray(s: string): Gray | null {
  const m = /^(\d+)x(\d+):(.*)$/s.exec(s);
  if (!m) return null;
  const w = +m[1];
  const h = +m[2];
  const bin = atob(m[3]);
  if (bin.length !== w * h) return null;
  const g = makeGray(w, h);
  for (let i = 0; i < bin.length; i++) g.data[i] = bin.charCodeAt(i);
  return g;
}
