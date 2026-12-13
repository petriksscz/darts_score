import { isFinishable } from '../domain/checkout';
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

/** Blok hráče – velké skóre čitelné z dálky, checkout pod ním. */
export function PlayerPanel({ index, name, leg, active, isWinner, format, setsWon, legsWonInSet, stats }: Props) {
  const remaining = leg.remaining[index];
  const visits = leg.visits.filter((v) => v.player === index);
  const last = visits[visits.length - 1];
  const history = visits.slice(-6).reverse();

  return (
    <section className={`pp ${active ? 'pp--active' : ''} ${isWinner ? 'pp--winner' : ''}`} aria-current={active}>
      <header className="pp__head">
        <h2 className="pp__name" title={name}>
          {leg.starter === index && <span className="pp__starter" title="Začínal leg" aria-label="Začínal leg" />}
          {name}
        </h2>
        <div className="pp__counters num">
          {format.kind === 'sets' && (
            <div className="pp__counter">
              <span>S</span>
              <b>{setsWon}</b>
            </div>
          )}
          <div className="pp__counter">
            <span>L</span>
            <b>{legsWonInSet}</b>
          </div>
        </div>
      </header>

      <div className={`pp__body ${isFinishable(remaining) ? 'has-co' : ''}`}>
        <div className="pp__score num" aria-label={`Zbývá ${remaining}`}>
          {remaining}
        </div>
        <div className="pp__hint">
          <CheckoutHint remaining={remaining} active={active} />
        </div>
      </div>

      <footer className="pp__foot">
        <div className="pp__stat">
          <span>Poslední</span>
          <b className={`num ${last?.outcome === 'bust' ? 'is-bust' : ''}`}>
            {last ? (last.outcome === 'bust' ? 'BUST' : last.points) : '–'}
          </b>
        </div>
        <div className="pp__stat">
          <span>Průměr</span>
          <b className="num">{formatAverage(stats.average)}</b>
        </div>
        <ol className="pp__history num" aria-label="Historie návštěv">
          {history.map((v) => (
            <li key={v.id} className={v.outcome === 'bust' ? 'is-bust' : v.outcome === 'checkout' ? 'is-co' : v.points >= 100 ? 'is-ton' : ''}>
              {v.outcome === 'bust' ? 'B' : v.points}
            </li>
          ))}
        </ol>
      </footer>
    </section>
  );
}
