import { useEffect } from 'react';

/** Drží displej rozsvícený, dokud je `active` (Screen Wake Lock API; kde chybí, nic se neděje). */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let disposed = false;
    const acquire = async () => {
      if (document.hidden || disposed) return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (disposed) void lock.release();
      } catch {
        /* např. úsporný režim baterie – ignorujeme */
      }
    };
    const onVis = () => {
      if (!document.hidden) void acquire(); // zámek se při skrytí stránky sám uvolní
    };
    void acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVis);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}
