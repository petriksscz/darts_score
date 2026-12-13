import { GameScreen } from './components/GameScreen';
import { SetupScreen } from './components/SetupScreen';
import { useGameStore } from './state/useGameStore';

export default function App() {
  const { state, match, dispatch } = useGameStore();
  if (!state.config || !match) return <SetupScreen onStart={(config) => dispatch({ type: 'start', config })} />;
  return <GameScreen state={state} match={match} dispatch={dispatch} />;
}
