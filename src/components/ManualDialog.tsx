import { ManualInput } from './ManualInput';

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (points: number) => void;
  onUndo: () => void;
  onBust: () => void;
  onCheckout: () => void;
  canCheckout: boolean;
  disabled: boolean;
  onClose: () => void;
}

/** Záložní ruční zadávání – schované v horní liště, hlavní ovládání je hlasem. */
export function ManualDialog({ onClose, onSubmit, onCheckout, onBust, ...rest }: Props) {
  const close = <T extends unknown[]>(f: (...a: T) => void) => (...a: T) => {
    f(...a);
    onClose();
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Ruční zadání" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Ruční zadání</h2>
        <ManualInput {...rest} onSubmit={close(onSubmit)} onCheckout={close(onCheckout)} onBust={close(onBust)} />
        <button className="btn" style={{ width: '100%', marginTop: '0.6rem' }} onClick={onClose}>
          Zavřít
        </button>
      </div>
    </div>
  );
}
