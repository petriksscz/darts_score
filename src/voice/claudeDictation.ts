import type { ListenMode, RecognizerCallbacks } from './speechRecognizer';

/**
 * Alternativní "motor" rozpoznávání pro běh uvnitř artefaktu na claude.ai.
 * Tam prohlížeč mikrofon pro Web Speech API blokuje, ale platforma nabízí
 * capability `dictation` (řeč → text). Rozhraní je stejné jako SpeechRecognizer,
 * takže zbytek aplikace (parser, ochrana proti konverzaci, deduplikace) se nemění.
 */

interface Dictation {
  start(o?: { language?: string }): Promise<void>;
  stop(): Promise<void>;
  onPartial(h: (e: { text: string }) => void): () => void;
  onFinal(h: (e: { text: string }) => void): () => void;
  onState(h: (e: { state: string; reason?: string }) => void): () => void;
}

interface ClaudeGlobal {
  use?: (name: string) => Promise<unknown>;
}

/** Běží aplikace na claude.ai (v artefaktu)? */
export function inClaudeArtifact(): boolean {
  if (typeof window === 'undefined') return false;
  const c = (window as unknown as { claude?: ClaudeGlobal }).claude;
  return typeof c?.use === 'function';
}

export async function loadClaudeDictation(): Promise<Dictation | null> {
  if (!inClaudeArtifact()) return null;
  try {
    const d = await (window as unknown as { claude: Required<ClaudeGlobal> }).claude.use('dictation');
    return (d as Dictation | null) ?? null;
  } catch {
    return null;
  }
}

const QUIET_END = new Set(['stopped', 'viewer_stopped', 'hidden']);

export class DictationRecognizer {
  private mode: ListenMode = 'ptt';
  private active = false;
  private buffer = '';
  private delivered = true;
  private session = 0;
  private phrase = 0;

  constructor(private readonly d: Dictation, private readonly cb: RecognizerCallbacks) {
    d.onPartial(({ text }) => {
      if (this.active) cb.onInterim(text);
    });
    d.onFinal(({ text }) => this.handleFinal(text));
    d.onState(({ state, reason }) => {
      cb.onListeningChange(state === 'listening' || state === 'starting');
      if (state !== 'idle') return;
      cb.onInterim('');
      this.deliver();
      this.active = false;
      if (reason && !QUIET_END.has(reason)) cb.onError(`dict-${reason}`);
    });
  }

  /** Musí být voláno synchronně z kliknutí / stisku klávesy. */
  start(mode: ListenMode): void {
    this.mode = mode;
    this.active = true;
    this.buffer = '';
    this.delivered = false;
    this.session++;
    this.d.start({ language: 'cs' }).catch((e: { code?: string }) => {
      const code = e?.code ?? 'upstream_error';
      if (code !== 'stopped') this.cb.onError(`dict-${code}`);
    });
  }

  stop(): void {
    this.d.stop().then(() => this.deliver(), () => this.deliver());
  }

  /** Zahodí vše – nic se nezapíše. */
  abort(): void {
    this.active = false;
    this.delivered = true;
    this.buffer = '';
    this.d.stop().catch(() => {});
    this.cb.onInterim('');
  }

  private handleFinal(text: string): void {
    if (!this.active) return;
    if (this.mode === 'continuous') {
      const t = text.trim();
      if (t) this.cb.onUtterance([{ transcript: t, confidence: 1 }], `dict-${this.session}#${++this.phrase}`);
      return;
    }
    this.buffer += text;
    if (this.mode === 'single') this.stop();
  }

  /** PTT / klepnutí: jedna promluva = maximálně jeden příkaz. */
  private deliver(): void {
    if (this.delivered || this.mode === 'continuous') return;
    this.delivered = true;
    const t = this.buffer.trim();
    this.buffer = '';
    if (t) this.cb.onUtterance([{ transcript: t, confidence: 1 }], `dict-${this.session}`);
  }
}
