import { type VoiceControl, formatDartSum } from '../voice/useVoiceControl';
import './MicBar.css';

const MicIcon = () => (
  <svg viewBox="0 0 24 24" width="1em" height="1em" aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <rect x="9" y="2" width="6" height="12" rx="3" fill="currentColor" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8" />
  </svg>
);

/** Velké tlačítko mikrofonu přes celou šířku + co aplikace slyšela. */
export function MicBar({ voice, disabled, onManual }: { voice: VoiceControl; disabled: boolean; onManual: () => void }) {
  const { mode, listening, interim, lastResult, error, supported, continuousOn, artifact, collecting } = voice;
  const on = mode === 'continuous' ? continuousOn : listening;

  if (!supported && !artifact) {
    return (
      <div className="mic">
        <button className="mic__btn mic__btn--manual" onClick={onManual} disabled={disabled}>
          Zadat skóre ručně
        </button>
        <p className="mic__error">Hlasové ovládání tento prohlížeč nepodporuje (použijte Chrome, Edge nebo Safari).</p>
      </div>
    );
  }

  const handlers =
    mode === 'ptt'
      ? {
          onPointerDown: (e: React.PointerEvent) => {
            (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            voice.pressStart();
          },
          onPointerUp: () => voice.pressEnd(),
          onPointerCancel: () => voice.pressEnd(),
          onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
          onKeyDown: (e: React.KeyboardEvent) => {
            if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
              e.preventDefault();
              e.stopPropagation();
              voice.pressStart();
            }
          },
          onKeyUp: (e: React.KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              voice.pressEnd();
            }
          },
        }
      : mode === 'single'
        ? { onClick: () => (listening ? voice.cancel() : voice.pressStart()) }
        : { onClick: () => voice.toggleContinuous() };

  const title =
    mode === 'ptt'
      ? listening ? 'POSLOUCHÁM… pusťte' : 'DRŽTE A ŘEKNĚTE SKÓRE'
      : mode === 'single'
        ? listening ? 'POSLOUCHÁM…' : 'KLEPNĚTE A ŘEKNĚTE SKÓRE'
        : continuousOn ? 'MIKROFON ZAPNUT · řekněte „zapiš …“' : 'ZAPNOUT MIKROFON';

  return (
    <div className="mic">
      <button className={`mic__btn ${on ? 'is-on' : ''}`} disabled={disabled} {...handlers}>
        <span className="mic__icon">
          <MicIcon />
        </span>
        <span className="mic__title">{title}</span>
        <span className="mic__heard" aria-live="polite">
          {collecting ? (
            <span className="mic__sum">
              <small>{collecting.length < 3 ? `sčítám – můžete říct ${collecting.length + 1}. šipku` : 'sčítám'}</small>
              <b className="num">{formatDartSum(collecting)}</b>
            </span>
          ) : listening && interim ? (
            <span className="mic__interim">„{interim}“</span>
          ) : lastResult ? (
            <span className={lastResult.accepted ? 'mic__ok' : 'mic__bad'}>
              <b className="num">{lastResult.label}</b> <small>„{lastResult.transcript}“</small>
            </span>
          ) : mode === 'ptt' ? (
            <small className="mic__tip">nebo držte mezerník</small>
          ) : null}
        </span>
      </button>
      {error && <p className="mic__error">{error}</p>}
    </div>
  );
}
