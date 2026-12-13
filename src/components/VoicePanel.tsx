import type { ListenMode } from '../voice/speechRecognizer';
import type { VoiceControl } from '../voice/useVoiceControl';
import './VoicePanel.css';

const MODES: { id: ListenMode; label: string; hint: string }[] = [
  { id: 'ptt', label: 'Držet', hint: 'Držte tlačítko (nebo mezerník), řekněte skóre, pusťte.' },
  { id: 'single', label: 'Klepnout', hint: 'Klepněte, řekněte skóre – mikrofon se sám vypne.' },
  { id: 'continuous', label: 'Stálý', hint: 'Stálý poslech. Řekněte „zapiš 65“ – bez slova „zapiš“ se nic nezapíše.' },
];

export function VoicePanel({ voice, disabled }: { voice: VoiceControl; disabled: boolean }) {
  const { mode, listening, interim, lastResult, error, supported, continuousOn } = voice;
  const current = MODES.find((m) => m.id === mode)!;
  const on = mode === 'continuous' ? continuousOn : listening;

  const pttHandlers =
    mode === 'ptt'
      ? {
          onPointerDown: (e: React.PointerEvent) => {
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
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

  const buttonText =
    mode === 'ptt'
      ? listening ? 'POSLOUCHÁM… pusťte' : 'DRŽTE A MLUVTE'
      : mode === 'single'
        ? listening ? 'POSLOUCHÁM…' : 'KLEPNĚTE A MLUVTE'
        : continuousOn ? 'MIKROFON ZAPNUT – vypnout' : 'ZAPNOUT MIKROFON';

  return (
    <div className="vp">
      <div className="vp__top">
        <div className={`vp__status ${on ? 'is-on' : ''}`} role="status" aria-live="polite">
          <span className="vp__dot" aria-hidden />
          {on ? (listening ? 'POSLOUCHÁ' : 'ZAPNUTO') : 'MIKROFON VYPNUT'}
        </div>
        <div className="vp__modes" role="radiogroup" aria-label="Režim mikrofonu">
          {MODES.map((m) => (
            <button
              key={m.id}
              role="radio"
              aria-checked={mode === m.id}
              className={`vp__mode ${mode === m.id ? 'is-on' : ''}`}
              onClick={() => voice.setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <button className={`vp__mic ${on ? 'is-on' : ''}`} disabled={disabled || !supported} {...pttHandlers}>
        <span className="vp__mic-icon" aria-hidden>🎤</span>
        {buttonText}
      </button>

      <div className="vp__readout">
        {listening && interim ? (
          <span className="vp__interim">„{interim}“</span>
        ) : lastResult ? (
          <span className={lastResult.accepted ? 'vp__ok' : 'vp__bad'}>
            {lastResult.accepted ? '✓ ' : '✗ '}
            <b className="num">{lastResult.label}</b>
            <small> „{lastResult.transcript}“</small>
          </span>
        ) : (
          <span className="vp__hint">{current.hint}</span>
        )}
      </div>

      {(error || (!supported && !voice.artifact)) && <p className="vp__error">{error ?? 'Hlasové ovládání není v tomto prohlížeči dostupné – použijte Chrome, Edge nebo Safari. Ruční zadávání funguje vždy.'}</p>}

      <details className="vp__help">
        <summary>Hlasové příkazy</summary>
        <ul>
          <li><b>„65“, „šedesát pět“, „pětašedesát“</b> – zapíše nához</li>
          <li><b>„nula“ / „nic“</b> – 0 bodů</li>
          <li><b>„konec“</b> – zavření legu (pak „jedna / dvě / tři“ šipky)</li>
          <li><b>„přes“ / „bust“</b> – přehozeno</li>
          <li><b>„zpět“</b> – vrátit poslední zápis</li>
          <li>Ve stálém režimu vždy začněte slovem <b>„zapiš“</b> nebo <b>„skóre“</b>.</li>
        </ul>
      </details>
    </div>
  );
}
