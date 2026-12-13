import { bestCheckout, formatRoute } from '../domain/checkout';
import { dartsWord, type PendingCheckout } from '../state/gameReducer';

interface Props {
  pending: PendingCheckout;
  playerName: string;
  onDarts: (n: number) => void;
  onBust: () => void;
  onCancel: () => void;
}

/** Potvrzení zavření legu + počet použitých šipek (kvůli přesnému průměru). */
export function CheckoutDialog({ pending, playerName, onDarts, onBust, onCancel }: Props) {
  const route = bestCheckout(pending.remaining);
  const options = [1, 2, 3].filter((n) => n >= pending.minDarts);
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="co-title">
      <div className="modal">
        <h2 id="co-title">
          {playerName} zavírá <span className="num" style={{ color: 'var(--green)' }}>{pending.remaining}</span>
        </h2>
        <p style={{ color: 'var(--muted)', marginTop: 0 }}>
          Poslední šipka musí být double nebo Bull. {route && <>Např. {formatRoute(route)}.</>}
          <br />
          Kolik šipek bylo potřeba? (hlasem: „jedna / dvě / tři“)
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${options.length}, 1fr)`, gap: '0.5rem' }}>
          {options.map((n) => (
            <button key={n} className="btn btn--green num" style={{ minHeight: 72, fontSize: '1.6rem' }} onClick={() => onDarts(n)} autoFocus={n === 3}>
              {n} {dartsWord(n)}
            </button>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: '0.75rem' }}>
          <button className="btn btn--red" onClick={onBust}>
            Nezavřel (bust)
          </button>
          <button className="btn" onClick={onCancel}>
            Zrušit
          </button>
        </div>
      </div>
    </div>
  );
}
