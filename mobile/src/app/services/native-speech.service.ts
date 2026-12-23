import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable, combineLatest, map } from 'rxjs';
import { AutoSpeechCallbacks, SpeechStreamService } from './speech-stream.service';

/** Speech recognition constructor available in Android WebView / Chrome. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SpeechRecognitionCtor = new () => any;

/** Web Speech includes unchanged entries before resultIndex in every event. */
export function webSpeechText(results: SpeechRecognitionResultList) {
  const chunks: string[] = [];
  const finals: string[] = [];
  for (let i = 0; i < results.length; i++) {
    const chunk = results[i][0].transcript.trim();
    if (!chunk) continue;
    chunks.push(chunk);
    if (results[i].isFinal) finals.push(chunk);
  }
  return {final: finals.join(' '), cumulative: chunks.join(' ')};
}

export class NativeSpeechError extends Error {
  constructor(readonly code: string) {
    super(`Ошибка распознавания: ${code}`);
  }
}

@Injectable({ providedIn: 'root' })
export class NativeSpeechService {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private recognition: any = null;
  private startGeneration = 0;
  private awaitEnd?: () => void;

  /**
   * Resolves when the current recognition session fires `onend`.
   * Awaited at the top of {@link startListening} so that a new session
   * never starts while the browser is still tearing down the old one
   * (which would cause an immediate "aborted" error).
   */
  private sessionEndPromise: Promise<void> = Promise.resolve();

  private readonly listening$ = new BehaviorSubject<boolean>(false);
  private readonly processing$ = new BehaviorSubject<boolean>(false);

  constructor(private speechStream: SpeechStreamService) {}

  get isListening$(): Observable<boolean> {
    return this.listening$.asObservable();
  }

  get isProcessing$(): Observable<boolean> {
    return this.processing$.asObservable();
  }

  get isBusy$(): Observable<boolean> {
    return combineLatest([this.listening$, this.processing$]).pipe(
      map(([l, p]) => l || p),
    );
  }

  isSupported(): boolean {
    const w = window as Window & typeof globalThis & { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
    return !!(w.SpeechRecognition ?? w.webkitSpeechRecognition);
  }

  /**
   * Auto uses a single utterance so the recognizer detects the pause itself.
   * Returns a Promise that resolves with the full transcript once
   * {@link stopListening} is called (or recognition ends on its own).
   *
   * @param language BCP-47 tag, e.g. "en-US" or "ru-RU".
   */
  async startListening(language: string, {continuous = true, callbacks}: {
    continuous?: boolean; callbacks?: AutoSpeechCallbacks;
  } = {}): Promise<string> {
    const generation = this.startGeneration;
    await this.sessionEndPromise;
    if (generation !== this.startGeneration) return '';

    return new Promise<string>((resolve, reject) => {
      const w = window as Window & typeof globalThis & { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
      const SR: SpeechRecognitionCtor | undefined = w.SpeechRecognition ?? w.webkitSpeechRecognition;
      if (!SR) {
        reject(new Error('Web Speech API не поддерживается на этом устройстве'));
        return;
      }

      const rec = new SR();
      rec.lang = language;
      rec.continuous = continuous;
      // Interim results let us stream words to the visualization layer as
      // they're recognized — the final transcript still aggregates only the
      // `isFinal` chunks, so the chat side of the app is unaffected.
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      this.recognition = rec;

      let finalText = '';
      let failed = false;
      let endTimer: ReturnType<typeof setTimeout> | undefined;

      let resolveSessionEnd!: () => void;
      this.sessionEndPromise = new Promise<void>(r => { resolveSessionEnd = r; });

      const end = () => {
        if (this.recognition !== rec) return;
        clearTimeout(endTimer);
        this.awaitEnd = undefined;
        this.recognition = null;
        this.listening$.next(false);
        this.processing$.next(false);
        if (!failed) {
          if (!callbacks) this.speechStream.feedCumulative(finalText);
          resolve(finalText);
        }
        resolveSessionEnd();
      };
      // A WebView can omit onend after a stop or error. Never hold the
      // next microphone session indefinitely or promote an interim result.
      this.awaitEnd = () => {
        if (this.recognition !== rec) return;
        endTimer ??= setTimeout(() => {
          end();
          try { rec.abort(); } catch { /* Already closed. */ }
        }, 5000);
      };
      rec.onend = end;
      if (!continuous) rec.onspeechend = this.awaitEnd;

      if (!callbacks) this.speechStream.startSession();

      rec.onspeechstart = () => {
        if (this.recognition === rec && generation === this.startGeneration) callbacks?.onSpeechStart();
      };

      rec.onstart = () => {
        if (this.recognition !== rec || generation !== this.startGeneration) return;
        console.log('[NativeSpeech] Recognition started, lang=', language);
        this.listening$.next(true);
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rec.onresult = (event: any) => {
        if (this.recognition !== rec || failed) return;
        const {final, cumulative} = webSpeechText(event.results);
        finalText = final;
        if (callbacks) callbacks.onPartial(cumulative, cumulative === final);
        else this.speechStream.feedCumulative(cumulative);
      };

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rec.onerror = (event: any) => {
        if (this.recognition !== rec) return;
        console.error('[NativeSpeech] Error:', event.error);
        this.listening$.next(false);
        this.processing$.next(false);
        this.awaitEnd?.();
        if (event.error !== 'no-speech' && event.error !== 'aborted') {
          failed = true;
          reject(new NativeSpeechError(event.error));
        }
      };

      try {
        rec.start();
      } catch (err) {
        failed = true;
        end();
        reject(err);
      }
    });
  }

  /**
   * Stop listening and trigger result processing.
   * The Promise returned by {@link startListening} will resolve shortly after.
   */
  stopListening(): void {
    ++this.startGeneration;
    if (this.recognition) {
      console.log('[NativeSpeech] Stopping recognition…');
      this.listening$.next(false);
      this.processing$.next(true);
      this.awaitEnd?.();
      try { this.recognition.stop(); } catch { /* Wait for onend or timeout. */ }
    }
  }
}
