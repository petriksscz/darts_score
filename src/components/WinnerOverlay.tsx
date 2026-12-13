import type { MatchState } from '../domain/types';
import { StatsTable } from './StatsPanel';
import './StatsPanel.css';

export function WinnerOverlay({ match, onRematch, onNew, onUndo }: { match: MatchState; onRematch: () => void; onNew: () => void; onUndo: () => void }) {
  if (match.winner === null) return null;
  const isSets = match.config.format.kind === 'sets';
  const score = isSets ? match.setsWon : match.legsWonTotal;
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="win-title">
      <div className="modal modal--wide">
        <p style={{ margin: 0, color: 'var(--muted)', letterSpacing: '0.2em', fontSize: '0.8rem' }}>VÍTĚZ ZÁPASU</p>
        <h2 id="win-title" style={{ fontSize: '2.4rem', color: 'var(--accent)', margin: '0.2rem 0' }}>
          {match.config.players[match.winner]}
        </h2>
        <p className="num" style={{ fontSize: '2rem', margin: '0 0 1rem' }}>
          {score[0]} : {score[1]} {isSets ? 'v setech' : 'v legech'}
        </p>
        <StatsTable match={match} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.5rem', marginTop: '1rem' }}>
          <button className="btn" onClick={onUndo}>↶ Zpět</button>
          <button className="btn btn--primary" onClick={onRematch}>Odveta</button>
          <button className="btn" onClick={onNew}>Nový zápas</button>
        </div>
      </div>
    </div>
  );
}
