import type { Dart } from '../../domain/darts';
import { dartScore, isDouble } from '../../domain/darts';
import type { CameraDart, DetectStatus } from '../../camera/useDartDetector';
import { MISS, labelOf } from '../../vision/scoreDart';

interface Props {
  playerName: string;
  remaining: number | null;
  darts: CameraDart[];
  status: DetectStatus;
  perf: { ms: number; fps: number };
  enabled: boolean;
  onToggle: () => void;
  onPick: (id: number, d: Dart) => void;
  onRemove: (id: number) => void;
  onAddMiss: () => void;
  onClear: () => void;
  onCommit: (darts: Dart[]) => void;
}

export const valueOf = (d: CameraDart): Dart => d.override ?? d.scored.dart;
const pts = (d: Dart) => (d.segment === 0 ? 0 : dartScore(d));

const STATUS: Record<DetectStatus, string> = {
  off: 'Rozpoznávání vypnuto',
  waiting: 'Čekám na hod…',
  motion: 'Pohyb…',
  unclear: 'Nejasná změna',
  blocked: 'Velká změna obrazu – zakrytý výhled nebo změna světla',
};

export function CameraVisitPanel(p: Props) {
  const list = p.darts.slice(0, 3);
  const values = list.map(valueOf);
  const total = values.reduce((a, d) => a + pts(d), 0);
  const unresolved = list.some((d) => !d.scored.certain && !d.override);
  const left = p.remaining !== null ? p.remaining - total : null;
  const finishing = left === 0 && values.length > 0 && isDouble(values[values.length - 1]);
  const bust = left !== null && (left < 0 || left === 1 || (left === 0 && !finishing));

  return (
    <div className="cvp">
      <div className="cvp__head">
        <span>
          Návštěva: <b>{p.playerName}</b>
        </span>
        <button className={`btn btn--ghost cvp__toggle${p.enabled ? ' is-on' : ''}`} onClick={p.onToggle}>
          {p.enabled ? '● Rozpoznávání ZAP' : '○ Rozpoznávání VYP'}
        </button>
      </div>
      <p className="cvp__status">
        {STATUS[p.status]}
        {p.enabled && p.perf.fps > 0 && (
          <span className="cvp__perf">
            {' '}
            · {p.perf.fps} sn/s, {p.perf.ms} ms
          </span>
        )}
      </p>
      <ol className="cvp__list">
        {[0, 1, 2].map((i) => {
          const d = list[i];
          if (!d) return <li key={i} className="cvp__slot cvp__slot--empty">{i + 1}. —</li>;
          const v = valueOf(d);
          const unsure = !d.scored.certain && !d.override;
          return (
            <li key={d.id} className={`cvp__slot${unsure ? ' is-unsure' : ''}`}>
              <span className="cvp__idx">{i + 1}.</span>
              <span className="cvp__val num">{unsure ? '?' : labelOf(v)}</span>
              <span className="cvp__pts num">{unsure ? '' : pts(v)}</span>
              <button className="cvp__x" onClick={() => p.onRemove(d.id)} aria-label="Odebrat šipku">
                ✕
              </button>
              {unsure && (
                <div className="cvp__opts">
                  <small>Nejisté ({d.scored.reason}) – vyberte:</small>
                  {[...d.scored.options, ...(d.scored.options.some((o) => o.segment === 0) ? [] : [MISS])].map((o) => (
                    <button key={`${o.segment}x${o.multiplier}`} className="btn cvp__opt" onClick={() => p.onPick(d.id, o)}>
                      {labelOf(o)}
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <div className="cvp__total">
        <span>Celkem</span>
        <b className="num">{total}</b>
        {bust && <span className="cvp__bust">BUST</span>}
        {finishing && <span className="cvp__fin">ZAVŘENO</span>}
      </div>
      <div className="cam__btns">
        <button className="btn" onClick={p.onAddMiss} disabled={list.length >= 3}>
          + Vedle
        </button>
        <button className="btn btn--ghost" onClick={p.onClear} disabled={list.length === 0}>
          Vymazat
        </button>
        <button className="btn btn--green" onClick={() => p.onCommit(values)} disabled={list.length === 0 || unresolved}>
          Zapsat {total}
        </button>
      </div>
    </div>
  );
}
