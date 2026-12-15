import { describe, expect, it } from 'vitest';
import { CALIBRATION_POINTS, scoreAt, polar, sectorCenterAngle } from './boardGeometry';
import { adaptToResolution, buildCalibration, checkCalibration, checkMovement, imageToBoardMm } from './calibration';
import { applyH } from './homography';
import { decodeGray, encodeGray, gradientMagnitude, grayFromRGBA, makeGray } from './image';
import { cameraHomography, renderBoard } from './synthetic';

const W = 1280;
const H = 720;
const view = cameraHomography(W, H, { rotDeg: 6, tiltX: 0.0009, tiltY: 0.0011, cx: 660, cy: 350 });
const truePoints = () => CALIBRATION_POINTS.map((c) => applyH(view, c.board));

describe('kalibrace', () => {
  it('správné body → přesná homografie a správné bodování', () => {
    const c = checkCalibration(truePoints());
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.errorMax).toBeLessThan(1e-6);
    expect(c.warning).toBeNull();
    const cal = buildCalibration(W, H, truePoints(), null)!;
    const tip = applyH(view, polar(sectorCenterAngle(19), 103)); // T19
    expect(scoreAt(imageToBoardMm(cal, tip)).dart).toEqual({ segment: 19, multiplier: 3 });
  });

  it('záměna 6 ↔ 11 (zrcadlo) je odmítnuta', () => {
    const p = truePoints();
    [p[2], p[4]] = [p[4], p[2]];
    const c = checkCalibration(p);
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.error).toMatch(/zrcadl/i);
  });

  it('špatně ťuknutý bod (o 40 px vedle) je odhalen', () => {
    const p = truePoints();
    p[1] = { x: p[1].x + 40, y: p[1].y + 25 };
    expect(checkCalibration(p).ok).toBe(false);
  });

  it('nepřesnost do ~3 px projde bez varování a skóruje středy polí správně', () => {
    const jit = [[2, -1], [-3, 2], [2, 3], [-2, -2], [3, 1]];
    const p = truePoints().map((q, i) => ({ x: q.x + jit[i][0], y: q.y + jit[i][1] }));
    const cal = buildCalibration(W, H, p, null);
    expect(cal).not.toBeNull();
    let bad = 0;
    for (const n of [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5])
      for (const r of [8, 12, 50, 103, 135, 166]) {
        const truth = polar(sectorCenterAngle(n), r);
        if (JSON.stringify(scoreAt(imageToBoardMm(cal!, applyH(view, truth))).dart) !== JSON.stringify(scoreAt(truth).dart)) bad++;
      }
    expect(bad).toBe(0);
  });

  it('přepočet na jiné rozlišení se stejným poměrem stran', () => {
    const cal = buildCalibration(W, H, truePoints(), null)!;
    const big = adaptToResolution(cal, 1920, 1080)!;
    const tip = applyH(view, polar(sectorCenterAngle(20), 103));
    const mm = imageToBoardMm(big, { x: tip.x * 1.5, y: tip.y * 1.5 });
    expect(scoreAt(mm).dart).toEqual({ segment: 20, multiplier: 3 });
    expect(adaptToResolution(cal, 640, 480)).toBeNull();
  });
});

// Otisk se dělá ze zmenšeniny 192 px na šířku.
const FW = 192;
const FH = 108;
function fingerprint(opts: { dx?: number; dy?: number; light?: number; noise?: number; seed?: number; dart?: boolean }) {
  const k = FW / W;
  const Hs = cameraHomography(FW, FH, { rotDeg: 6, tiltX: 0.0009, tiltY: 0.0011, cx: 660 * k + (opts.dx ?? 0), cy: 350 * k + (opts.dy ?? 0) });
  const rgba = renderBoard(FW, FH, Hs, { light: opts.light, noise: opts.noise, seed: opts.seed });
  if (opts.dart) {
    // tmavá "šipka" přes část terče
    for (let y = 30; y < 60; y++) for (let x = 100; x < 104; x++) { const i = (y * FW + x) * 4; rgba[i] = rgba[i + 1] = rgba[i + 2] = 10; }
  }
  return gradientMagnitude(grayFromRGBA(rgba, FW, FH));
}

describe('detekce posunu kamery', () => {
  const ref = fingerprint({});

  it('beze změny → stabilní', () => {
    expect(checkMovement(ref, fingerprint({ noise: 6, seed: 3 })).verdict).toBe('stable');
  });

  it('jiné světlo a šum → stabilní', () => {
    expect(checkMovement(ref, fingerprint({ light: 0.6, noise: 10, seed: 5 })).verdict).toBe('stable');
    expect(checkMovement(ref, fingerprint({ light: 1.3, noise: 4, seed: 9 })).verdict).toBe('stable');
  });

  it('šipky v terči → stabilní', () => {
    expect(checkMovement(ref, fingerprint({ dart: true })).verdict).toBe('stable');
  });

  it('posun o 3 px vodorovně / svisle → pohnula se', () => {
    const a = checkMovement(ref, fingerprint({ dx: 3 }));
    expect(a.verdict).toBe('moved');
    expect(a.dx).toBe(3);
    const b = checkMovement(ref, fingerprint({ dx: -2, dy: 4 }));
    expect(b.verdict).toBe('moved');
    expect([b.dx, b.dy]).toEqual([-2, 4]);
  });

  it('úplně jiný obraz → zakryto', () => {
    const g = makeGray(FW, FH);
    let s = 1;
    for (let i = 0; i < g.data.length; i++) { s = (s * 16807) % 2147483647; g.data[i] = s % 255; }
    expect(checkMovement(ref, g).verdict).toBe('blocked');
  });

  it('otisk přežije uložení', () => {
    const back = decodeGray(encodeGray(ref))!;
    expect(back.w).toBe(FW);
    expect(checkMovement(ref, back).verdict).toBe('stable');
  });
});
