/**
 * Tenký obal nad Web Speech API (SpeechRecognition / webkitSpeechRecognition).
 *
 * Režimy:
 *  - 'ptt'        Push-to-talk: poslouchá jen při držení tlačítka/mezerníku.
 *                 Po puštění se zpracuje JEDNA promluva. Nejbezpečnější.
 *  - 'single'     Klepnutí: poslouchá do konce jedné promluvy, pak se sám vypne.
 *  - 'continuous' Stálý poslech s povinným klíčovým slovem ("zapiš 65").
 *
 * Každá doručená promluva má unikátní id → kontrolér ji zpracuje maximálně jednou.
 */

export type ListenMode = 'ptt' | 'single' | 'continuous';

export interface Alternative {
  transcript: string;
  confidence: number;
}

export interface RecognizerCallbacks {
  onUtterance: (alternatives: Alternative[], utteranceId: string) => void;
  onInterim: (text: string) => void;
  onListeningChange: (listening: boolean) => void;
  onError: (code: string) => void;
}

// Minimální typy (Web Speech API není v lib.dom všech verzí TS).
interface SRAlternative { transcript: string; confidence: number }
interface SRResult { isFinal: boolean; length: number; [i: number]: SRAlternative }
interface SREvent { resultIndex: number; results: { length: number; [i: number]: SRResult } }
interface SRErrorEvent { error: string }
interface SR {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SREvent) => void) | null;
  onerror: ((e: SRErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type SRCtor = new () => SR;

function getCtor(): SRCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: SRCtor; webkitSpeechRecognition?: SRCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechSupported(): boolean {
  return getCtor() !== null;
}

let sessionCounter = 0;

export class SpeechRecognizer {
  private rec: SR | null = null;
  private mode: ListenMode = 'ptt';
  private wantListening = false;
  private sessionId = '';
  private finals: SRResult[] = [];
  private delivered = false;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly cb: RecognizerCallbacks, private readonly lang = 'cs-CZ') {}

  get supported(): boolean {
    return isSpeechSupported();
  }

  start(mode: ListenMode): void {
    const Ctor = getCtor();
    if (!Ctor) {
      this.cb.onError('not-supported');
      return;
    }
    this.cleanup();
    this.mode = mode;
    this.wantListening = true;
    this.sessionId = `${Date.now().toString(36)}-${++sessionCounter}`;
    this.finals = [];
    this.delivered = false;

    const rec = new Ctor();
    rec.lang = this.lang;
    rec.continuous = mode !== 'single';
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    const sid = this.sessionId;

    rec.onstart = () => {
      if (sid === this.sessionId) this.cb.onListeningChange(true);
    };
    rec.onresult = (e) => {
      if (sid !== this.sessionId) return; // pozdní událost staré relace
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          if (this.mode === 'continuous') {
            this.cb.onUtterance(toAlternatives(r), `${sid}#${i}`);
          } else {
            this.finals[i] = r;
          }
        } else {
          interim += r[0]?.transcript ?? '';
        }
      }
      this.cb.onInterim(interim);
    };
    rec.onerror = (e) => {
      if (sid !== this.sessionId) return;
      // 'no-speech' a 'aborted' jsou běžné – nehlásit jako chybu
      if (e.error !== 'no-speech' && e.error !== 'aborted') this.cb.onError(e.error);
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this.wantListening = false;
    };
    rec.onend = () => {
      if (sid !== this.sessionId) return;
      this.cb.onInterim('');
      if (this.mode !== 'continuous') {
        this.deliverCollected();
        this.wantListening = false;
        this.cb.onListeningChange(false);
        this.rec = null;
        return;
      }
      // Stálý poslech: prohlížeč relaci po čase ukončí → restart.
      if (this.wantListening) {
        this.restartTimer = setTimeout(() => {
          if (this.wantListening) this.start('continuous');
        }, 250);
      } else {
        this.cb.onListeningChange(false);
        this.rec = null;
      }
    };

    this.rec = rec;
    try {
      rec.start();
    } catch {
      this.cb.onError('start-failed');
    }
  }

  /** Ukončí poslech; v režimu PTT/single se pak doručí zachycená promluva. */
  stop(): void {
    this.wantListening = false;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    try {
      this.rec?.stop();
    } catch {
      /* ignore */
    }
  }

  /** Okamžitě zahodí vše (nic se nezapíše). */
  abort(): void {
    this.wantListening = false;
    this.delivered = true;
    this.cleanup();
    this.cb.onListeningChange(false);
    this.cb.onInterim('');
  }

  private deliverCollected(): void {
    if (this.delivered) return;
    this.delivered = true;
    const results = this.finals.filter(Boolean);
    if (results.length === 0) return;
    let alts: Alternative[];
    if (results.length === 1) {
      alts = toAlternatives(results[0]);
    } else {
      // Více segmentů – spojíme nejlepší přepisy (alternativy nelze kombinovat spolehlivě).
      const transcript = results.map((r) => r[0]?.transcript ?? '').join(' ');
      const confidence = Math.min(...results.map((r) => r[0]?.confidence ?? 0));
      alts = [{ transcript, confidence }];
    }
    this.cb.onUtterance(alts, this.sessionId);
  }

  private cleanup(): void {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    if (this.rec) {
      this.rec.onresult = null;
      this.rec.onend = null;
      this.rec.onerror = null;
      this.rec.onstart = null;
      try {
        this.rec.abort();
      } catch {
        /* ignore */
      }
    }
    this.rec = null;
    this.sessionId = '';
  }
}

function toAlternatives(r: SRResult): Alternative[] {
  const out: Alternative[] = [];
  for (let j = 0; j < r.length; j++) {
    const a = r[j];
    if (a) out.push({ transcript: a.transcript.trim(), confidence: a.confidence ?? 0 });
  }
  return out;
}

export function describeSpeechError(code: string): string {
  switch (code) {
    case 'not-supported':
      return 'Tento prohlížeč nepodporuje rozpoznávání řeči. Použijte Chrome, Edge nebo Safari.';
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Přístup k mikrofonu byl zamítnut. Povolte mikrofon v nastavení prohlížeče.';
    case 'network':
      return 'Rozpoznávání řeči vyžaduje připojení k internetu (Chrome posílá zvuk na server).';
    case 'audio-capture':
      return 'Mikrofon nebyl nalezen.';
    case 'language-not-supported':
      return 'Prohlížeč nepodporuje češtinu pro rozpoznávání řeči.';
    case 'dict-not_granted':
      return 'Diktování bylo zamítnuto nebo prohlížeč blokuje mikrofon. Povolte ho v menu Oprávnění artefaktu.';
    case 'dict-dismissed':
      return 'Dotaz na povolení mikrofonu byl zavřen – klepněte znovu a povolte ho.';
    case 'dict-unavailable':
      return 'Hlasové ovládání tady není dostupné (na claude.ai funguje jen v Chrome/Edge a v desktopové aplikaci, ne v mobilní aplikaci ani Safari). Ruční zadávání funguje vždy.';
    case 'dict-rate_limited':
      return 'Mikrofon je právě používán jinde – zkuste to za chvíli.';
    case 'dict-upstream_error':
      return 'Chyba mikrofonu nebo služby rozpoznávání – zkuste to znovu.';
    default:
      return `Chyba rozpoznávání řeči (${code}).`;
  }
}
