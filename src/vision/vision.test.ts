import { describe, expect, it } from 'vitest';
import { dartLabel } from '../domain/darts';
import { BOARD_MM, CALIBRATION_POINTS, SEGMENT_ORDER, polar, scoreAt, sectorCenterAngle } from './boardGeometry';
import { type Mat3, type Pt, applyH, computeHomography, invertH, reprojectionError } from './homography';

const label = (p: Pt) => {
  const d = scoreAt(p).dart;
  return d.segment === 0 ? 'MISS' : dartLabel(d);
};

describe('geometrie terče', () => {
  it('každá výseč ve všech kruzích (středy polí)', () => {
    const rings: Array<[number, string]> = [
      [(BOARD_MM.outerBull + BOARD_MM.tripleInner) / 2, 'S'],
      [(BOARD_MM.tripleInner + BOARD_MM.tripleOuter) / 2, 'T'],
      [(BOARD_MM.tripleOuter + BOARD_MM.doubleInner) / 2, 'S'],
      [(BOARD_MM.doubleInner + BOARD_MM.doubleOuter) / 2, 'D'],
    ];
    for (const n of SEGMENT_ORDER)
      for (const [r, prefix] of rings) expect(label(polar(sectorCenterAngle(n), r))).toBe(`${prefix}${n}`);
  });

  it('standardní rozmístění čísel: 20 nahoře, 6 vpravo, 3 dole, 11 vlevo', () => {
    expect(scoreAt({ x: 0, y: 140 }).sector).toBe(20);
    expect(scoreAt({ x: 140, y: 0 }).sector).toBe(6);
    expect(scoreAt({ x: 0, y: -140 }).sector).toBe(3);
    expect(scoreAt({ x: -140, y: 0 }).sector).toBe(11);
  });

  it('bull a outer bull', () => {
    expect(label({ x: 0, y: 0 })).toBe('Bull');
    expect(label({ x: 5, y: 3 })).toBe('Bull');
    expect(label({ x: 0, y: 10 })).toBe('25');
    expect(label({ x: 0, y: 16.5 })).toBe('S20');
  });

  it('mimo terč', () => {
    expect(label({ x: 0, y: 171 })).toBe('MISS');
    expect(scoreAt({ x: 120, y: 160 }).ring).toBe('miss');
  });

  it('hranice výsečí: 20 | 1 na 9°', () => {
    expect(scoreAt(polar(8.9, 60)).sector).toBe(20);
    expect(scoreAt(polar(9.1, 60)).sector).toBe(1);
    expect(scoreAt(polar(351.1, 60)).sector).toBe(20);
    expect(scoreAt(polar(350.9, 60)).sector).toBe(5);
  });

  it('hranice kruhů: triple 99–107, double 162–170', () => {
    const a = sectorCenterAngle(20);
    expect(label(polar(a, 98.5))).toBe('S20');
    expect(label(polar(a, 99.5))).toBe('T20');
    expect(label(polar(a, 106.5))).toBe('T20');
    expect(label(polar(a, 107.5))).toBe('S20');
    expect(label(polar(a, 161.5))).toBe('S20');
    expect(label(polar(a, 169.5))).toBe('D20');
  });

  it('vzdálenost k drátu: střed pole daleko, hranice blízko', () => {
    expect(scoreAt(polar(sectorCenterAngle(20), 103)).wireDistance).toBeGreaterThan(3.5);
    expect(scoreAt(polar(9.2, 60)).wireDistance).toBeLessThan(0.5);
    expect(scoreAt(polar(0, 99.3)).wireDistance).toBeLessThan(0.5);
  });
});

/** Simulovaná kamera: natočení, náklon (perspektiva), posun, měřítko mm → px. */
function cameraH(tiltX = 0.0012, tiltY = -0.0008, rotDeg = 7): Mat3 {
  const r = (rotDeg * Math.PI) / 180;
  const s = 1.6; // px na mm
  // board (mm, y nahoru) → obraz (px, y dolů), s perspektivním členem
  return [
    s * Math.cos(r), s * Math.sin(r), 640,
    s * Math.sin(r), -s * Math.cos(r), 360,
    tiltX, tiltY, 1,
  ];
}

describe('homografie', () => {
  it('přesně obnoví známou transformaci ze 4 i 5 bodů', () => {
    const H0 = cameraH();
    const board = CALIBRATION_POINTS.map((c) => c.board);
    const img = board.map((p) => applyH(H0, p));
    // 4 body = čtyři okraje double (střed + 20 + 3 by ležely na přímce), 5 bodů = vše
    for (const from of [1, 0]) {
      const H = computeHomography(img.slice(from), board.slice(from)); // obraz → terč
      const test = { x: 37, y: -88 };
      const back = applyH(H, applyH(H0, test));
      expect(back.x).toBeCloseTo(test.x, 6);
      expect(back.y).toBeCloseTo(test.y, 6);
    }
  });

  it('inverze', () => {
    const H = cameraH();
    const p = { x: 12, y: 34 };
    const q = applyH(invertH(H), applyH(H, p));
    expect(q.x).toBeCloseTo(12, 9);
    expect(q.y).toBeCloseTo(34, 9);
  });

  it('odmítne degenerované body', () => {
    const pts = [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 3 }];
    expect(() => computeHomography(pts, pts)).toThrow();
  });

  it('šikmý pohled + nepřesné kliknutí (±2 px): středy všech polí se vyhodnotí správně', () => {
    const H0 = cameraH(0.0018, 0.0011, -12);
    const board = CALIBRATION_POINTS.map((c) => c.board);
    const jitter = [[1.5, -2], [-2, 1], [2, 2], [-1, -2], [1, 1.5]];
    const clicks = board.map((p, i) => {
      const q = applyH(H0, p);
      return { x: q.x + jitter[i][0], y: q.y + jitter[i][1] };
    });
    const H = computeHomography(clicks, board);
    expect(reprojectionError(H, clicks, board).max).toBeLessThan(3); // mm

    let ok = 0;
    let total = 0;
    for (const n of SEGMENT_ORDER) {
      for (const r of [57, 103, 135, 166]) {
        const truth = polar(sectorCenterAngle(n), r);
        const seen = applyH(H, applyH(H0, truth)); // obraz → zpět na terč přes kalibraci
        total++;
        if (label(seen) === label(truth)) ok++;
      }
    }
    expect(ok).toBe(total);
  });
});
