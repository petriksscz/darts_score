import type { Pt } from '../vision/homography';
import { type Gray, gradientMagnitude, grayFromRGBA } from '../vision/image';

let scratch: HTMLCanvasElement | null = null;

/** Zmenšený snímek z videa (RGBA) o šířce `width`. */
export function grabFrame(video: HTMLVideoElement, width: number): ImageData | null {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh || video.readyState < 2) return null;
  const w = Math.min(width, vw);
  const h = Math.round((w * vh) / vw);
  scratch ??= document.createElement('canvas');
  scratch.width = w;
  scratch.height = h;
  const ctx = scratch.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h);
}

export const FINGERPRINT_WIDTH = 192;

/** Otisk hran scény pro detekci posunu kamery. */
export function sceneFingerprint(video: HTMLVideoElement): Gray | null {
  const img = grabFrame(video, FINGERPRINT_WIDTH);
  return img ? gradientMagnitude(grayFromRGBA(img.data, img.width, img.height)) : null;
}

/** Umístění videa (object-fit: contain) v kontejneru: px videa → CSS px kontejneru. */
export interface Fit {
  ox: number;
  oy: number;
  s: number;
}

export function fitContain(boxW: number, boxH: number, vw: number, vh: number): Fit {
  const s = Math.min(boxW / vw, boxH / vh);
  return { s, ox: (boxW - vw * s) / 2, oy: (boxH - vh * s) / 2 };
}

export const toScreen = (f: Fit, p: Pt): Pt => ({ x: f.ox + p.x * f.s, y: f.oy + p.y * f.s });
export const toVideo = (f: Fit, p: Pt): Pt => ({ x: (p.x - f.ox) / f.s, y: (p.y - f.oy) / f.s });
