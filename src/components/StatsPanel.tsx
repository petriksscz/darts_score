import { type PlayerStats, computePlayerStats, formatAverage, legsPlayed } from '../domain/stats';
import type { MatchState } from '../domain/types';
import './StatsPanel.css';

const ROWS: Array<[string, (s: PlayerStats) => string | number]> = [
  ['3-dart průměr', (s) => formatAverage(s.average)],
  ['Průměr prvních 9', (s) => formatAverage(s.first9Average)],
  ['Nejvyšší nához', (s) => s.highestVisit],
  ['180', (s) => s.count180],
  ['140+', (s) => s.count140],
  ['100+', (s) => s.count100],
  ['Zavření / šance', (s) => `${s.checkouts} / ${s.checkoutChances}`],
  ['Úspěšnost zavírání', (s) => (s.checkoutPercent === null ? '–' : `${s.checkoutPercent.toFixed(1)} %`)],
  ['Nejvyšší checkout', (s) => s.highestCheckout || '–'],
  ['Nejlepší leg (šipky)', (s) => s.bestLegDarts ?? '–'],
  ['Bust', (s) => s.busts],
  ['Vyhrané legy', (s) => s.legsWon],
  ['Šipky celkem', (s) => s.darts],
];

export function StatsTable({ match }: { match: MatchState }) {
  const a = computePlayerStats(match, 0);
  const b = computePlayerStats(match, 1);
  const [n1, n2] = match.config.players;
  return (
    <table className="st">
      <thead>
        <tr>
          <th>{n1}</th>
          <th />
          <th>{n2}</th>
        </tr>
      </thead>
      <tbody className="num">
        {ROWS.map(([label, f]) => (
          <tr key={label}>
            <td>{f(a)}</td>
            <th scope="row">{label}</th>
            <td>{f(b)}</td>
          </tr>
        ))}
        <tr>
          <td colSpan={3} className="st__foot">Odehrané legy: {legsPlayed(match)}</td>
        </tr>
      </tbody>
    </table>
  );
}

export function StatsPanel({ match, onClose }: { match: MatchState; onClose: () => void }) {
  const [n1, n2] = match.config.players;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="modal modal--wide" onClick={(e) => e.stopPropagation()}>
        <h2>Statistiky zápasu</h2>
        <StatsTable match={match} />
        <p className="st__note">Úspěšnost zavírání = zavřené legy / návštěvy začínající na zavíratelném skóre (≤ 170).</p>

        <h2 style={{ marginTop: '1.2rem' }}>Historie návštěv</h2>
        {[...match.legs].reverse().map((leg) => {
          const rows: Array<[number | null, number | null]> = [];
          const v0 = leg.visits.filter((v) => v.player === leg.starter);
          const v1 = leg.visits.filter((v) => v.player !== leg.starter);
          for (let i = 0; i < Math.max(v0.length, v1.length); i++) rows.push([i, i]);
          const left = leg.starter === 0 ? v0 : v1;
          const right = leg.starter === 0 ? v1 : v0;
          if (leg.visits.length === 0) return null;
          return (
            <details key={leg.index} className="hist" open={leg.index === match.legs.length - 1}>
              <summary>
                {match.config.format.kind === 'sets' ? `Set ${leg.setIndex + 1}, ` : ''}Leg {leg.legInSet + 1}
                {leg.winner !== null && <> – vyhrál {match.config.players[leg.winner]}</>}
              </summary>
              <table className="st st--hist num">
                <thead>
                  <tr>
                    <th>{n1}</th>
                    <th>zbývá</th>
                    <th>#</th>
                    <th>{n2}</th>
                    <th>zbývá</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((_, i) => (
                    <tr key={i}>
                      <VisitCells v={left[i]} />
                      <th>{(i + 1) * 3}</th>
                      <VisitCells v={right[i]} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          );
        })}
        <button className="btn btn--primary" style={{ width: '100%', marginTop: '1rem' }} onClick={onClose}>
          Zavřít
        </button>
      </div>
    </div>
  );
}

function VisitCells({ v }: { v?: MatchState['legs'][number]['visits'][number] }) {
  if (!v) return (<><td /><td /></>);
  return (
    <>
      <td className={v.outcome === 'bust' ? 'is-bust' : v.outcome === 'checkout' ? 'is-co' : ''}>
        {v.outcome === 'bust' ? `B (${v.declared})` : v.points}
      </td>
      <td className="st__rem">{v.endRemaining}</td>
    </>
  );
}
