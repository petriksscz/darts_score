import { useState } from 'react';
import './ManualInput.css';

const QUICK = [26, 41, 45, 60, 81, 85, 100, 140, 180];

interface Props {
  disabled: boolean;
  value: string;
  onChange: (v: string) => void;
  onSubmit: (points: number) => void;
  onUndo: () => void;
  onBust: () => void;
  onCheckout: () => void;
  canCheckout: boolean;
}

/** Ruční zadávání – číselná klávesnice + rychlé hodnoty. Stejné příkazy jako hlas. */
export function ManualInput({ disabled, value, onChange, onSubmit, onUndo, onBust, onCheckout, canCheckout }: Props) {
  const [flash, setFlash] = useState<number | null>(null);

  const press = (d: string) => {
    const next = (value + d).replace(/^0+(?=\d)/, '');
    if (+next > 180) return;
    onChange(next);
  };
  const submit = () => {
    if (value === '') return;
    onSubmit(parseInt(value, 10));
    onChange('');
  };
  const quick = (n: number) => {
    setFlash(n);
    setTimeout(() => setFlash(null), 150);
    onSubmit(n);
    onChange('');
  };

  return (
    <div className="mi">
      <div className="mi__display num" aria-live="polite">
        {value === '' ? <span className="mi__placeholder">0–180</span> : value}
      </div>

      <div className="mi__quick">
        {QUICK.map((n) => (
          <button key={n} className={`btn num ${flash === n ? 'is-flash' : ''}`} disabled={disabled} onClick={() => quick(n)}>
            {n}
          </button>
        ))}
      </div>

      <div className="mi__pad num">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} className="btn" disabled={disabled} onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <button className="btn" disabled={disabled || value === ''} onClick={() => onChange(value.slice(0, -1))} aria-label="Smazat">
          ⌫
        </button>
        <button className="btn" disabled={disabled} onClick={() => press('0')}>
          0
        </button>
        <button className="btn btn--primary" disabled={disabled || value === ''} onClick={submit}>
          OK
        </button>
      </div>

      <div className="mi__actions">
        <button className="btn" onClick={onUndo}>
          ↶ Zpět
        </button>
        <button className="btn btn--red" disabled={disabled} onClick={onBust}>
          Bust
        </button>
        <button className="btn btn--green" disabled={disabled || !canCheckout} onClick={onCheckout}>
          Konec legu
        </button>
      </div>
    </div>
  );
}
