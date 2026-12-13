import { bestCheckout, setupAdvice } from '../domain/checkout';
import { type Dart, dartLabel, isDouble } from '../domain/darts';
import './CheckoutHint.css';

function DartChip({ dart, finish }: { dart: Dart; finish?: boolean }) {
  return <span className={`dart ${finish ? 'dart--finish' : ''} dart--m${dart.multiplier}`}>{dartLabel(dart)}</span>;
}

/** Doporučená checkout cesta (≤170) nebo nahrávka pro další návštěvu. */
export function CheckoutHint({ remaining, active }: { remaining: number; active: boolean }) {
  const route = bestCheckout(remaining, 3);
  if (route) {
    return (
      <div className={`co ${active ? 'co--active' : ''}`} aria-label={`Checkout ${remaining}`}>
        <span className="co__label">Checkout</span>
        <div className="co__darts">
          {route.map((d, i) => (
            <DartChip key={i} dart={d} finish={i === route.length - 1 && isDouble(d)} />
          ))}
        </div>
      </div>
    );
  }
  const advice = setupAdvice(remaining);
  if (advice) {
    return (
      <div className={`co co--setup ${active ? 'co--active' : ''}`}>
        <span className="co__label">{remaining <= 170 ? 'Nelze zavřít · nahrávka' : 'Nahrávka'}</span>
        <div className="co__darts">
          {advice.darts.map((d, i) => (
            <DartChip key={i} dart={d} />
          ))}
          <span className="co__leave">
            → <b className="num">{advice.leave}</b>
          </span>
        </div>
      </div>
    );
  }
  return null;
}
