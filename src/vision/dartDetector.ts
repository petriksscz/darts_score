/**
 * Detekce zapíchnutých šipek porovnáváním snímků (bez DOM, testovatelné, připravené pro Web Worker).
 *
 * Princip:
 *  1. Pohyb: rozdíl po sobě jdoucích snímků. Šipka v letu / ruka = pohyb.
 *  2. Ustálení: `settleFrames` snímků bez pohybu.
 *  3. Rozdíl ustáleného snímku proti referenci (terč před hodem) → maska změny → shluky.
 *  4. Každý shluk tvaru šipky = nová šipka. Osa z PCA, užší konec = hrot (letka je široká).
 *  5. Reference se posune na aktuální snímek → stejná šipka se nezapočítá dvakrát.
 *  6. Návrat k prázdnému terči (stav na začátku návštěvy) = šipky vytaženy.
 *
 * Všechny souřadnice jsou v pixelech zpracovávaného snímku (výřez kolem terče).
 */
import type { Pt } from './homography';

export interface RgbaFrame {
  w: number;
  h: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface DetectorOptions {
  /** 1 = sledovaná oblast (terč + okolí pro letky). Bez masky celý snímek. */
  mask?: Uint8Array | null;
  /** Součet |ΔR|+|ΔG|+|ΔB| pro „pohyb“ mezi snímky. */
  motionDiff?: number;
  /** Podíl pixelů oblasti, nad kterým je to pohyb. */
  motionFrac?: number;
  /** Kolik snímků bez pohybu = ustáleno. */
  settleFrames?: number;
  /** Součet |ΔRGB| pro „změněný pixel“ proti referenci. */
  changeDiff?: number;
  /** Minimální plocha šipky (px). */
  minDartArea?: number;
  /** Shluky blíž než tato vzdálenost (px) patří k jedné šipce (hrot/tělo/letka bývají rozdělené). */
  mergeDist?: number;
  /** Nad tímto podílem změněné oblasti nejde o šipku (osoba před terčem, změna světla). */
  maxChangeFrac?: number;
  /** Pod tímto podílem změn proti prázdnému terči = šipky vytaženy. */
  clearFrac?: number;
  /** Očekávaný směr hrot → letka v daném bodě obrazu (z modelu kamery), null = neznámý. */
  expectedDir?: ((p: Pt) => Pt | null) | null;
}

export interface DartBlob {
  /** Odhadnutý hrot (místo vpichu). */
  tip: Pt;
  /** Nejvzdálenější možná poloha hrotu po ose (slabě viditelný ocelový hrot) – úsek tip→tipFar je nejistý. */
  tipFar: Pt;
  /** Druhý konec (letka). */
  tail: Pt;
  area: number;
  /** Poměr délky a šířky (štíhlost). */
  elongation: number;
  /** Šířka u letky / šířka u hrotu – čím větší, tím jistější určení konce s hrotem. */
  widthRatio: number;
  /** 0–1: jistota, že jde o šipku a hrot je správně. */
  confidence: number;
  /** Podle čeho byl určen konec s hrotem. */
  tipBy: 'geometry' | 'width' | 'border' | 'prior' | 'weak';
  bbox: { x0: number; y0: number; x1: number; y1: number };
  /** Hrot leží u dříve zapíchnuté šipky – mohl být zakrytý, výsledek je méně jistý. */
  occluded: boolean;
}

export type DetectorEvent =
  | { type: 'motion' }
  | { type: 'darts'; darts: DartBlob[] }
  | { type: 'nothing' }
  | { type: 'cleared' }
  | { type: 'big-change'; changedFrac: number };

export type DetectorPhase = 'init' | 'still' | 'moving';

const DEF = {
  motionDiff: 45,
  motionFrac: 0.0012,
  settleFrames: 3,
  changeDiff: 55,
  minDartArea: 40,
  mergeDist: 18,
  maxChangeFrac: 0.08,
  clearFrac: 0.0025,
};

export class DartDetector {
  private o: typeof DEF;
  private mask: Uint8Array | null;
  private expectedDir: ((p: Pt) => Pt | null) | null;
  private maskArea: number;
  private prev: RgbaFrame | null = null;
  private reference: RgbaFrame | null = null;
  private empty: RgbaFrame | null = null;
  private still = 0;
  private moving = false;
  /** Šipek od posledního prázdného terče. */
  dartsOnBoard = 0;
  /** Pixely šipek, které už v terči jsou (pro odhad zakrytí). */
  private occupied: Uint8Array | null = null;
  phase: DetectorPhase = 'init';
  /** Naučený směr hrot → letka (jednotkový vektor) z jistých detekcí; kamera je statická, šipky míří podobně. */
  dirPrior: Pt | null = null;
  /** Poslední maska změny (pro ladicí vykreslení). */
  lastChange: Uint8Array | null = null;

  constructor(
    readonly w: number,
    readonly h: number,
    opts: DetectorOptions = {},
  ) {
    this.o = { ...DEF, ...Object.fromEntries(Object.entries(opts).filter(([k, v]) => k !== 'mask' && k !== 'expectedDir' && v !== undefined)) } as typeof DEF;
    this.mask = opts.mask ?? null;
    this.expectedDir = opts.expectedDir ?? null;
    this.maskArea = this.mask ? this.mask.reduce((a, b) => a + b, 0) : w * h;
  }

  /** Začít znovu od aktuálního stavu terče (např. po ruční opravě). Další snímek bude nová reference. */
  reset(asEmpty = true) {
    this.prev = null;
    this.reference = null;
    if (asEmpty) {
      this.empty = null;
      this.dartsOnBoard = 0;
      this.occupied = null;
    }
    this.still = 0;
    this.moving = false;
    this.phase = 'init';
  }

  push(f: RgbaFrame): DetectorEvent[] {
    if (f.w !== this.w || f.h !== this.h) throw new Error('Nesouhlasí velikost snímku');
    const out: DetectorEvent[] = [];
    if (!this.reference || !this.prev) {
      this.reference = f;
      this.empty ??= f;
      this.prev = f;
      this.phase = 'still';
      return out;
    }
    const motion = this.diffFrac(this.prev, f, this.o.motionDiff, 2);
    this.prev = f;
    if (motion > this.o.motionFrac) {
      if (!this.moving) out.push({ type: 'motion' });
      this.moving = true;
      this.phase = 'moving';
      this.still = 0;
      return out;
    }
    this.still++;
    if (this.moving && this.still >= this.o.settleFrames) {
      this.moving = false;
      this.phase = 'still';
      out.push(this.analyze(f));
    }
    return out;
  }

  private analyze(f: RgbaFrame): DetectorEvent {
    // šipky vytaženy? (porovnání s terčem na začátku návštěvy)
    if (this.dartsOnBoard > 0 && this.empty && this.cleanFrac(this.empty, f) < this.o.clearFrac) {
      this.reference = f;
      this.empty = f;
      this.dartsOnBoard = 0;
      this.occupied = null;
      return { type: 'cleared' };
    }
    const diff = this.diffMap(this.reference!, f);
    const change = this.changeMask(this.reference!, f, diff);
    this.lastChange = change;
    let changed = 0;
    for (let i = 0; i < change.length; i++) changed += change[i];
    const frac = changed / this.maskArea;
    if (frac > this.o.maxChangeFrac) return { type: 'big-change', changedFrac: frac }; // reference zůstává
    const darts = this.findDarts(change, diff, this.noiseLevel(diff, change));
    if (darts.length === 0) {
      this.reference = f; // drobná změna (světlo) – sledujeme ji
      if (this.dartsOnBoard === 0) this.empty = f;
      return { type: 'nothing' };
    }
    this.reference = f;
    this.dartsOnBoard += darts.length;
    return { type: 'darts', darts };
  }

  /** Podíl pixelů oblasti s rozdílem nad prahem (krok `step` pro rychlost). */
  private diffFrac(a: RgbaFrame, b: RgbaFrame, thr: number, step: number): number {
    const { w, h } = this;
    let n = 0;
    let tot = 0;
    for (let y = 0; y < h; y += step)
      for (let x = 0; x < w; x += step) {
        const i = y * w + x;
        if (this.mask && !this.mask[i]) continue;
        tot++;
        const k = i * 4;
        const d = Math.abs(a.data[k] - b.data[k]) + Math.abs(a.data[k + 1] - b.data[k + 1]) + Math.abs(a.data[k + 2] - b.data[k + 2]);
        if (d > thr) n++;
      }
    return tot ? n / tot : 0;
  }

  /** Jako changeMask, ale vrací jen podíl (po odstranění šumu). */
  private cleanFrac(a: RgbaFrame, b: RgbaFrame): number {
    const m = this.changeMask(a, b);
    let n = 0;
    for (let i = 0; i < m.length; i++) n += m[i];
    return n / this.maskArea;
  }

  /** Rozdíl |ΔR|+|ΔG|+|ΔB| v oblasti (mimo oblast 0). */
  private diffMap(a: RgbaFrame, b: RgbaFrame): Uint16Array {
    const n = this.w * this.h;
    const d = new Uint16Array(n);
    for (let i = 0; i < n; i++) {
      if (this.mask && !this.mask[i]) continue;
      const k = i * 4;
      d[i] = Math.abs(a.data[k] - b.data[k]) + Math.abs(a.data[k + 1] - b.data[k + 1]) + Math.abs(a.data[k + 2] - b.data[k + 2]);
    }
    return d;
  }

  /**
   * Maska změny: práh → zahození drobných skvrn šumu → uzavření (spojí díry v těle šipky).
   * Záměrně bez eroze, aby nezmizel tenký ocelový hrot.
   */
  private changeMask(a: RgbaFrame, b: RgbaFrame, diff = this.diffMap(a, b)): Uint8Array {
    const { w, h } = this;
    const m = new Uint8Array(w * h);
    // stín: jisté stínové pixely + sousední pixely, které jen ztmavly (rozmazaná barva na hranách)
    const sh = new Uint8Array(w * h); // 2 = stín, 1 = kandidát
    for (let i = 0; i < m.length; i++) {
      if (diff[i] <= 12) continue;
      const k = i * 4;
      if (isShadow(a.data, b.data, k)) sh[i] = 2;
      else if (isDarkening(a.data, b.data, k)) sh[i] = 1;
    }
    for (let it = 0; it < 4; it++) {
      let grown = 0;
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (sh[i] !== 1) continue;
          if (sh[i - 1] === 2 || sh[i + 1] === 2 || sh[i - w] === 2 || sh[i + w] === 2) {
            sh[i] = 3; // označit, převést až po průchodu
            grown++;
          }
        }
      for (let i = 0; i < sh.length; i++) if (sh[i] === 3) sh[i] = 2;
      if (!grown) break;
    }
    for (let i = 0; i < m.length; i++) {
      if (sh[i] === 2) diff[i] = 0; // stín se nepočítá ani při dohledávání hrotu
      else if (diff[i] > this.o.changeDiff) m[i] = 1;
    }
    for (const c of components(m, w, h)) if (c.pixels.length < 6) for (const p of c.pixels) m[p] = 0;
    return erode(dilate(m, w, h), w, h, m);
  }

  /** 99. percentil rozdílu mimo změněné pixely = úroveň šumu kamery. */
  private noiseLevel(diff: Uint16Array, change: Uint8Array): number {
    const hist = new Uint32Array(766);
    let n = 0;
    for (let i = 0; i < diff.length; i += 3) {
      if (change[i] || (this.mask && !this.mask[i])) continue;
      hist[diff[i]]++;
      n++;
    }
    let acc = 0;
    for (let v = 0; v < hist.length; v++) {
      acc += hist[v];
      if (acc >= 0.99 * n) return v;
    }
    return 0;
  }

  private findDarts(m: Uint8Array, diff: Uint16Array, noise: number): DartBlob[] {
    const { w, h } = this;
    const comps = components(m, w, h).filter((c) => c.pixels.length >= 6);
    // 1) blízké kusy k sobě (hrot, tělo a letka bývají oddělené tenkou násadkou)
    const groups = mergeClose(comps, this.o.mergeDist)
      .map((px) => ({ px, sh: shapeOf(px, w) }))
      .sort((a, b) => b.px.length - a.px.length);
    // 2) kusy ležící v ose protáhlého shluku (letka neviditelná na černém okraji apod.)
    const ctx: BlobContext = {
      w,
      h,
      diff,
      tipDiff: Math.max(this.o.changeDiff * 0.45, noise * 1.3),
      isEdge: (i) => {
        const x = i % w;
        const y = (i - x) / w;
        if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) return true;
        const mk = this.mask;
        return !!mk && (!mk[i - 2] || !mk[i + 2] || !mk[i - 2 * w] || !mk[i + 2 * w]);
      },
      prior: this.dirPrior,
      expected: this.expectedDir,
    };
    // sjednocení: kus B patří k protáhlému kusu A, leží-li v jeho ose (a naopak)
    const parent = groups.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const inCorridor = (a: Shape, b: Shape) => {
      if (a.elong <= 2.5) return false;
      const dx = b.mx - a.mx;
      const dy = b.my - a.my;
      const along = dx * a.ux + dy * a.uy;
      const across = -dx * a.uy + dy * a.ux;
      return Math.abs(across) < Math.max(8, 0.2 * a.L) && Math.abs(along) < 1.6 * a.L;
    };
    for (let i = 0; i < groups.length; i++)
      for (let j = i + 1; j < groups.length; j++) {
        const a = groups[i].sh;
        const b = groups[j].sh;
        if (a && b && (inCorridor(a, b) || inCorridor(b, a))) parent[find(i)] = find(j);
      }
    const merged = new Map<number, number[]>();
    groups.forEach((g, i) => {
      const r = find(i);
      const list = merged.get(r) ?? [];
      for (const p of g.px) list.push(p);
      merged.set(r, list);
    });
    const out: DartBlob[] = [];
    const outPixels: number[][] = [];
    [...merged.values()]
      .sort((a, b) => b.length - a.length)
      .forEach((pixels) => {
        if (pixels.length < this.o.minDartArea) return;
        const blob = analyzeBlob(pixels, ctx);
        if (!blob) return;
        // další (vedlejší) změny musí samy vypadat jako šipka – jinak jde o posunutou šipku, stín apod.
        if (out.length > 0 && (blob.elongation < 3 || blob.area < 2 * this.o.minDartArea)) return;
        if (this.occupied && nearMask(this.occupied, w, h, blob.tip, 5)) {
          blob.occluded = true;
          blob.confidence = Math.round(blob.confidence * 50) / 100;
        }
        out.push(blob);
        outPixels.push(pixels);
      });
    if (outPixels.length) {
      const occ = this.occupied ?? new Uint8Array(w * h);
      for (const px of outPixels) for (const i of px) occ[i] = 1;
      this.occupied = dilate(dilate(occ, w, h), w, h);
    }
    for (const b of out) {
      if (b.tipBy !== 'width' || b.widthRatio < 1.5 || b.elongation < 3) continue;
      const dx = b.tail.x - b.tip.x;
      const dy = b.tail.y - b.tip.y;
      const n = Math.hypot(dx, dy) || 1;
      const p = this.dirPrior;
      const nx = p ? p.x * 0.7 + (dx / n) * 0.3 : dx / n;
      const ny = p ? p.y * 0.7 + (dy / n) * 0.3 : dy / n;
      const nn = Math.hypot(nx, ny) || 1;
      this.dirPrior = { x: nx / nn, y: ny / nn };
    }
    return out;
  }

}

function nearMask(m: Uint8Array, w: number, h: number, p: Pt, r: number): boolean {
  const cx = Math.round(p.x);
  const cy = Math.round(p.y);
  for (let y = Math.max(0, cy - r); y <= Math.min(h - 1, cy + r); y++)
    for (let x = Math.max(0, cx - r); x <= Math.min(w - 1, cx + r); x++) if (m[y * w + x]) return true;
  return false;
}

// ---------- stíny ----------

/**
 * Stín: pixel jen ztmavl (jas 38–95 % reference) a jeho výrazné barevné kanály ztmavly stejně.
 * Šipka mění barvu nebo jas jinak (kovové tělo je šedé / světlejší, letka barevná).
 * Tolerance počítá s rozmazanou barevnou složkou videa (YUV 4:2:0), ořezem sytých barev a šumem.
 */
export function isShadow(ref: ArrayLike<number>, cur: ArrayLike<number>, k: number): boolean {
  const r0 = ref[k];
  const g0 = ref[k + 1];
  const b0 = ref[k + 2];
  const y0 = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
  const r1 = cur[k];
  const g1 = cur[k + 1];
  const b1 = cur[k + 2];
  const y1 = 0.299 * r1 + 0.587 * g1 + 0.114 * b1;
  const q = y1 / Math.max(1, y0);
  // stín jen ubírá světlo: žádný kanál nesmí zesvětlat
  if (r1 > r0 + 4 || g1 > g0 + 4 || b1 > b0 + 4 || q > 0.95) return false;
  // Tmavý podklad (černá výseč, okraj): barevnost nejde měřit – stín = rovnoměrné ztmavnutí.
  // (Kovové tělo šipky je na černé světlejší, takže se tím neztratí.)
  if (y0 < 45) return true;
  if (q < 0.38) return false; // tak tmavé bývá tělo šipky, ne stín
  // výrazné kanály (≥ 50) ztmavnou ve stejném poměru jako jas; slabé kanály se ořezávají / šumí
  const ok = (c0: number, c1: number) => c0 < 50 || Math.abs(c1 / c0 - q) < 0.2;
  return ok(r0, r1) && ok(g0, g1) && ok(b0, b1);
}

/** Pixel jen ztmavl (žádný kanál nezesvětlal) v rozsahu typickém pro stín. */
export function isDarkening(ref: ArrayLike<number>, cur: ArrayLike<number>, k: number): boolean {
  const r0 = ref[k];
  const g0 = ref[k + 1];
  const b0 = ref[k + 2];
  const r1 = cur[k];
  const g1 = cur[k + 1];
  const b1 = cur[k + 2];
  if (r1 > r0 + 6 || g1 > g0 + 6 || b1 > b0 + 6) return false;
  const y0 = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
  const q = (0.299 * r1 + 0.587 * g1 + 0.114 * b1) / Math.max(1, y0);
  return q <= 0.97 && (y0 < 45 || q >= 0.33);
}

// ---------- morfologie a komponenty ----------

/** Eroze; pixely z `keep` zůstanou vždy (uzavření tak nic původního neubere). */
function erode(m: Uint8Array, w: number, h: number, keep?: Uint8Array): Uint8Array {
  const o = keep ? new Uint8Array(keep) : new Uint8Array(m.length);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      o[i] |= m[i] & m[i - 1] & m[i + 1] & m[i - w] & m[i + w];
    }
  return o;
}

function dilate(m: Uint8Array, w: number, h: number): Uint8Array {
  const o = new Uint8Array(m.length);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      o[i] = m[i] | m[i - 1] | m[i + 1] | m[i - w] | m[i + w];
    }
  return o;
}

interface Comp {
  pixels: number[]; // indexy
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function components(m: Uint8Array, w: number, h: number): Comp[] {
  const seen = new Uint8Array(m.length);
  const out: Comp[] = [];
  const stack: number[] = [];
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue;
    const c: Comp = { pixels: [], x0: w, y0: h, x1: 0, y1: 0 };
    stack.push(s);
    seen[s] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      c.pixels.push(i);
      const x = i % w;
      const y = (i - x) / w;
      if (x < c.x0) c.x0 = x;
      if (x > c.x1) c.x1 = x;
      if (y < c.y0) c.y0 = y;
      if (y > c.y1) c.y1 = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (m[j] && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
        }
    }
    out.push(c);
  }
  return out;
}

function bboxGap(a: Comp, b: Comp): number {
  const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1);
  const dy = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
  return Math.hypot(dx, dy);
}

function mergeClose(comps: Comp[], dist: number): number[][] {
  const parent = comps.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < comps.length; i++)
    for (let j = i + 1; j < comps.length; j++) if (bboxGap(comps[i], comps[j]) <= dist) parent[find(i)] = find(j);
  const groups = new Map<number, number[]>();
  comps.forEach((c, i) => {
    const r = find(i);
    const g = groups.get(r) ?? [];
    for (const p of c.pixels) g.push(p);
    groups.set(r, g);
  });
  return [...groups.values()];
}

// ---------- tvar šipky a hrot ----------

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
}

interface Shape {
  mx: number;
  my: number;
  ux: number;
  uy: number;
  L: number;
  elong: number;
  l1: number;
  l2: number;
}

/** Těžiště, hlavní osa (PCA), délka a štíhlost shluku. */
export function shapeOf(pixels: number[], w: number): Shape | null {
  const n = pixels.length;
  if (n < 3) return null;
  let mx = 0;
  let my = 0;
  for (const i of pixels) {
    const x = i % w;
    mx += x;
    my += (i - x) / w;
  }
  mx /= n;
  my /= n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const i of pixels) {
    const x = (i % w) - mx;
    const y = Math.floor(i / w) - my;
    sxx += x * x;
    syy += y * y;
    sxy += x * y;
  }
  sxx /= n;
  syy /= n;
  sxy /= n;
  const tr = sxx + syy;
  const det = sxx * syy - sxy * sxy;
  const l1 = tr / 2 + Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
  const l2 = Math.max(1e-6, tr - l1);
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ux = Math.cos(ang);
  const uy = Math.sin(ang);
  let smin = Infinity;
  let smax = -Infinity;
  for (const i of pixels) {
    const v = ((i % w) - mx) * ux + (Math.floor(i / w) - my) * uy;
    if (v < smin) smin = v;
    if (v > smax) smax = v;
  }
  return { mx, my, ux, uy, L: smax - smin, elong: Math.sqrt(l1 / l2), l1, l2 };
}

export interface BlobContext {
  w: number;
  h: number;
  /** Rozdílová mapa pro dohledání tenkého hrotu. */
  diff?: Uint16Array;
  tipDiff?: number;
  /** Je pixel na okraji záběru / sledované oblasti? */
  isEdge?: (i: number) => boolean;
  /** Naučený směr hrot → letka. */
  prior?: Pt | null;
  /** Směr hrot → letka z modelu kamery (vyhodnotí se v těžišti shluku). */
  expected?: ((p: Pt) => Pt | null) | null;
}

export function analyzeBlob(pixels: number[], ctx: BlobContext): DartBlob | null {
  const { w, h } = ctx;
  const sh = shapeOf(pixels, w);
  if (!sh) return null;
  const n = pixels.length;
  const { mx, my, ux, uy, l1, l2 } = sh;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const i of pixels) {
    const x = i % w;
    const y = (i - x) / w;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const s: number[] = new Array(n);
  const t: number[] = new Array(n);
  let smin = Infinity;
  let smax = -Infinity;
  pixels.forEach((i, k) => {
    const x = (i % w) - mx;
    const y = Math.floor(i / w) - my;
    s[k] = x * ux + y * uy;
    t[k] = -x * uy + y * ux;
    smin = Math.min(smin, s[k]);
    smax = Math.max(smax, s[k]);
  });
  const L = smax - smin;
  if (L < 4) return null;

  // šířka na obou koncích (20 % délky)
  const endWidth = (fromMin: boolean) => {
    const ts: number[] = [];
    for (let k = 0; k < n; k++) if (fromMin ? s[k] <= smin + 0.2 * L : s[k] >= smax - 0.2 * L) ts.push(t[k]);
    ts.sort((a, b) => a - b);
    return Math.max(1, quantile(ts, 0.95) - quantile(ts, 0.05) + 1);
  };
  const wMin = endWidth(true);
  const wMax = endWidth(false);
  const widthRatio = Math.max(wMin, wMax) / Math.min(wMin, wMax);
  const touches = (fromMin: boolean) => {
    if (!ctx.isEdge) return false;
    for (let k = 0; k < n; k++) if ((fromMin ? s[k] <= smin + 0.05 * L : s[k] >= smax - 0.05 * L) && ctx.isEdge(pixels[k])) return true;
    return false;
  };
  const tMin = touches(true);
  const tMax = touches(false);
  let tipAtMin: boolean;
  let tipBy: DartBlob['tipBy'];
  const exp = ctx.expected ? ctx.expected({ x: mx, y: my }) : null;
  const align = exp ? ux * exp.x + uy * exp.y : 0; // > 0: letka ve směru +osa
  const widthSaysMin = wMin <= wMax;
  if (tMin !== tMax) {
    tipAtMin = tMax; // konec na okraji záběru je letka (useknutá), ne hrot
    tipBy = 'border';
  } else if (exp && Math.abs(align) > 0.7) {
    tipAtMin = align > 0;
    tipBy = 'geometry';
  } else if (widthRatio >= 1.3) {
    tipAtMin = wMin <= wMax;
    tipBy = 'width';
  } else if (ctx.prior) {
    tipAtMin = ux * ctx.prior.x + uy * ctx.prior.y > 0; // letka leží ve směru prioru od hrotu
    tipBy = 'prior';
  } else {
    tipAtMin = wMin <= wMax;
    tipBy = 'weak';
  }

  // hrot = krajní body na užším konci (3 % délky), průměr příčné polohy
  const edge = tipAtMin ? smin : smax;
  let ts = 0;
  let cnt = 0;
  for (let k = 0; k < n; k++)
    if (Math.abs(s[k] - edge) <= Math.max(1.5, 0.03 * L)) {
      ts += t[k];
      cnt++;
    }
  const tTip = cnt ? ts / cnt : 0;
  let tip = { x: mx + ux * edge - uy * tTip, y: my + uy * edge + ux * tTip };
  // Dohledání tenkého hrotu: pokračuj za užší konec po ose, dokud je rozdíl obrazu nad nižším prahem.
  const diff = ctx.diff;
  const tipDiff = ctx.tipDiff ?? 25;
  let far = 0;
  let tipFarPt: Pt = tip;
  if (diff && h) {
    const dir = tipAtMin ? -1 : 1;
    const ex = ux * dir;
    const ey = uy * dir;
    let ext = 0;
    for (let step = 0.5; step <= Math.min(25, 0.3 * L); step += 0.5) {
      let hit = false;
      for (const off of [-1, 0, 1]) {
        const x = Math.round(tip.x + ex * step - ey * off);
        const y = Math.round(tip.y + ey * step + ex * off);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        if (diff[y * w + x] > tipDiff) hit = true;
      }
      if (hit) ext = step;
      else if (step - ext > 1.5) break; // mezera > 1,5 px = konec hrotu
    }
    tip = { x: tip.x + ex * ext, y: tip.y + ey * ext };
    // Slabé pokračování: průměr přes okno 3×3 nad nižším prahem → hrot může být dál (nízký kontrast oceli vůči podkladu).
    let soft = 0;
    for (let step = 1; step <= 14; step += 1) {
      let sum = 0;
      let cntS = 0;
      for (const ds of [-0.5, 0, 0.5])
        for (const off of [-1, 0, 1]) {
          const x = Math.round(tip.x + ex * (step + ds) - ey * off);
          const y = Math.round(tip.y + ey * (step + ds) + ex * off);
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          sum += diff[y * w + x];
          cntS++;
        }
      if (cntS && sum / cntS > tipDiff * 0.45) soft = step;
      else if (step - soft > 2) break;
    }
    if (soft > 0) far = soft + 2;
    tipFarPt = { x: tip.x + ex * far, y: tip.y + ey * far };
  }
  const other = tipAtMin ? smax : smin;
  const tail = { x: mx + ux * other, y: my + uy * other };

  const elongation = Math.sqrt(l1 / l2);
  // jistota: štíhlý tvar a jasně rozlišené konce
  const cElong = Math.max(0, Math.min(1, (elongation - 2) / 3));
  const cWidth = Math.max(0, Math.min(1, (widthRatio - 1.15) / 1));
  let c: number;
  if (tipBy === 'geometry') {
    const widthAgrees = widthRatio < 1.3 || widthSaysMin === tipAtMin;
    c = cElong * (widthAgrees ? 1 : widthRatio >= 1.8 ? 0.5 : 0.8);
  } else if (tipBy === 'width') c = Math.min(cElong, cWidth);
  else if (tipBy === 'border') c = 0.8 * cElong;
  else if (tipBy === 'prior') c = 0.7 * cElong;
  else c = 0.2 * cElong;
  // osa shluku výrazně mimo očekávaný směr šipky → spíš něco jiného (stín, posunutá šipka)
  if (exp && Math.abs(align) < 0.5) c *= 0.5;
  const confidence = Math.round(c * 100) / 100;
  return { tip, tipFar: far > 0 ? tipFarPt : tip, tail, area: n, elongation, widthRatio, confidence, tipBy, bbox: { x0, y0, x1, y1 }, occluded: false };
}
