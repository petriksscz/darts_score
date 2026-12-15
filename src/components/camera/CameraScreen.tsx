import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { currentLeg } from '../../domain/match';
import type { MatchState } from '../../domain/types';
import { type Fit, fitContain, grabFrame, sceneFingerprint, toScreen, toVideo } from '../../camera/frame';
import { useCalibration } from '../../camera/useCalibration';
import { useCamera } from '../../camera/useCamera';
import { useMoveMonitor } from '../../camera/useMoveMonitor';
import { useWakeLock } from '../../camera/useWakeLock';
import { buildCalibration, checkCalibration } from '../../vision/calibration';
import { CALIBRATION_POINTS } from '../../vision/boardGeometry';
import { encodeGray } from '../../vision/image';
import type { Pt } from '../../vision/homography';
import { type RefineResult, refineCalibration } from '../../vision/refine';
import { CalibrationGuide } from './CalibrationGuide';
import { drawBoardGrid, drawDarts, drawEdges, drawHandles } from './drawOverlay';
import { CameraVisitPanel, valueOf } from './CameraVisitPanel';
import { useDartDetector } from '../../camera/useDartDetector';
import type { Dart } from '../../domain/darts';
import { MISS, labelOf } from '../../vision/scoreDart';
import './CameraScreen.css';

interface Props {
  match: MatchState;
  onClose: () => void;
  onManual: () => void;
  /** Zapsat návštěvu rozpoznanou kamerou (jednotlivé šipky). */
  onCommitVisit: (darts: Dart[]) => void;
  /** Poslední hlášení hry (zápis, bust…) a vrácení zpět. */
  feedback: { id: number; kind: string; text: string } | null;
  onUndo: () => void;
}

const HANDLE_HIT = 32; // CSS px
const LOUPE = 132; // CSS px
const LOUPE_ZOOM = 3;
const BOARD_POINTS = CALIBRATION_POINTS.map((c) => c.board);
/** Bod ťuknutý dál než toto (mm) od místa, kam podle hran terče patří, hlásíme jako chybný. */
const TAP_WARN_MM = 6;

/**
 * Kamerový režim – fáze 1 + 2: živý obraz, kalibrace (5 bodů → homografie → zpřesnění podle hran), síť terče přes obraz,
 * hlídání posunu kamery. Rozpoznávání šipek zatím NENÍ – obrazovka nic nezapisuje do skóre.
 */
export function CameraScreen({ match, onClose, onManual, onCommitVisit, feedback, onUndo }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);

  const cam = useCamera(videoRef);
  const { start } = cam;
  const live = cam.status === 'live';
  useWakeLock(live);
  useEffect(() => {
    void start();
  }, [start]);

  const calib = useCalibration(cam.width, cam.height);
  const [calibrating, setCalibrating] = useState(false);
  const [points, setPoints] = useState<Pt[]>([]);
  const [drag, setDrag] = useState<{
    index: number;
    offset: Pt;
    screen: Pt;
  } | null>(null);
  const [showGrid, setShowGrid] = useState(true);
  const move = useMoveMonitor(videoRef, calib.active, live && !calibrating);
  const [detectOn, setDetectOn] = useState(true);
  const detect = useDartDetector(videoRef, calib.active, live && !calibrating && detectOn && move.verdict !== 'moved');

  const check = useMemo(() => (points.length === CALIBRATION_POINTS.length ? checkCalibration(points) : null), [points]);

  // Automatické zpřesnění podle hran terče – po každé změně bodů (až po puštění prstu).
  const [refine, setRefine] = useState<{
    result: RefineResult | null;
    points: Pt[];
  } | null>(null);
  useEffect(() => {
    if (!calibrating || drag || !check?.ok || !live) return;
    const t = window.setTimeout(() => {
      const v = videoRef.current;
      const img = v ? grabFrame(v, cam.width) : null;
      const result = img
        ? refineCalibration({ w: img.width, h: img.height, data: img.data }, check.imageToBoard, points, BOARD_POINTS)
        : null;
      setRefine({ result, points });
    }, 120);
    return () => window.clearTimeout(t);
  }, [calibrating, drag, check, live, points, cam.width]);
  const refined = refine && refine.points === points ? refine.result : undefined; // undefined = ještě nepočítáno

  // velikost scény (pro přepočet px videa ↔ obrazovka)
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit: Fit | null = cam.width && box.w ? fitContain(box.w, box.h, cam.width, cam.height) : null;

  // vykreslení překryvu
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(box.w * dpr);
    c.height = Math.round(box.h * dpr);
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, box.w, box.h);
    if (!fit || !live) return;
    if (calibrating) {
      if (refined) {
        drawEdges(ctx, fit, refined.edges);
        drawBoardGrid(ctx, fit, refined.boardToImage, '#4ade80');
      } else if (check?.ok) drawBoardGrid(ctx, fit, check.boardToImage, '#fcd34d');
      drawHandles(ctx, fit, points, drag?.index ?? null);
    } else if (calib.active && showGrid) {
      drawBoardGrid(ctx, fit, calib.active.boardToImage, move.verdict === 'moved' ? '#f87171' : '#67e8f9', 0.75);
    }
    if (!calibrating) drawDarts(ctx, fit, detect.darts.map((d) => ({ tip: d.tip, tail: d.tail, label: d.override || d.scored.certain ? labelOfDart(valueOf(d)) : '?', certain: !!d.override || d.scored.certain })));
  }, [box, fit?.s, fit?.ox, fit?.oy, live, calibrating, check, refined, points, drag, calib.active, showGrid, move.verdict, detect.darts]); // eslint-disable-line react-hooks/exhaustive-deps

  // lupa – detail videa pod prstem
  const drawLoupe = useCallback(
    (center: Pt) => {
      const l = loupeRef.current;
      const v = videoRef.current;
      if (!l || !v || !fit) return;
      const dpr = window.devicePixelRatio || 1;
      l.width = LOUPE * dpr;
      l.height = LOUPE * dpr;
      const ctx = l.getContext('2d');
      if (!ctx) return;
      const span = LOUPE / (fit.s * LOUPE_ZOOM); // px videa
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(v, center.x - span / 2, center.y - span / 2, span, span, 0, 0, l.width, l.height);
      ctx.strokeStyle = '#ffd60a';
      ctx.lineWidth = 1.5 * dpr;
      const m = l.width / 2;
      ctx.beginPath();
      ctx.moveTo(m - 14 * dpr, m);
      ctx.lineTo(m - 4 * dpr, m);
      ctx.moveTo(m + 4 * dpr, m);
      ctx.lineTo(m + 14 * dpr, m);
      ctx.moveTo(m, m - 14 * dpr);
      ctx.lineTo(m, m - 4 * dpr);
      ctx.moveTo(m, m + 4 * dpr);
      ctx.lineTo(m, m + 14 * dpr);
      ctx.stroke();
    },
    [fit],
  );

  useEffect(() => {
    if (drag) drawLoupe(points[drag.index]);
  }, [drag, points, drawLoupe]);

  const local = (e: React.PointerEvent): Pt => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const clampV = (p: Pt): Pt => ({
    x: Math.max(0, Math.min(cam.width, p.x)),
    y: Math.max(0, Math.min(cam.height, p.y)),
  });

  const onPointerDown = (e: React.PointerEvent) => {
    if (!calibrating || !fit || !live) return;
    const s = local(e);
    let best = -1;
    let bestD = HANDLE_HIT;
    points.forEach((p, i) => {
      const q = toScreen(fit, p);
      const d = Math.hypot(q.x - s.x, q.y - s.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    (e.target as Element).setPointerCapture(e.pointerId);
    if (best >= 0) {
      const q = toScreen(fit, points[best]);
      setDrag({
        index: best,
        offset: { x: q.x - s.x, y: q.y - s.y },
        screen: s,
      });
    } else if (points.length < CALIBRATION_POINTS.length) {
      const p = clampV(toVideo(fit, s));
      setPoints((ps) => [...ps, p]);
      setDrag({ index: points.length, offset: { x: 0, y: 0 }, screen: s });
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag || !fit) return;
    const s = local(e);
    const p = clampV(toVideo(fit, { x: s.x + drag.offset.x, y: s.y + drag.offset.y }));
    setPoints((ps) => ps.map((q, i) => (i === drag.index ? p : q)));
    setDrag({ ...drag, screen: s });
  };
  const onPointerUp = () => setDrag(null);

  const startCalibration = () => {
    setPoints(calib.active ? calib.active.points.map((p) => ({ ...p })) : []);
    setCalibrating(true);
  };
  const saveCalibration = () => {
    const v = videoRef.current;
    const cal = buildCalibration(cam.width, cam.height, points, v ? sceneFingerprint(v) : null, refined ?? null);
    if (!cal) return;
    calib.save(cal);
    setCalibrating(false);
  };
  const acceptCurrentView = () => {
    const v = videoRef.current;
    const fp = v ? sceneFingerprint(v) : null;
    if (calib.active && fp)
      calib.save({
        ...calib.active,
        fingerprint: encodeGray(fp),
        createdAt: Date.now(),
      });
  };

  const leg = currentLeg(match);
  const active = match.currentPlayer;
  const step = Math.min(points.length, CALIBRATION_POINTS.length);

  let calPill: { cls: string; text: string };
  if (!calib.stored) calPill = { cls: 'pill--warn', text: 'Kalibrace: chybí' };
  else if (calib.mismatch) calPill = { cls: 'pill--warn', text: 'Kalibrace: jiné rozlišení kamery' };
  else if (move.verdict === 'moved') calPill = { cls: 'pill--bad', text: 'Kamera se pohnula!' };
  else if (move.verdict === 'blocked') calPill = { cls: 'pill--warn', text: 'Výhled na terč je zakrytý' };
  else
    calPill = {
      cls: 'pill--ok',
      text: `Kalibrace OK${calib.active ? ` (±${calib.active.errorMax.toFixed(1)} mm${calib.active.refined ? '' : ', ruční'})` : ''}`,
    };

  return (
    <div className="cam" role="dialog" aria-modal="true" aria-label="Kamerový režim">
      <div
        className={`cam__stage${calibrating ? ' is-calibrating' : ''}`}
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <video ref={videoRef} className="cam__video" playsInline muted autoPlay />
        <canvas ref={canvasRef} className="cam__overlay" />
        {drag && (
          <canvas
            ref={loupeRef}
            className="cam__loupe"
            style={{
              left: Math.min(Math.max(drag.screen.x - LOUPE / 2, 4), box.w - LOUPE - 4),
              top: drag.screen.y - LOUPE - 48 >= 0 ? drag.screen.y - LOUPE - 48 : drag.screen.y + 48,
            }}
          />
        )}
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
      </div>

      <aside className="cam__side">
        <div className="cam__row">
          <button className="btn btn--ghost" onClick={onClose} aria-label="Zpět na scoreboard">
            ← Scoreboard
          </button>
          {live ? (
            <button className="btn btn--ghost" onClick={cam.pause}>
              Pauza
            </button>
          ) : null}
        </div>

        {!calibrating && (
          <div className="cam__players num">
            {([0, 1] as const).map((i) => (
              <span key={i} className={`cam__pl${active === i ? ' is-active' : ''}`}>
                <b>{match.config.players[i]}</b> {leg.remaining[i]}
              </span>
            ))}
          </div>
        )}
        {!calibrating && feedback && (
          <div className={`cam__fb fb--${feedback.kind}`} key={feedback.id}>
            <span>{feedback.text}</span>
            <button className="btn btn--ghost" onClick={onUndo}>
              Zpět
            </button>
          </div>
        )}

        {calibrating ? (
          <div className="cam__cal">
            <CalibrationGuide step={step} />
            <div className="cam__btns">
              <button className="btn" onClick={() => setPoints((p) => p.slice(0, -1))} disabled={points.length === 0}>
                Zpět bod
              </button>
              <button className="btn" onClick={() => setPoints([])} disabled={points.length === 0}>
                Znovu
              </button>
              <button className="btn btn--ghost" onClick={() => setCalibrating(false)}>
                Zrušit
              </button>
              <button className="btn btn--green" onClick={saveCalibration} disabled={!check?.ok || !live || refined === undefined}>
                Uložit kalibraci
              </button>
            </div>
            {check && !check.ok && <p className="cam__msg cam__msg--bad">{check.error}</p>}
            {check?.ok && refined === undefined && <p className="cam__msg">Hledám hrany terče…</p>}
            {check?.ok && refined && (
              <p className="cam__msg cam__msg--ok">
                Zpřesněno podle obrazu terče ({refined.ringEdges + refined.wireEdges} hran), odchylka ±{refined.rmsMm.toFixed(1)} mm.
                Zkontrolujte, že zelená síť sedí na drátech.
              </p>
            )}
            {check?.ok &&
              refined?.userErrorMm.map((e, i) =>
                e > TAP_WARN_MM ? (
                  <p key={i} className="cam__msg cam__msg--warn">
                    Bod {i + 1} ({CALIBRATION_POINTS[i].label.toLowerCase()}) byl ťuknut asi {Math.round(e)} mm vedle – síť je opravena
                    podle obrazu. Případně ho přetáhněte.
                  </p>
                ) : null,
              )}
            {check?.ok && refined === null && (
              <p className="cam__msg cam__msg--warn">
                Automatické zpřesnění nenašlo dost hran terče (světlo, odlesky, terč mimo záběr?). Používá se ruční kalibrace
                {check.warning ? '' : ` (±${check.errorMax.toFixed(1)} mm)`} – body pečlivě doladěte s lupou, aby žlutá síť seděla na
                drátech.
              </p>
            )}
            {check?.ok && refined === null && check.warning && <p className="cam__msg cam__msg--warn">{check.warning}</p>}
          </div>
        ) : (
          <>
            <div className="cam__pills">
              <span className={`pill ${live ? 'pill--ok' : 'pill--warn'}`}>
                Kamera: {live ? `běží ${cam.width}×${cam.height}` : statusText(cam.status)}
              </span>
              <span
                className={`pill ${calPill.cls}`}
                title={move.correlation !== null ? `shoda scény ${move.correlation.toFixed(2)}` : undefined}
              >
                {calPill.text}
              </span>
              <span className="pill pill--warn" title="Ověřeno jen na syntetických snímcích">Rozpoznávání: zkušební verze</span>
            </div>
            {move.verdict === 'moved' && (
              <p className="cam__msg cam__msg--bad">Obraz se posunul proti kalibraci. Zkontrolujte síť – pokud nesedí, překalibrujte.</p>
            )}
            <div className="cam__btns">
              <button
                className={`btn ${calib.active && move.verdict !== 'moved' ? '' : 'btn--primary'}`}
                onClick={startCalibration}
                disabled={!live}
              >
                {calib.stored ? 'Kalibrovat znovu' : 'Kalibrovat terč'}
              </button>
              {move.verdict === 'moved' && (
                <button className="btn" onClick={acceptCurrentView}>
                  Síť sedí, pokračovat
                </button>
              )}
              {calib.active && (
                <button className="btn btn--ghost" onClick={() => setShowGrid((g) => !g)}>
                  {showGrid ? 'Skrýt síť' : 'Ukázat síť'}
                </button>
              )}
            </div>
            {calib.active ? (
              <CameraVisitPanel
                playerName={active !== null ? match.config.players[active] : '—'}
                remaining={active !== null ? leg.remaining[active] : null}
                darts={detect.darts}
                status={detect.status}
                perf={detect.perf}
                enabled={detectOn}
                onToggle={() => setDetectOn((v) => !v)}
                onPick={detect.override}
                onRemove={detect.remove}
                onAddMiss={() => detect.addManual(MISS)}
                onClear={detect.clearList}
                onCommit={(darts) => {
                  onCommitVisit(darts);
                  detect.clearList();
                }}
              />
            ) : (
              <div className="cam__visit">
                <span className="cam__note">Pro rozpoznávání šipek nejdřív zkalibrujte terč.</span>
                <button className="btn" onClick={onManual}>
                  Zadat ručně
                </button>
              </div>
            )}
          </>
        )}
      </aside>
    </div>
  );
}

function labelOfDart(d: Dart): string {
  return d.segment === 0 ? 'Vedle' : labelOf(d);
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
