import type { LegState, MatchFormat, PlayerIndex } from '../domain/types';
import { type PlayerStats, formatAverage } from '../domain/stats';
import { CheckoutHint } from './CheckoutHint';
import './PlayerPanel.css';

interface Props {
  index: PlayerIndex;
  name: string;
  leg: LegState;
  active: boolean;
  isWinner: boolean;
  format: MatchFormat;
  setsWon: number;
  legsWonInSet: number;
  stats: PlayerStats;
}

export function PlayerPanel({ index, name, leg, active, isWinner, format, setsWon, legsWonInSet, stats }: Props) {
  const remaining = leg.remaining[index];
  const visits = leg.visits.filter((v) => v.player === index);
  const last = visits[visits.length - 1];
  const history = visits.slice(-8).reverse();
  const legDarts = visits.reduce((s, v) => s + v.darts, 0);

  return (
    <section className={`pp ${active ? 'pp--active' : ''} ${isWinner ? 'pp--winner' : ''} pp--${index === 0 ? 'left' : 'right'}`} aria-current={active}>
      <header className="pp__head">
        <span className="pp__turn" aria-hidden>{active ? '▶' : ''}</span>
        <h2 className="pp__name" title={name}>
          {name}
        </h2>
        {leg.starter === index && <span className="pp__starter" title="Začínal leg">●</span>}
      </header>

      <div className="pp__counters num">
        {format.kind === 'sets' && (
          <div className="pp__counter">
            <span>Sety</span>
            <b>{setsWon}</b>
          </div>
        )}
        <div className="pp__counter">
          <span>Legy</span>
          <b>{legsWonInSet}</b>
        </div>
        <div className="pp__counter">
          <span>Průměr</span>
          <b>{formatAverage(stats.average)}</b>
        </div>
        <div className="pp__counter">
          <span>Šipky</span>
          <b>{legDarts}</b>
        </div>
      </div>

      <div className="pp__score num" aria-label={`Zbývá ${remaining}`}>
        {remaining}
      </div>

      {active && <div className="pp__onturn">NA TAHU</div>}

      <div className="pp__last">
        <span>Poslední</span>
        <b className={`num ${last?.outcome === 'bust' ? 'is-bust' : ''}`}>
          {last ? (last.outcome === 'bust' ? 'BUST' : last.points) : '–'}
        </b>
      </div>

      <div className="pp__hint">
        <CheckoutHint remaining={remaining} active={active} />
      </div>

      <ol className="pp__history num" aria-label="Historie návštěv">
        {history.map((v) => (
          <li key={v.id} className={v.outcome === 'bust' ? 'is-bust' : v.outcome === 'checkout' ? 'is-co' : v.points >= 100 ? 'is-ton' : ''}>
            <span className="pp__h-pts">{v.outcome === 'bust' ? 'B' : v.points}</span>
            <span className="pp__h-rem">{v.endRemaining}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
