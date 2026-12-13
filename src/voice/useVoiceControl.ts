import { useCallback, useEffect, useRef, useState } from 'react';
import { type Dart, dartLabel, isDouble } from '../domain/darts';
import { type ParseContext, type VoiceCommand, pickCommand } from './commands';
import { sumStatus } from './dartSum';
import { dartsTotal } from './dartWords';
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

export type EmittedCommand = Exclude<VoiceCommand, { type: 'unknown' } | { type: 'dart-list' }>;

interface Options {
  /** Vrací aktuální kontext (čte se v okamžiku promluvy, ne při renderu). */
  getContext: () => { awaitingCheckoutDarts: boolean; remaining: number | null };
  onCommand: (cmd: EmittedCommand, utteranceId: string) => void;
}

/** Jak dlouho po poslední nadiktované šipce čekat na další (pak se zapíše součet). */
export const DART_SUM_PAUSE_MS = 2500;

/** "T14", "17", "Bull", "25", "0" */
export function spokenDart(d: Dart): string {
  if (d.segment === 0) return '0';
  if (d.multiplier === 1) return String(d.segment);
  return dartLabel(d);
}

export const formatDartSum = (darts: readonly Dart[]) =>
  darts.length === 0 ? '…' : `${darts.map(spokenDart).join(' + ')} = ${dartsTotal(darts)}`;

function labelFor(cmd: VoiceCommand): string {
  switch (cmd.type) {
    case 'score': return String(cmd.points);
    case 'checkout': return cmd.darts ? `KONEC (${cmd.darts})` : 'KONEC';
    case 'bust': return 'BUST';
    case 'undo': return 'ZPĚT';
    case 'confirm': return 'ANO';
    case 'cancel': return 'ZRUŠIT';
    case 'darts': return `${cmd.darts} šipky`;
    case 'dart-list': return formatDartSum(cmd.darts);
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
  /** Rozpracovaný součet šipek ("spočítej …"), null = nesčítá se. */
  const [collecting, setCollecting] = useState<Dart[] | null>(null);
  const collectRef = useRef<{ darts: Dart[]; id: string } | null>(null);
  const collectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
        const base = handlers.current.getContext();
        const ctx: ParseContext = {
          awaitingCheckoutDarts: base.awaitingCheckoutDarts,
          collectingDarts: collectRef.current !== null,
          requireWakeWord: modeRef.current === 'continuous',
        };
        const { command, transcript } = pickCommand(alts, ctx);
        const show = (label: string, accepted: boolean) =>
          setLastResult({ id: ++seq.current, transcript, accepted, label });

        if (command.type === 'dart-list') {
          const darts = [...(collectRef.current?.darts ?? []), ...command.darts];
          if (darts.length > 3) {
            clearCollect();
            return show('víc než 3 šipky – nezapsáno', false);
          }
          show(formatDartSum(darts), true);
          const status = sumStatus(darts, base.remaining);
          if (status === 'wait') {
            collectRef.current = { darts, id };
            setCollecting(darts);
            if (collectTimer.current) clearTimeout(collectTimer.current);
            collectTimer.current = setTimeout(flushCollect, DART_SUM_PAUSE_MS);
          } else {
            collectRef.current = { darts, id };
            flushCollect();
          }
          return;
        }

        // Cokoli jiného rozpracovaný součet zruší (nic se nezapíše).
        if (collectRef.current) {
          clearCollect();
          if (command.type === 'undo' || command.type === 'cancel') return show('součet zrušen', true);
        }
        show(labelFor(command), command.type !== 'unknown');
        if (command.type !== 'unknown') handlers.current.onCommand(command, id);
      },
    };
  }
  function clearCollect() {
    if (collectTimer.current) clearTimeout(collectTimer.current);
    collectTimer.current = null;
    collectRef.current = null;
    setCollecting(null);
  }

  /** Zapíše rozpracovaný součet jako jednu návštěvu (jedna transakce, id poslední promluvy). */
  function flushCollect() {
    const c = collectRef.current;
    clearCollect();
    if (!c || c.darts.length === 0) return;
    const last = c.darts[c.darts.length - 1];
    handlers.current.onCommand(
      { type: 'score', points: dartsTotal(c.darts), darts: c.darts.length, endsOnDouble: isDouble(last) },
      `${c.id}:sum`,
    );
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

  useEffect(() => () => {
    if (collectTimer.current) clearTimeout(collectTimer.current);
  }, []);

  return {
    collecting,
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
