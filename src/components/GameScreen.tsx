import { useCallback, useEffect, useRef, useState } from 'react';
import { isFinishable } from '../domain/checkout';
import { dartScore, isDouble } from '../domain/darts';
import { currentLeg } from '../domain/match';
import { computePlayerStats } from '../domain/stats';
import type { MatchState, PlayerIndex } from '../domain/types';
import type { AppAction, AppState, GameCommand } from '../state/gameReducer';
import { useVoiceControl } from '../voice/useVoiceControl';
import { CameraScreen } from './camera/CameraScreen';
import { CheckoutDialog } from './CheckoutDialog';
import { FeedbackBar } from './FeedbackBar';
import { HelpDialog } from './HelpDialog';
import { ManualDialog } from './ManualDialog';
import { MatchHeader } from './MatchHeader';
import { MicBar } from './MicBar';
import { PlayerPanel } from './PlayerPanel';
import { StatsPanel } from './StatsPanel';
import { WinnerOverlay } from './WinnerOverlay';
import './GameScreen.css';

interface Props {
  state: AppState;
  match: MatchState;
  dispatch: (a: AppAction) => void;
}

export function GameScreen({ state, match, dispatch }: Props) {
  const [typed, setTyped] = useState('');
  const [showStats, setShowStats] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const cameraVisitSeq = useRef(0);

  const manual = useCallback((command: GameCommand) => dispatch({ type: 'command', command, source: 'manual' }), [dispatch]);

  // Hlas čte aktuální stav přes ref (promluva může dorazit kdykoli).
  const pendingRef = useRef(state.pendingCheckout);
  pendingRef.current = state.pendingCheckout;
  const remainingRef = useRef<number | null>(null);
  remainingRef.current = match.currentPlayer !== null ? currentLeg(match).remaining[match.currentPlayer] : null;

  const voice = useVoiceControl({
    getContext: () => ({ awaitingCheckoutDarts: pendingRef.current !== null, remaining: remainingRef.current }),
    onCommand: (command, utteranceId) => dispatch({ type: 'command', command, source: 'voice', commandId: utteranceId }),
  });

  const leg = currentLeg(match);
  const active = match.currentPlayer;
  const over = match.winner !== null;
  const remaining = active !== null ? leg.remaining[active] : 0;

  // Klávesové zkratky: čísla, Enter, Backspace, Z = zpět, mezerník = push-to-talk.
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const typedRef = useRef(typed);
  typedRef.current = typed;
  useEffect(() => {
    const isField = (t: EventTarget | null) => t instanceof HTMLElement && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName);
    const down = (e: KeyboardEvent) => {
      if (isField(e.target) || e.metaKey || e.altKey) return;
      if (e.ctrlKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        manual({ type: 'undo' });
        return;
      }
      if (e.ctrlKey) return;
      if (e.code === 'Space' && voiceRef.current.mode === 'ptt') {
        e.preventDefault();
        if (!e.repeat) voiceRef.current.pressStart();
        return;
      }
      if (/^[0-9]$/.test(e.key)) {
        const next = (typedRef.current + e.key).replace(/^0+(?=\d)/, '');
        if (+next <= 180) setTyped(next);
      } else if (e.key === 'Backspace') setTyped((t) => t.slice(0, -1));
      else if (e.key === 'Escape') {
        setTyped('');
        setShowHelp(false);
        setShowManual(false);
        setShowStats(false);
        manual({ type: 'cancel' });
      } else if (e.key === 'Enter' && typedRef.current !== '' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        manual({ type: 'score', points: parseInt(typedRef.current, 10) });
        setTyped('');
      } else if (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'u') manual({ type: 'undo' });
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space' && voiceRef.current.mode === 'ptt') voiceRef.current.pressEnd();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [manual]);

  const panel = (i: PlayerIndex) => (
    <PlayerPanel
      index={i}
      name={match.config.players[i]}
      leg={leg}
      active={active === i}
      isWinner={match.winner === i}
      format={match.config.format}
      setsWon={match.setsWon[i]}
      legsWonInSet={match.config.format.kind === 'sets' ? match.legsWonInSet[i] : match.legsWonTotal[i]}
      stats={computePlayerStats(match, i)}
    />
  );

  return (
    <div className="game">
      <MatchHeader
        match={match}
        onStats={() => setShowStats(true)}
        onMenu={() => setConfirmExit(true)}
        onHelp={() => setShowHelp(true)}
        onManual={() => setShowManual(true)}
        onCamera={() => setShowCamera(true)}
      />

      <section className="game__board" aria-label="Scoreboard">
        {panel(0)}
        {panel(1)}
      </section>

      <MicBar voice={voice} disabled={over} onManual={() => setShowManual(true)} />

      <FeedbackBar feedback={state.feedback} onUndo={() => manual({ type: 'undo' })} typed={showManual ? '' : typed} />

      {showCamera && (
        <CameraScreen
          match={match}
          onClose={() => setShowCamera(false)}
          onManual={() => setShowManual(true)}
          feedback={state.feedback}
          onUndo={() => manual({ type: 'undo' })}
          onCommitVisit={(darts) => {
            const points = darts.reduce((a, d) => a + (d.segment === 0 ? 0 : dartScore(d)), 0);
            const last = darts[darts.length - 1];
            dispatch({
              type: 'command',
              command: { type: 'score', points, darts: darts.length, endsOnDouble: !!last && isDouble(last) },
              source: 'camera',
              commandId: `camera-visit-${++cameraVisitSeq.current}-${Date.now()}`,
            });
          }}
        />
      )}

      {showHelp && <HelpDialog voice={voice} onClose={() => setShowHelp(false)} />}

      {showManual && (
        <ManualDialog
          disabled={over}
          value={typed}
          onChange={setTyped}
          onSubmit={(points) => manual({ type: 'score', points })}
          onUndo={() => manual({ type: 'undo' })}
          onBust={() => manual({ type: 'bust' })}
          onCheckout={() => manual({ type: 'checkout' })}
          canCheckout={!over && isFinishable(remaining)}
          onClose={() => setShowManual(false)}
        />
      )}

      {state.pendingCheckout && (
        <CheckoutDialog
          pending={state.pendingCheckout}
          playerName={match.config.players[state.pendingCheckout.player]}
          onDarts={(darts) => manual({ type: 'darts', darts })}
          onBust={() => manual({ type: 'bust' })}
          onCancel={() => manual({ type: 'cancel' })}
        />
      )}

      {showStats && <StatsPanel match={match} onClose={() => setShowStats(false)} />}

      <WinnerOverlay
        match={match}
        onRematch={() => dispatch({ type: 'rematch' })}
        onNew={() => dispatch({ type: 'exit' })}
        onUndo={() => manual({ type: 'undo' })}
      />

      {confirmExit && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <h2>Ukončit zápas?</h2>
            <p style={{ color: 'var(--muted)' }}>Rozehraný zápas bude smazán.</p>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
              <button className="btn" onClick={() => setConfirmExit(false)} autoFocus>
                Pokračovat ve hře
              </button>
              <button
                className="btn btn--red"
                onClick={() => {
                  setConfirmExit(false);
                  voice.cancel();
                  dispatch({ type: 'exit' });
                }}
              >
                Ukončit
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
