import { polar } from '../vision/boardGeometry';
import type { Calibration } from '../vision/calibration';
import { cameraFromHomography, expectedDirFn } from '../vision/cameraModel';
import { type Pt, applyH } from '../vision/homography';

/** Výřez kolem terče, který se zpracovává (v px videa) a jeho zmenšení. */
export interface Crop {
  x0: number;
  y0: number;
  /** px výřezu na px videa */
  k: number;
  w: number;
  h: number;
}

const MAX_SIDE = 720; // výřez se zmenší, aby delší strana měla nejvýš tolik px

export function cropFor(cal: Calibration): Crop {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let a = 0; a < 360; a += 5) {
    const p = applyH(cal.boardToImage, polar(a, 245));
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  x0 = Math.max(0, Math.floor(x0));
  y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(cal.width, Math.ceil(x1));
  y1 = Math.min(cal.height, Math.ceil(y1));
  const k = Math.min(1, MAX_SIDE / Math.max(x1 - x0, y1 - y0));
  return { x0, y0, k, w: Math.max(16, Math.round((x1 - x0) * k)), h: Math.max(16, Math.round((y1 - y0) * k)) };
}

/** Vše, co detektor potřebuje z kalibrace: výřez, maska terče, očekávaný směr šipek. */
export function detectionSetup(cal: Calibration) {
  const crop = cropFor(cal);
  const toVideo = (p: Pt): Pt => ({ x: crop.x0 + p.x / crop.k, y: crop.y0 + p.y / crop.k });
  const mask = new Uint8Array(crop.w * crop.h);
  for (let y = 0; y < crop.h; y++)
    for (let x = 0; x < crop.w; x++) {
      const mm = applyH(cal.imageToBoard, toVideo({ x, y }));
      if (Math.hypot(mm.x, mm.y) < 240) mask[y * crop.w + x] = 1;
    }
  const model = cameraFromHomography(cal.boardToImage, cal.width, cal.height);
  const dirInVideo = expectedDirFn(model, cal.boardToImage);
  return { crop, toVideo, mask, expectedDir: (p: Pt) => dirInVideo(toVideo(p)), focalEstimated: model.focalEstimated };
}
