import { describe, expect, it } from 'vitest';
import { CALIBRATION_POINTS, SEGMENT_ORDER, polar, scoreAt, sectorCenterAngle } from './boardGeometry';
import { checkCalibration } from './calibration';
import { type Mat3, type Pt, applyH, computeHomography } from './homography';
import { refineCalibration } from './refine';
import { cameraHomography, renderBoard } from './synthetic';

const W = 1280;
const H = 720;
const board = CALIBRATION_POINTS.map((c) => c.board);

function maxErrorMm(imageToBoard: Mat3, view: Mat3): number {
  let worst = 0;
  for (const n of SEGMENT_ORDER)
    for (const r of [10, 60, 103, 140, 166]) {
      const truth = polar(sectorCenterAngle(n) + 5, r);
      const q = applyH(imageToBoard, applyH(view, truth));
      worst = Math.max(worst, Math.hypot(q.x - truth.x, q.y - truth.y));
    }
  return worst;
}

function scenario(view: Mat3, offsets: number[][], opts: { light?: number; noise?: number } = {}) {
  const img = { w: W, h: H, data: renderBoard(W, H, view, { ...opts, seed: 11, ss: 1 }) };
  const taps: Pt[] = board.map((b, i) => {
    const p = applyH(view, b);
    return { x: p.x + offsets[i][0], y: p.y + offsets[i][1] };
  });
  const rough = computeHomography(taps, board);
  return { img, taps, rough, refined: refineCalibration(img, rough, taps, board) };
}

describe('automatické zpřesnění kalibrace podle obrazu', () => {
  const view = cameraHomography(W, H, { scale: 0.72, rotDeg: 6, tiltX: 0.0009, tiltY: 0.0011, cx: 660, cy: 350 });

  it('jeden bod ťuknutý o 25 px vedle: ruční kalibrace to nepozná, zpřesnění ano', () => {
    const off = [[2, -1], [-2, 2], [25, 2], [-2, -1], [2, 1]];
    const s = scenario(view, off);
    expect(checkCalibration(s.taps).ok).toBe(true); // 5 bodů chybu „spolkne“
    expect(maxErrorMm(s.rough, view)).toBeGreaterThan(8);
    expect(s.refined).not.toBeNull();
    expect(maxErrorMm(s.refined!.imageToBoard, view)).toBeLessThan(1);
    expect(s.refined!.userErrorMm[2]).toBeGreaterThan(8);
    expect(Math.max(...s.refined!.userErrorMm.filter((_, i) => i !== 2))).toBeLessThan(4);
  });

  it('přesné body + tmavé světlo a šum: chyba < 1 mm, všechna pole správně', () => {
    const s = scenario(view, [[3, 0], [0, -3], [-3, 2], [2, 3], [-1, -2]], { light: 0.55, noise: 14 });
    expect(s.refined).not.toBeNull();
    const Hm = s.refined!.imageToBoard;
    expect(maxErrorMm(Hm, view)).toBeLessThan(1);
    for (const n of SEGMENT_ORDER)
      for (const r of [57, 103, 135, 166]) {
        const t = polar(sectorCenterAngle(n), r);
        expect(scoreAt(applyH(Hm, applyH(view, t))).dart).toEqual(scoreAt(t).dart);
      }
  });

  it('silná perspektiva (telefon šikmo zboku)', () => {
    const v2 = cameraHomography(W, H, { scale: 0.7, rotDeg: -4, tiltX: 0.0022, tiltY: -0.0006, cx: 620, cy: 370 });
    const s = scenario(v2, [[4, -3], [-3, 4], [3, 3], [-4, -2], [2, 4]]);
    expect(s.refined).not.toBeNull();
    expect(maxErrorMm(s.refined!.imageToBoard, v2)).toBeLessThan(1);
  });

  it('obraz bez terče → null (zůstane ruční kalibrace)', () => {
    const data = new Uint8ClampedArray(W * H * 4).fill(128);
    const taps = board.map((b) => applyH(view, b));
    expect(refineCalibration({ w: W, h: H, data }, computeHomography(taps, board), taps, board)).toBeNull();
  });
});
