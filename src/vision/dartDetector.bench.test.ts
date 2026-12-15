/**
 * Statistický test detekce na syntetických návštěvách (3 šipky + vytažení) s fyzickou kamerou:
 * terč a šipky se promítají z 3D (poloha telefonu, ohnisko), stíny dopadají z místa vpichu.
 * Pozor: syntetika ≠ skutečný terč. Slouží jako regresní měřítko, ne jako důkaz přesnosti.
 */
import { describe, expect, it } from 'vitest';
import { dartLabel } from '../domain/darts';
import { SEGMENT_ORDER, polar, scoreAt, sectorCenterAngle } from './boardGeometry';
import { type Vec3, cameraFromHomography, expectedDirFn, syntheticCamera } from './cameraModel';
import { DartDetector, type DetectorEvent } from './dartDetector';
import { type Pt, applyH, invertH } from './homography';
import { scoreTip } from './scoreDart';
import { type Dart3D, type RGB, drawDart3D, renderBoard, simulateVideo, withNoise } from './synthetic';

const W = 560;
const H = 480;

function rand(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

const FLIGHTS: RGB[] = [[40, 90, 220], [230, 60, 160], [20, 20, 20], [240, 240, 240], [220, 40, 40], [40, 160, 70], [250, 200, 0]];

export interface Setup {
  name: string;
  /** Poloha telefonu (mm): x doprava, y nahoru, z od terče. */
  pos: Vec3;
  /** Směr světla (šíření), null = bez stínů. */
  light: Vec3 | null;
}

export interface WrongCase {
  setup: string;
  truth: string;
  got: string;
  errPx: number;
  k: number;
  tipBy: string;
  confidence: number;
}

export interface BenchResult {
  darts: number;
  detected: number;
  correct: number;
  /** Špatně, ale označeno jako nejisté → aplikace by se zeptala (nic se nezapíše omylem). */
  wrongButFlagged: number;
  /** Správně, ale označeno jako nejisté (zbytečný dotaz). */
  rightButFlagged: number;
  /** Špatně a jistě = tichá chyba (nejhorší případ). */
  silentErrors: number;
  extra: number;
  medianErrMm: number;
  p95ErrMm: number;
  wrong: WrongCase[];
  perSetup: Record<string, { darts: number; correct: number }>;
  flagReasons: Record<string, number>;
}

export const DEFAULT_SETUPS: Setup[] = [
  { name: 'vpravo dole', pos: [230, -380, 460], light: [0.2, -0.5, -1] },
  { name: 'vlevo dole', pos: [-260, -360, 430], light: [-0.4, -0.3, -1] },
  { name: 'nad terčem', pos: [0, 430, 480], light: [0.1, -0.6, -1] },
  { name: 'silně zboku', pos: [440, -60, 380], light: null },
];

export function runBench(setups: Setup[], visits: number, seed: number, useGeometry = true): BenchResult {
  const r = rand(seed);
  const res: BenchResult = { darts: 0, detected: 0, correct: 0, wrongButFlagged: 0, rightButFlagged: 0, silentErrors: 0, extra: 0, medianErrMm: 0, p95ErrMm: 0, wrong: [], perSetup: {}, flagReasons: {} };
  const errs: number[] = [];
  for (const st of setups) {
    const dist = Math.hypot(...st.pos);
    const f = (0.92 * (Math.min(W, H) / 2) * dist) / 235;
    const { cam, boardToImage } = syntheticCamera(W, H, f, st.pos);
    const toBoard = invertH(boardToImage);
    const base = renderBoard(W, H, boardToImage, { seed: 3, ss: 2 });
    const mask = new Uint8Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const p = applyH(toBoard, { x, y });
        if (Math.hypot(p.x, p.y) < 240) mask[y * W + x] = 1;
      }
    const model = cameraFromHomography(boardToImage, W, H); // jako v aplikaci – jen z kalibrace
    const det = new DartDetector(W, H, { mask, expectedDir: useGeometry ? expectedDirFn(model, boardToImage) : null });
    const ps = (res.perSetup[st.name] = { darts: 0, correct: 0 });
    let ns = 1;
    const frame = (darts: Dart3D[], hand = false) => {
      const img = withNoise(base, 7, ns++);
      for (const d of darts) drawDart3D(img, W, H, cam, d, st.light);
      if (hand)
        for (let y = 20; y < 140; y++)
          for (let x = 20; x < 100; x++) {
            const k = (y * W + x) * 4;
            img[k] = 210;
            img[k + 1] = 160;
            img[k + 2] = 130;
          }
      return { w: W, h: H, data: simulateVideo(img, W, H) };
    };
    for (let i = 0; i < 3; i++) det.push(frame([]));
    for (let v = 0; v < visits; v++) {
      const on: Dart3D[] = [];
      const flight = FLIGHTS[Math.floor(r() * FLIGHTS.length)];
      for (let k = 0; k < 3; k++) {
        let mm: Pt;
        const mode = r();
        if (mode < 0.5) mm = polar(sectorCenterAngle(20) + (r() - 0.5) * 30, 103 + (r() - 0.5) * 40); // shluk u T20
        else if (mode < 0.8) mm = polar(r() * 360, 8 + r() * 160);
        else mm = polar(sectorCenterAngle(SEGMENT_ORDER[Math.floor(r() * 20)]) + (r() - 0.5) * 14, 166 + (r() - 0.5) * 6);
        const d: Dart3D = { tip: mm, tiltX: (r() - 0.5) * 12, tiltY: -5 + r() * 20, lengthMm: 105 + r() * 20, flight };
        const ev: DetectorEvent[] = [...det.push(frame(on, true))];
        on.push(d);
        for (let i = 0; i < 5; i++) ev.push(...det.push(frame(on)));
        res.darts++;
        ps.darts++;
        const found = ev.flatMap((e) => (e.type === 'darts' ? e.darts : []));
        if (found.length > 1) res.extra += found.length - 1;
        if (!found.length) continue;
        res.detected++;
        const tipMm = applyH(toBoard, found[0].tip);
        const err = Math.hypot(tipMm.x - mm.x, tipMm.y - mm.y);
        errs.push(err);
        const lab = (p: Pt) => {
          const dd = scoreAt(p).dart;
          return dd.segment === 0 ? 'MISS' : dartLabel(dd);
        };
        const truth = lab(mm);
        const sc = scoreTip(tipMm, found[0].confidence, found[0].occluded, 1.0, applyH(toBoard, found[0].tipFar));
        const got = lab(tipMm);
        if (truth === got) {
          res.correct++;
          ps.correct++;
          if (!sc.certain) {
            res.rightButFlagged++;
            res.flagReasons[sc.reason!] = (res.flagReasons[sc.reason!] ?? 0) + 1;
          }
        } else {
          if (!sc.certain) res.wrongButFlagged++;
          else res.silentErrors++;
          res.wrong.push({ setup: st.name, truth, got, errPx: Math.round(err * 10) / 10, k, tipBy: found[0].tipBy, confidence: found[0].confidence });
        }
      }
      det.push(frame(on, true));
      for (let i = 0; i < 5; i++) det.push(frame([]));
      if (det.dartsOnBoard !== 0) det.reset();
    }
  }
  errs.sort((a, b) => a - b);
  res.medianErrMm = Math.round(errs[Math.floor(errs.length / 2)] * 10) / 10;
  res.p95ErrMm = Math.round(errs[Math.floor(errs.length * 0.95)] * 10) / 10;
  return res;
}

describe('statistika detekce (syntetika, fyzická kamera)', () => {
  it('4 pozice telefonu × 12 návštěv × 3 šipky', () => {
    const r = runBench(DEFAULT_SETUPS, 12, 42);
    // Hlavní kritérium: tichá chyba (špatná hodnota bez varování) téměř nikdy.
    // Nenalezená nebo nejistá šipka se doplní/potvrdí ručně.
    expect(r.detected / r.darts).toBeGreaterThan(0.93);
    expect(r.correct / r.darts).toBeGreaterThan(0.85);
    expect(r.medianErrMm).toBeLessThan(1.5);
    expect(r.silentErrors / r.darts).toBeLessThan(0.04); // seedy 1/7/42/99: 1,4 % / 0 % / 3,5 % / 1,4 %
  }, 120000);
});
