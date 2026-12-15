import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dart } from '../domain/darts';
import type { Calibration } from '../vision/calibration';
import { DartDetector, type DetectorEvent } from '../vision/dartDetector';
import { type Pt, applyH } from '../vision/homography';
import { detectionSetup } from './detectSetup';
import { type ScoredDart, scoreTip } from '../vision/scoreDart';

const FRAME_MS = 90; // ~11 snímků/s stačí: šipka je po zapíchnutí v klidu

export interface CameraDart {
  id: number;
  /** Hrot v px videa. */
  tip: Pt;
  tail: Pt;
  scored: ScoredDart;
  /** Ručně opravená / potvrzená hodnota. */
  override: Dart | null;
  confidence: number;
}

export type DetectStatus = 'off' | 'waiting' | 'motion' | 'unclear' | 'blocked';


/**
 * Rozpoznávání šipek z živého videa: snímek výřezu kolem terče → DartDetector → hrot → mm → hodnota.
 * Běží jen když `enabled` (kalibrováno, kamera běží, rozpoznávání zapnuté).
 */
export function useDartDetector(videoRef: React.RefObject<HTMLVideoElement | null>, cal: Calibration | null, enabled: boolean) {
  const [darts, setDarts] = useState<CameraDart[]>([]);
  const [status, setStatus] = useState<DetectStatus>('off');
  const [perf, setPerf] = useState<{ ms: number; fps: number }>({ ms: 0, fps: 0 });
  const detRef = useRef<DartDetector | null>(null);
  const idRef = useRef(1);

  const setup = useMemo(() => (cal ? detectionSetup(cal) : null), [cal]);

  const reset = useCallback(() => {
    detRef.current?.reset();
    setDarts([]);
  }, []);

  useEffect(() => {
    if (!enabled || !setup || !cal) {
      setStatus('off');
      detRef.current = null;
      return;
    }
    const { crop } = setup;
    const det = new DartDetector(crop.w, crop.h, { mask: setup.mask, expectedDir: setup.expectedDir });
    detRef.current = det;
    setDarts([]);
    setStatus('waiting');
    const canvas = document.createElement('canvas');
    canvas.width = crop.w;
    canvas.height = crop.h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    let stopped = false;
    let last = 0;
    let frames = 0;
    let fpsT0 = performance.now();
    let msAvg = 0;
    let timer = 0;
    let vfc = 0;

    const handle = (ev: DetectorEvent) => {
      switch (ev.type) {
        case 'motion':
          setStatus('motion');
          break;
        case 'darts':
          setStatus('waiting');
          setDarts((prev) => [
            ...prev,
            ...ev.darts.map((b) => {
              const tip = setup.toVideo(b.tip);
              return {
                id: idRef.current++,
                tip,
                tail: setup.toVideo(b.tail),
                scored: scoreTip(applyH(cal.imageToBoard, tip), b.confidence, b.occluded, 1.0, applyH(cal.imageToBoard, setup.toVideo(b.tipFar))),
                override: null,
                confidence: b.confidence,
              };
            }),
          ]);
          break;
        case 'cleared':
          setStatus('waiting');
          setDarts([]);
          break;
        case 'big-change':
          setStatus('blocked');
          break;
        case 'nothing':
          setStatus('waiting');
          break;
      }
    };

    const tick = () => {
      if (stopped) return;
      const v = videoRef.current;
      const now = performance.now();
      if (v && ctx && v.readyState >= 2 && now - last >= FRAME_MS) {
        last = now;
        const t0 = performance.now();
        ctx.drawImage(v, crop.x0, crop.y0, crop.w / crop.k, crop.h / crop.k, 0, 0, crop.w, crop.h);
        const img = ctx.getImageData(0, 0, crop.w, crop.h);
        for (const e of det.push({ w: crop.w, h: crop.h, data: img.data })) handle(e);
        const dt = performance.now() - t0;
        msAvg = msAvg ? msAvg * 0.9 + dt * 0.1 : dt;
        frames++;
        if (now - fpsT0 > 1000) {
          setPerf({ ms: Math.round(msAvg * 10) / 10, fps: Math.round((frames * 1000) / (now - fpsT0)) });
          frames = 0;
          fpsT0 = now;
        }
      }
      schedule();
    };
    const schedule = () => {
      const v = videoRef.current as (HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }) | null;
      if (v?.requestVideoFrameCallback) vfc = v.requestVideoFrameCallback(tick);
      else timer = window.setTimeout(tick, FRAME_MS / 2);
    };
    schedule();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      const v = videoRef.current as (HTMLVideoElement & { cancelVideoFrameCallback?: (h: number) => void }) | null;
      if (vfc) v?.cancelVideoFrameCallback?.(vfc);
      detRef.current = null;
    };
  }, [enabled, setup, cal, videoRef]);

  const override = useCallback((id: number, d: Dart | null) => setDarts((ds) => ds.map((x) => (x.id === id ? { ...x, override: d } : x))), []);
  const remove = useCallback((id: number) => setDarts((ds) => ds.filter((x) => x.id !== id)), []);
  const addManual = useCallback(
    (d: Dart) =>
      setDarts((ds) => [
        ...ds,
        {
          id: idRef.current++,
          tip: { x: -1, y: -1 },
          tail: { x: -1, y: -1 },
          scored: { dart: d, label: '', points: 0, mm: { x: 0, y: 0 }, wireMm: 99, options: [d], certain: true, reason: null },
          override: d,
          confidence: 1,
        },
      ]),
    [],
  );

  /** Vyprázdní seznam návštěvy, ale detektor si pamatuje šipky v terči (vytažení se pozná). */
  const clearList = useCallback(() => setDarts([]), []);

  return { darts, status, perf, reset, clearList, override, remove, addManual, focalEstimated: setup?.focalEstimated ?? false };
}
