import { useEffect, useRef } from 'react';
import { currentLeg } from '../../domain/match';
import type { MatchState } from '../../domain/types';
import { useCamera } from '../../camera/useCamera';
import { useWakeLock } from '../../camera/useWakeLock';
import './CameraScreen.css';

interface Props {
  match: MatchState;
  onClose: () => void;
  onManual: () => void;
}

/**
 * Kamerový režim – FÁZE 1: živý obraz zadní kamery, stav kamery, pauza, wake lock.
 * Rozpoznávání šipek zatím NENÍ – obrazovka nic nezapisuje do skóre.
 */
export function CameraScreen({ match, onClose, onManual }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cam = useCamera(videoRef);
  const { start } = cam;
  useWakeLock(cam.status === 'live');

  useEffect(() => {
    void start();
  }, [start]);

  const leg = currentLeg(match);
  const active = match.currentPlayer;
  const live = cam.status === 'live';

  return (
    <div className="cam" role="dialog" aria-modal="true" aria-label="Kamerový režim">
      <video ref={videoRef} className="cam__video" playsInline muted autoPlay />

      {!live && (
        <div className="cam__placeholder">
          {cam.status === 'starting' && <p>Spouštím kameru…</p>}
          {cam.status === 'paused' && <p>Kamera je pozastavená.</p>}
          {(cam.status === 'error' || cam.status === 'unsupported') && <p className="cam__err">{cam.error}</p>}
          {cam.status !== 'starting' && cam.status !== 'unsupported' && (
            <button className="btn btn--primary" onClick={() => void cam.start()}>
              Spustit kameru
            </button>
          )}
        </div>
      )}

      <header className="cam__top">
        <button className="btn btn--ghost" onClick={onClose} aria-label="Zpět na scoreboard">
          ← Scoreboard
        </button>
        <div className="cam__players num">
          {([0, 1] as const).map((i) => (
            <span key={i} className={`cam__pl${active === i ? ' is-active' : ''}`}>
              <b>{match.config.players[i]}</b> {leg.remaining[i]}
            </span>
          ))}
        </div>
        {live ? (
          <button className="btn btn--ghost" onClick={cam.pause}>
            Pauza
          </button>
        ) : (
          <span />
        )}
      </header>

      <footer className="cam__bottom">
        <div className="cam__pills">
          <span className={`pill ${live ? 'pill--ok' : 'pill--warn'}`}>
            Kamera: {live ? `běží ${cam.width}×${cam.height}` : statusText(cam.status)}
          </span>
          <span className="pill pill--warn">Kalibrace: zatím není</span>
          <span className="pill pill--off">Rozpoznávání šipek: ve vývoji</span>
        </div>
        <div className="cam__visit">
          <span>
            Na tahu: <b>{active !== null ? match.config.players[active] : '—'}</b>
          </span>
          <span className="cam__note">Kamera zatím body nezapisuje – skóre zadejte hlasem nebo ručně.</span>
          <button className="btn" onClick={onManual}>
            Zadat ručně
          </button>
        </div>
      </footer>
    </div>
  );
}

function statusText(s: string): string {
  switch (s) {
    case 'starting':
      return 'spouštím';
    case 'paused':
      return 'pozastavena';
    case 'unsupported':
      return 'nepodporována';
    case 'error':
      return 'chyba';
    default:
      return 'vypnutá';
  }
}
