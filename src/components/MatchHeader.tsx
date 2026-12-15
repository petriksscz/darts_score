import { createElement } from 'react';
import { describeFormat } from '../domain/format';
import type { MatchState } from '../domain/types';
import './MatchHeader.css';

interface Props {
  match: MatchState;
  onStats: () => void;
  onMenu: () => void;
  onHelp: () => void;
  onManual: () => void;
  onCamera: () => void;
}

export function MatchHeader({ match, onStats, onMenu, onHelp, onManual, onCamera }: Props) {
  const { config, legs, setsWon, legsWonInSet, legsWonTotal } = match;
  const leg = legs[legs.length - 1];
  const isSets = config.format.kind === 'sets';
  return (
    <header className="mh">
      <div className="mh__info">
        <span className="mh__format">{config.startScore} · {describeFormat(config.format)}</span>
        <span className="mh__phase num">
          {isSets ? `SET ${leg.setIndex + 1} · ` : ''}LEG {leg.legInSet + 1}
        </span>
      </div>
      <div className="mh__score num" aria-label="Stav zápasu">
        {isSets ? (
          <>
            <span title="Sety">{setsWon[0]}</span>
            <small>SETY</small>
            <span title="Sety">{setsWon[1]}</span>
            <i />
            <span title="Legy v setu">{legsWonInSet[0]}</span>
            <small>LEGY</small>
            <span title="Legy v setu">{legsWonInSet[1]}</span>
          </>
        ) : (
          <>
            <span>{legsWonTotal[0]}</span>
            <small>LEGY</small>
            <span>{legsWonTotal[1]}</span>
          </>
        )}
      </div>
      <div className="mh__actions">
        {/* Tlačítko Sdílet platformy claude.ai (mimo claude.ai se nezobrazí). */}
        {createElement('claude-share')}
        <button className="btn mh__help" onClick={onHelp} aria-label="Nápověda – co říkat">
          ? <span className="mh__lbl">Co říkat</span>
        </button>
        <button className="btn btn--ghost" onClick={onCamera} title="Kamerový režim (ve vývoji)">
          Kamera
        </button>
        <button className="btn btn--ghost" onClick={onManual} title="Ruční zadání skóre">
          Ručně
        </button>
        <button className="btn btn--ghost" onClick={onStats}>
          Statistiky
        </button>
        <button className="btn btn--ghost" onClick={onMenu} aria-label="Nový zápas">
          Nový
        </button>
      </div>
    </header>
  );
}
