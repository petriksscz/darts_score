import type { Feedback } from '../state/gameReducer';
import './FeedbackBar.css';

/** Potvrzení posledního zápisu (nebo chyby) – vždy viditelné, bez rušivých animací. */
export function FeedbackBar({ feedback, onUndo, typed }: { feedback: Feedback | null; onUndo: () => void; typed?: string }) {
  if (typed)
    return (
      <div className="fb fb--info" role="status">
        <span className="fb__text">
          Zápis z klávesnice: <b className="num" style={{ fontSize: '1.4em' }}>{typed}</b> – Enter potvrdí, Esc zruší
        </span>
      </div>
    );
  if (!feedback) return <div className="fb fb--empty">Zadejte skóre hlasem nebo klávesnicí.</div>;
  const canUndo = feedback.kind === 'ok' || feedback.kind === 'bust' || feedback.kind === 'leg' || feedback.kind === 'match';
  return (
    <div className={`fb fb--${feedback.kind}`} role="status" aria-live="assertive" key={feedback.id}>
      {feedback.source === 'voice' && <span className="fb__src" title="Zadáno hlasem">🎤</span>}
      {feedback.source === 'camera' && <span className="fb__src" title="Zadáno kamerou">📷</span>}
      <span className="fb__text">{feedback.text}</span>
      {canUndo && (
        <button className="btn fb__undo" onClick={onUndo}>
          Zpět
        </button>
      )}
    </div>
  );
}
