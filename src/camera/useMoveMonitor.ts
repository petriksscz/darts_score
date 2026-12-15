import { useEffect, useRef, useState } from 'react';
import { type Calibration, type MoveVerdict, checkMovement, fingerprintOf } from '../vision/calibration';
import { sceneFingerprint } from './frame';

export interface MoveState {
  verdict: MoveVerdict;
  correlation: number | null;
}

const INTERVAL_MS = 2000;

/**
 * Každé 2 s porovná scénu s otiskem z kalibrace. „Pohnula se“ hlásí až po 2 shodných kontrolách
 * (aby ji nespustila ruka u terče) a drží to, dokud uživatel nepřekalibruje nebo nepotvrdí.
 */
export function useMoveMonitor(videoRef: React.RefObject<HTMLVideoElement | null>, cal: Calibration | null, enabled: boolean) {
  const [state, setState] = useState<MoveState>({ verdict: 'stable', correlation: null });
  const streak = useRef<{ v: MoveVerdict; n: number }>({ v: 'stable', n: 0 });

  useEffect(() => {
    setState({ verdict: 'stable', correlation: null });
    streak.current = { v: 'stable', n: 0 };
  }, [cal]);

  useEffect(() => {
    const ref = cal ? fingerprintOf(cal) : null;
    if (!enabled || !ref) return;
    const id = window.setInterval(() => {
      const v = videoRef.current;
      const cur = v ? sceneFingerprint(v) : null;
      if (!cur || cur.w !== ref.w || cur.h !== ref.h) return;
      const r = checkMovement(ref, cur);
      const s = streak.current;
      streak.current = r.verdict === s.v ? { v: s.v, n: s.n + 1 } : { v: r.verdict, n: 1 };
      setState((prev) => {
        if (prev.verdict === 'moved') return { ...prev, correlation: r.correlation }; // drží se
        const confirmed = streak.current.n >= 2 ? streak.current.v : prev.verdict === 'blocked' && r.verdict !== 'stable' ? 'blocked' : r.verdict === 'stable' ? 'stable' : prev.verdict;
        return { verdict: confirmed, correlation: r.correlation };
      });
    }, INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [videoRef, cal, enabled]);

  return state;
}
