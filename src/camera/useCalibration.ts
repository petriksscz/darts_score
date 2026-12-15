import { useCallback, useMemo, useState } from 'react';
import { type Calibration, adaptToResolution, loadCalibration, saveCalibration } from '../vision/calibration';

/** Uložená kalibrace + její přizpůsobení aktuálnímu rozlišení kamery. */
export function useCalibration(width: number, height: number) {
  const [stored, setStored] = useState<Calibration | null>(() => loadCalibration());

  const save = useCallback((c: Calibration | null) => {
    saveCalibration(c);
    setStored(c);
  }, []);

  const active = useMemo(() => (stored && width && height ? adaptToResolution(stored, width, height) : null), [stored, width, height]);
  const mismatch = !!stored && !!width && !active;

  return { stored, active, mismatch, save };
}
