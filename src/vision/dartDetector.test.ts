import { describe, expect, it } from 'vitest';
import { dartLabel } from '../domain/darts';
import { BOARD_MM, polar, scoreAt, sectorCenterAngle } from './boardGeometry';
import { type DetectorEvent, DartDetector, type RgbaFrame } from './dartDetector';
import { type Mat3, type Pt, applyH, invertH } from './homography';
import { type DartLook, cameraHomography, drawDart, renderBoard, withNoise } from './synthetic';

// Zpracovávaný výřez kolem terče (jako v aplikaci): 560×480 px, terč ~1,25 px/mm.
const W = 560;
const H = 480;
const view: Mat3 = cameraHomography(W, H, { scale: 0.85, rotDeg: 4, tiltX: 0.0007, tiltY: 0.0009 });
const toBoard = invertH(view);
const base = renderBoard(W, H, view, { seed: 1, ss: 2 });

function maskFor(): Uint8Array {
  const m = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = applyH(toBoard, { x, y });
      if (Math.hypot(p.x, p.y) < 240) m[y * W + x] = 1;
    }
  return m;
}
const MASK = maskFor();

interface Thrown {
  mm: Pt;
  dir: number;
  look?: DartLook;
}

function scene(darts: Thrown[], noiseSeed: number, extra?: (rgba: Uint8ClampedArray) => void): RgbaFrame {
  const img = withNoise(base, 6, noiseSeed);
  for (const d of darts) drawDart(img, W, H, applyH(view, d.mm), d.dir, d.look);
  extra?.(img);
  return { w: W, h: H, data: img };
}

let seed = 100;
/** Pošle n snímků stejné scény (s různým šumem) a vrátí události. */
function feed(det: DartDetector, darts: Thrown[], n: number, extra?: (rgba: Uint8ClampedArray) => void): DetectorEvent[] {
  const ev: DetectorEvent[] = [];
  for (let i = 0; i < n; i++) ev.push(...det.push(scene(darts, seed++, extra)));
  return ev;
}
/** Ruka / šipka v letu: velký tmavý obdélník přes část obrazu. */
const hand = (x: number, y: number) => (rgba: Uint8ClampedArray) => {
  for (let yy = y; yy < y + 90; yy++) for (let xx = x; xx < x + 60; xx++) { const k = (yy * W + xx) * 4; rgba[k] = 200; rgba[k + 1] = 150; rgba[k + 2] = 120; }
};

function throwDart(det: DartDetector, before: Thrown[], dart: Thrown): DetectorEvent[] {
  const ev = feed(det, before, 1, hand(30, 30)); // pohyb
  ev.push(...feed(det, [...before, dart], 5));
  return ev;
}

const scoreOf = (tip: Pt) => {
  const d = scoreAt(applyH(toBoard, tip)).dart;
  return d.segment === 0 ? 'MISS' : dartLabel(d);
};
const at = (n: number, r: number, dAng = 0): Pt => polar(sectorCenterAngle(n) + dAng, r);
const T = (n: number) => at(n, (BOARD_MM.tripleInner + BOARD_MM.tripleOuter) / 2);
const D = (n: number) => at(n, (BOARD_MM.doubleInner + BOARD_MM.doubleOuter) / 2);
const S = (n: number) => at(n, 135);

function dartsOf(ev: DetectorEvent[]) {
  return ev.flatMap((e) => (e.type === 'darts' ? e.darts : []));
}

describe('detekce šipek (syntetické snímky)', () => {
  it('klidný terč se šumem → žádná šipka', () => {
    const det = new DartDetector(W, H, { mask: MASK });
    const ev = feed(det, [], 30);
    expect(dartsOf(ev)).toHaveLength(0);
  });

  it('jedna šipka v T20: hrot do 2 px, správné pole', () => {
    const det = new DartDetector(W, H, { mask: MASK });
    feed(det, [], 3);
    const dart = { mm: T(20), dir: -60 };
    const ev = throwDart(det, [], dart);
    const ds = dartsOf(ev);
    expect(ds).toHaveLength(1);
    const truth = applyH(view, dart.mm);
    expect(Math.hypot(ds[0].tip.x - truth.x, ds[0].tip.y - truth.y)).toBeLessThan(2);
    expect(scoreOf(ds[0].tip)).toBe('T20');
    expect(ds[0].confidence).toBeGreaterThan(0.5);
  });

  it('tři šipky po sobě (T20, S20 přes první, D10), žádná dvakrát', () => {
    const det = new DartDetector(W, H, { mask: MASK });
    feed(det, [], 3);
    const a = { mm: T(20), dir: -60 };
    const b = { mm: at(20, 120, 3), dir: -58, look: { flight: [230, 60, 160] as [number, number, number] } };
    const c = { mm: D(10), dir: -62 };
    const got: string[] = [];
    for (const [before, d] of [[[], a], [[a], b], [[a, b], c]] as Array<[Thrown[], Thrown]>) {
      const ds = dartsOf(throwDart(det, before, d));
      expect(ds).toHaveLength(1);
      got.push(scoreOf(ds[0].tip));
      expect(dartsOf(feed(det, [...before, d], 10))).toHaveLength(0); // další klidné snímky nic nepřidají
    }
    expect(got).toEqual(['T20', 'S20', 'D10']);
    expect(det.dartsOnBoard).toBe(3);
  });

  it('různé směry šipek (kamera zdola, zboku) a barvy letek', () => {
    const cases: Array<[Pt, number, string, DartLook]> = [
      [T(19), 80, 'T19', { flight: [20, 20, 20] }], // tmavá letka, kamera nad terčem
      [D(16), 150, 'D16', { flight: [240, 240, 240] }],
      [S(6), -10, 'S6', { flight: [220, 40, 40] }],
      [at(3, 60), 100, 'S3', { flight: [40, 160, 70], shadow: { dx: 4, dy: 3 } }],
      [{ x: 0, y: 3 }, -70, 'Bull', {}],
      [at(11, 11), -120, '25', {}],
    ];
    for (const [mm, dir, label, look] of cases) {
      const det = new DartDetector(W, H, { mask: MASK });
      feed(det, [], 3);
      const ds = dartsOf(throwDart(det, [], { mm, dir, look }));
      expect(ds.length, label).toBe(1);
      expect(scoreOf(ds[0].tip), label).toBe(label);
    }
  });

  it('vytažení šipek → cleared, pak se počítá znovu od nuly', () => {
    const det = new DartDetector(W, H, { mask: MASK });
    feed(det, [], 3);
    const a = { mm: T(20), dir: -60 };
    const b = { mm: T(1), dir: -60 };
    throwDart(det, [], a);
    throwDart(det, [a], b);
    const ev = feed(det, [a], 1, hand(200, 150)); // ruka vytahuje
    ev.push(...feed(det, [], 5));
    expect(ev.some((e) => e.type === 'cleared')).toBe(true);
    expect(det.dartsOnBoard).toBe(0);
    const ds = dartsOf(throwDart(det, [], { mm: D(20), dir: -60 }));
    expect(ds.map((d) => scoreOf(d.tip))).toEqual(['D20']);
  });

  it('osoba stojí před terčem → big-change, žádná šipka; po odchodu nic', () => {
    const det = new DartDetector(W, H, { mask: MASK });
    feed(det, [], 3);
    const person = (rgba: Uint8ClampedArray) => {
      for (let y = 40; y < 440; y++) for (let x = 150; x < 330; x++) { const k = (y * W + x) * 4; rgba[k] = 90; rgba[k + 1] = 60; rgba[k + 2] = 50; }
    };
    const ev = feed(det, [], 1, hand(30, 30));
    ev.push(...feed(det, [], 5, person));
    expect(ev.some((e) => e.type === 'big-change')).toBe(true);
    const ev2 = feed(det, [], 1, hand(30, 30));
    ev2.push(...feed(det, [], 5));
    expect(dartsOf([...ev, ...ev2])).toHaveLength(0);
  });

  it('dvě šipky najednou (rychlé hody bez ustálení) → obě', () => {
    const det = new DartDetector(W, H, { mask: MASK });
    feed(det, [], 3);
    const a = { mm: T(20), dir: -60 };
    const b = { mm: D(3), dir: -60 };
    feed(det, [], 1, hand(30, 30));
    const ds = dartsOf(feed(det, [a, b], 5));
    expect(ds.map((d) => scoreOf(d.tip)).sort()).toEqual(['D3', 'T20']);
  });
});
