/**
 * Dictation with the Web Speech API (Chrome/Edge desktop & Android, Safari 14.5+ on macOS/iOS).
 * When unavailable the user can still dictate with the microphone key of the iOS/Android keyboard
 * into the text box.
 */

interface RecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}

type RecognitionCtor = new () => Recognition;

function ctor(): RecognitionCtor | null {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const speechSupported = () => ctor() !== null;

const ERRORS: Record<string, string> = {
  "not-allowed": "Permesso microfono negato. Abilitalo nelle impostazioni del browser.",
  "service-not-allowed": "Dettatura non consentita: su iPhone attiva Siri e dettatura nelle impostazioni.",
  "no-speech": "Non ho sentito nulla, riprova.",
  network: "Il riconoscimento vocale richiede la connessione.",
  "audio-capture": "Nessun microfono disponibile.",
};

export interface Dictation {
  stop(): void;
}

/** Starts dictation in Italian; `onText` receives the full text so far (final + interim). */
export function startDictation(handlers: {
  onText: (text: string, final: boolean) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}): Dictation | null {
  const Ctor = ctor();
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = "it-IT";
  rec.continuous = true;
  rec.interimResults = true;
  let finalText = "";
  rec.onresult = (e) => {
    let interim = "";
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += `${r[0].transcript} `;
      else interim += r[0].transcript;
    }
    handlers.onText((finalText + interim).trim(), interim === "");
  };
  rec.onerror = (e) => {
    if (e.error !== "aborted") handlers.onError(ERRORS[e.error] ?? `Errore riconoscimento vocale (${e.error})`);
  };
  rec.onend = handlers.onEnd;
  rec.start();
  return { stop: () => rec.stop() };
}
