import type { Feedback } from '../state/gameReducer';
import './FeedbackBar.css';

/** Potvrzení posledního zápisu (nebo chyby) – vždy viditelné, bez rušivých animací. */
export function FeedbackBar({ feedback, onUndo }: { feedback: Feedback | null; onUndo: () => void }) {
  if (!feedback) return <div className="fb fb--empty">Zadejte skóre hlasem nebo klávesnicí.</div>;
  const canUndo = feedback.kind === 'ok' || feedback.kind === 'bust' || feedback.kind === 'leg' || feedback.kind === 'match';
  return (
    <div className={`fb fb--${feedback.kind}`} role="status" aria-live="assertive" key={feedback.id}>
      {feedback.source === 'voice' && <span className="fb__src" title="Zadáno hlasem">🎤</span>}
      <span className="fb__text">{feedback.text}</span>
      {canUndo && (
        <button className="btn fb__undo" onClick={onUndo}>
          Zpět
        </button>
      )}
    </div>
  );
}
