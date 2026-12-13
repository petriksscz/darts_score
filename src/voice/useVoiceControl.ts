import { useCallback, useEffect, useRef, useState } from 'react';
import { type ParseContext, type VoiceCommand, pickCommand } from './commands';
import { DictationRecognizer, inClaudeArtifact, loadClaudeDictation } from './claudeDictation';
import {
  type Alternative,
  type ListenMode,
  type RecognizerCallbacks,
  SpeechRecognizer,
  describeSpeechError,
  isSpeechSupported,
} from './speechRecognizer';

interface Recognizer {
  start(mode: ListenMode): void;
  stop(): void;
  abort(): void;
}

export interface VoiceResult {
  id: number;
  transcript: string;
  accepted: boolean;
  label: string;
}

interface Options {
  /** Vrací aktuální kontext parsování (čte se v okamžiku promluvy, ne při renderu). */
  getContext: () => Omit<ParseContext, 'requireWakeWord'>;
  onCommand: (cmd: Exclude<VoiceCommand, { type: 'unknown' }>, utteranceId: string) => void;
}

function labelFor(cmd: VoiceCommand): string {
  switch (cmd.type) {
    case 'score': return String(cmd.points);
    case 'checkout': return cmd.darts ? `KONEC (${cmd.darts})` : 'KONEC';
    case 'bust': return 'BUST';
    case 'undo': return 'ZPĚT';
    case 'confirm': return 'ANO';
    case 'cancel': return 'ZRUŠIT';
    case 'darts': return `${cmd.darts} šipky`;
    case 'unknown':
      return cmd.reason === 'no-wake-word' ? 'chybí „zapiš“' : cmd.reason === 'out-of-range' ? 'mimo 0–180' : 'nerozumím';
  }
}

export function useVoiceControl({ getContext, onCommand }: Options) {
  // Na claude.ai je Web Speech API zablokované → použije se diktování platformy (načte se asynchronně).
  const [artifact] = useState(inClaudeArtifact);
  const [supported, setSupported] = useState(() => !artifact && isSpeechSupported());
  const [mode, setModeState] = useState<ListenMode>('ptt');
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<VoiceResult | null>(null);
  const [continuousOn, setContinuousOn] = useState(false);

  const modeRef = useRef(mode);
  modeRef.current = mode;
  const handlers = useRef({ getContext, onCommand });
  handlers.current = { getContext, onCommand };
  const seq = useRef(0);
  const continuousRef = useRef(false);

  const recRef = useRef<Recognizer | null>(null);
  const callbacks = useRef<RecognizerCallbacks | null>(null);
  if (!callbacks.current) {
    callbacks.current = {
      onListeningChange: (l) => {
        setListening(l);
        // Stálý poslech skončil (zastavení, skrytí stránky…) → tlačítko zpět na "vypnuto".
        if (!l && modeRef.current === 'continuous' && continuousRef.current && !restarting.current) {
          continuousRef.current = false;
          setContinuousOn(false);
        }
      },
      onInterim: setInterim,
      onError: (code) => {
        setError(describeSpeechError(code));
        if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'not-supported') {
          continuousRef.current = false;
          setContinuousOn(false);
        }
      },
      onUtterance: (alts: Alternative[], id: string) => {
        const ctx: ParseContext = {
          ...handlers.current.getContext(),
          requireWakeWord: modeRef.current === 'continuous',
        };
        const { command, transcript } = pickCommand(alts, ctx);
        const accepted = command.type !== 'unknown';
        setLastResult({ id: ++seq.current, transcript, accepted, label: labelFor(command) });
        if (command.type !== 'unknown') handlers.current.onCommand(command, id);
      },
    };
  }
  const restarting = useRef(false);
  if (!recRef.current && !artifact) {
    const rec = new SpeechRecognizer(callbacks.current);
    // Web Speech API v režimu "stálý" interně restartuje relace – to není vypnutí.
    const origStart = rec.start.bind(rec);
    rec.start = (m: ListenMode) => {
      restarting.current = true;
      origStart(m);
      restarting.current = false;
    };
    recRef.current = rec;
  }

  useEffect(() => {
    if (!artifact) return () => recRef.current?.abort();
    let alive = true;
    loadClaudeDictation().then((d) => {
      if (!alive) return;
      if (d) {
        recRef.current = new DictationRecognizer(d, callbacks.current!);
        setSupported(true);
      } else setError(describeSpeechError('dict-unavailable'));
    });
    return () => {
      alive = false;
      recRef.current?.abort();
    };
  }, [artifact]);

  /** PTT: začít poslouchat (stisk). */
  const pressStart = useCallback(() => {
    if (!supported || !recRef.current) return setError(describeSpeechError(artifact ? 'dict-unavailable' : 'not-supported'));
    setError(null);
    recRef.current.start(modeRef.current === 'single' ? 'single' : 'ptt');
  }, [supported, artifact]);

  /** PTT: přestat poslouchat (puštění) → zpracuje se promluva. */
  const pressEnd = useCallback(() => {
    if (modeRef.current === 'ptt') recRef.current?.stop();
  }, []);

  const toggleContinuous = useCallback(() => {
    if (!supported || !recRef.current) return setError(describeSpeechError(artifact ? 'dict-unavailable' : 'not-supported'));
    setError(null);
    const on = continuousRef.current;
    continuousRef.current = !on;
    setContinuousOn(!on);
    if (on) recRef.current.stop();
    else recRef.current.start('continuous');
  }, [supported, artifact]);

  const setMode = useCallback((m: ListenMode) => {
    continuousRef.current = false;
    recRef.current?.abort();
    setContinuousOn(false);
    setModeState(m);
  }, []);

  const cancel = useCallback(() => recRef.current?.abort(), []);

  return {
    artifact,
    supported,
    mode,
    setMode,
    listening,
    interim,
    error,
    lastResult,
    continuousOn,
    pressStart,
    pressEnd,
    toggleContinuous,
    cancel,
  };
}

export type VoiceControl = ReturnType<typeof useVoiceControl>;
