import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { SpeechStreamService } from './speech-stream.service';

// The community plugin recreates SpeechRecognizer on each start. In Auto
// Android can disconnect the next session while releasing the previous one.
const autoSpeech = registerPlugin<Pick<typeof SpeechRecognition, 'start' | 'stop'>>('AutoSpeech');

@Injectable({ providedIn: 'root' })
export class CapacitorSpeechService {
  private readonly recognition = SpeechRecognition;
  private readonly autoRecognition = Capacitor.getPlatform() === 'android' ? autoSpeech : SpeechRecognition;
  private autoOpen = false;
  private readonly listening$ = new BehaviorSubject<boolean>(false);
  private readonly processing$ = new BehaviorSubject<boolean>(false);
  private listenPromise: Promise<string> | null = null;
  private partialHandle: PluginListenerHandle | null = null;
  private stateHandle: PluginListenerHandle | null = null;

  constructor(private speechStream: SpeechStreamService) {}

  get isListening$(): Observable<boolean> {
    return this.listening$.asObservable();
  }

  get isProcessing$(): Observable<boolean> {
    return this.processing$.asObservable();
  }

  async isAvailable(): Promise<boolean> {
    try {
      const { available } = await this.recognition.available();
      return available;
    } catch {
      return false;
    }
  }

  async requestPermissions(): Promise<boolean> {
    try {
      const status = await this.recognition.requestPermissions();
      return status.speechRecognition === 'granted';
    } catch {
      return false;
    }
  }

  /** In Auto, let Android own both the microphone and the end-of-speech decision. */
  listenOnce(language: string): Promise<string> {
    if (this.listenPromise) return this.listenPromise;
    this.speechStream.startSession();
    this.listening$.next(true);
    this.autoOpen = true;
    let stopped = false;
    const cancelled = new Promise<void>(resolve => {
      this.markStopRequested = () => {
        stopped = true;
        this.markStopRequested = null;
        // The Android plugin may never settle stop() or send a final result.
        resolve();
        this.closeAuto();
      };
    });
    // With partialResults enabled, start() resolves immediately and later
    // errors (including silence timeouts) cannot reach the caller.
    const result = this.autoRecognition.start({language, maxResults: 1, partialResults: false, popup: false});
    this.listenPromise = Promise.race([result, cancelled]).then(response => {
      if (stopped) return '';
      const text = response?.matches?.[0]?.trim() ?? '';
      if (text) this.speechStream.feedCumulative(text);
      return text;
    }).finally(() => {
      this.listening$.next(false);
      this.processing$.next(false);
      this.listenPromise = null;
      this.markStopRequested = null;
    });
    return this.listenPromise;
  }

  /** Release the idle Android service binding when leaving Auto. */
  closeAuto(): void {
    if (!this.autoOpen) return;
    this.autoOpen = false;
    void this.autoRecognition.stop().catch(() => {});
  }

  /**
   * Start recognition. Returns a Promise that resolves with the transcript
   * once {@link stopListening} is called (or recognition ends on its own).
   *
   * Uses `partialResults: true` so partial transcripts can be streamed to
   * the visualization layer via {@link SpeechStreamService}. The promise
   * resolves with the latest accumulated transcript on stop.
   *
   * @param language BCP-47 tag, e.g. "en-US" or "ru-RU".
   */
  startListening(language: string): Promise<string> {
    if (this.listenPromise) {
      return this.listenPromise;
    }

    let latestTranscript = '';
    let stopRequested = false;
    let ready = false;
    let finishTimer: ReturnType<typeof setTimeout> | undefined;
    let resolveResult!: (text: string) => void;
    let rejectResult!: (error: unknown) => void;
    const resultPromise = new Promise<string>((resolve, reject) => {
      resolveResult = resolve;
      rejectResult = reject;
    });
    // Android can emit "stopped" before release, without emitting it again
    // for stop(). Allow final results to arrive, then finish independently.
    const stop = () => {
      if (!ready) return;
      finishTimer ??= setTimeout(() => resolveResult(latestTranscript.trim()), 500);
      void this.recognition.stop().catch(rejectResult);
    };
    this.markStopRequested = () => {
      if (stopRequested) return;
      stopRequested = true;
      stop();
    };

    this.listenPromise = (async () => {
      try {
        this.partialHandle = await this.recognition.addListener('partialResults', data => {
          const transcript = data.matches?.[0] ?? '';
          if (!transcript) return;
          latestTranscript = transcript;
          this.speechStream.feedCumulative(transcript);
        });
        this.stateHandle = await this.recognition.addListener('listeningState', ({ status }) => {
          this.listening$.next(!stopRequested && status === 'started');
        });
        this.speechStream.startSession();
        await this.recognition.start({language, maxResults: 1, partialResults: true, popup: false});
        ready = true;
        if (stopRequested) stop();
        else this.listening$.next(true);
        return await resultPromise;
      } finally {
        clearTimeout(finishTimer);
        await this.cleanupListeners();
        this.listening$.next(false);
        this.processing$.next(false);
        this.listenPromise = null;
        this.markStopRequested = null;
      }
    })();

    return this.listenPromise;
  }

  /** Ends the active session, discarding the transcript in Auto. */
  private markStopRequested: (() => void) | null = null;

  /** Stop listening and wait for final result. */
  stopListening(): void {
    if (!this.listenPromise) return;
    this.processing$.next(true);
    this.listening$.next(false);
    this.markStopRequested?.();

  }

  private async cleanupListeners(): Promise<void> {
    try { await this.partialHandle?.remove(); } catch { /* ignore */ }
    try { await this.stateHandle?.remove(); } catch { /* ignore */ }
    this.partialHandle = null;
    this.stateHandle = null;
  }
}
