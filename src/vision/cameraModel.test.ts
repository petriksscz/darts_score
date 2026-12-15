import { describe, expect, it } from 'vitest';
import { cameraFromHomography, dartDirection, estimateFocal, syntheticCamera } from './cameraModel';
import { polar, sectorCenterAngle } from './boardGeometry';

describe('model kamery z kalibrace', () => {
  const setups: Array<[number, [number, number, number]]> = [
    [700, [250, -420, 520]], // vpravo dole, šikmo
    [650, [-300, -380, 480]], // vlevo dole
    [800, [0, 450, 600]], // nad terčem
    [600, [420, 0, 380]], // silně zboku
  ];
  for (const [f, pos] of setups) {
    it(`odhad f a směru šipek – kamera v ${pos.join(', ')}`, () => {
      const { cam, boardToImage } = syntheticCamera(1280, 720, f, pos);
      const fe = estimateFocal(boardToImage, 640, 360)!;
      expect(Math.abs(fe - f) / f).toBeLessThan(0.01);
      const model = cameraFromHomography(boardToImage, 1280, 720);
      expect(model.side).toBe(1);
      for (const p of [polar(sectorCenterAngle(20), 103), polar(sectorCenterAngle(3), 166), { x: 0, y: 0 }]) {
        const a = dartDirection(cam, p).dir;
        const b = dartDirection(model, p).dir;
        expect(a.x * b.x + a.y * b.y).toBeGreaterThan(0.999);
      }
    });
  }

  it('špatně odhadnutá f (o 30 %) mění směr šipky jen málo', () => {
    const { cam, boardToImage } = syntheticCamera(1280, 720, 700, [250, -420, 520]);
    const wrong = cameraFromHomography(boardToImage, 1280, 720, 900);
    for (const p of [polar(sectorCenterAngle(20), 103), polar(sectorCenterAngle(11), 166)]) {
      const a = dartDirection(cam, p).dir;
      const b = dartDirection(wrong, p).dir;
      expect(a.x * b.x + a.y * b.y).toBeGreaterThan(0.95);
    }
  });
});
