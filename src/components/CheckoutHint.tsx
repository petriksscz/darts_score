import { bestCheckout } from '../domain/checkout';
import { type Dart, dartLabel, isDouble } from '../domain/darts';
import './CheckoutHint.css';

function DartChip({ dart, finish }: { dart: Dart; finish?: boolean }) {
  return <span className={`dart ${finish ? 'dart--finish' : ''} dart--m${dart.multiplier}`}>{dartLabel(dart)}</span>;
}

/** Doporučená checkout cesta – jen když lze leg touto návštěvou zavřít. */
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
  return null;
}
