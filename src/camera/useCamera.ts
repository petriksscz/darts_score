import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraStatus = 'idle' | 'starting' | 'live' | 'paused' | 'error' | 'unsupported';

export interface CameraState {
  status: CameraStatus;
  error: string | null;
  /** Skutečné rozlišení streamu (může se lišit od požadovaného). */
  width: number;
  height: number;
}

export function cameraSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;
}

function describeError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Přístup ke kameře byl zamítnut. Povolte kameru v nastavení prohlížeče pro tuto stránku.';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Zařízení nemá použitelnou kameru.';
    case 'NotReadableError':
    case 'AbortError':
      return 'Kameru právě používá jiná aplikace. Zavřete ji a zkuste to znovu.';
    default:
      return `Kameru se nepodařilo spustit${e instanceof Error && e.message ? `: ${e.message}` : '.'}`;
  }
}

/**
 * Zadní kamera do <video>. Při skrytí stránky (zamknutí, přepnutí aplikace) se stream zastaví
 * – šetří baterii a iOS ho stejně utne – a po návratu se sám obnoví, pokud nebyl ručně pozastaven.
 */
export function useCamera(videoRef: React.RefObject<HTMLVideoElement | null>) {
  const [state, setState] = useState<CameraState>({
    status: cameraSupported() ? 'idle' : 'unsupported',
    error: cameraSupported() ? null : 'Tento prohlížeč neumožňuje přístup ke kameře (je potřeba HTTPS a moderní prohlížeč).',
    width: 0,
    height: 0,
  });
  const streamRef = useRef<MediaStream | null>(null);
  const wantedRef = useRef(false); // uživatel chce kameru zapnutou
  const startingRef = useRef(false);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, [videoRef]);

  const start = useCallback(async () => {
    wantedRef.current = true;
    if (!cameraSupported() || startingRef.current || streamRef.current) return;
    startingRef.current = true;
    setState((s) => ({ ...s, status: 'starting', error: null }));
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
      });
      if (!wantedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      track.addEventListener('ended', () => {
        // Systém kameru odebral (jiná aplikace, odpojení, odebrané oprávnění).
        streamRef.current = null;
        setState((s) => ({ ...s, status: 'error', error: 'Kamera byla odpojena. Klepněte na „Spustit kameru“.' }));
      });
      const v = videoRef.current;
      if (v) {
        v.srcObject = stream;
        await v.play().catch(() => undefined);
      }
      const set = track.getSettings();
      setState({ status: 'live', error: null, width: set.width ?? v?.videoWidth ?? 0, height: set.height ?? v?.videoHeight ?? 0 });
    } catch (e) {
      setState((s) => ({ ...s, status: 'error', error: describeError(e) }));
    } finally {
      startingRef.current = false;
    }
  }, [videoRef]);

  const pause = useCallback(() => {
    wantedRef.current = false;
    stopTracks();
    setState((s) => (s.status === 'unsupported' ? s : { ...s, status: 'paused' }));
  }, [stopTracks]);

  useEffect(() => {
    const onVis = () => {
      if (document.hidden) {
        if (streamRef.current) {
          stopTracks();
          setState((s) => ({ ...s, status: 'paused' }));
        }
      } else if (wantedRef.current) void start();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      wantedRef.current = false;
      stopTracks();
    };
  }, [start, stopTracks]);

  return { ...state, start, pause };
}
