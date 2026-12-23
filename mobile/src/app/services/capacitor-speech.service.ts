import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { Capacitor, PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { SpeechRecognition } from '@capacitor-community/speech-recognition';
import { AutoSpeechCallbacks, SpeechStreamService } from './speech-stream.service';

interface AndroidSpeech {
  addListener(name: 'speech', callback: (event: {session: number; text?: string}) => void): Promise<PluginListenerHandle>;
  start(options: {language: string; session: number}): Promise<{matches?: string[]}>;
  finish(options: {session: number}): Promise<void>;
  stop(): Promise<void>;
}

const androidSpeech = registerPlugin<AndroidSpeech>('AutoSpeech');

@Injectable({ providedIn: 'root' })
export class CapacitorSpeechService {
  private readonly recognition = SpeechRecognition;
  private readonly android = Capacitor.getPlatform() === 'android' ? androidSpeech : null;
  private sequence = 0;
  private bindingOpen = false;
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

  listenOnce(language: string, callbacks?: AutoSpeechCallbacks): Promise<string> {
    return this.listenForFinal(language, true, callbacks);
  }

  /** Android streams hypotheses separately. Only onResults completes start(). */
  private listenForFinal(language: string, auto: boolean, callbacks?: AutoSpeechCallbacks): Promise<string> {
    if (this.listenPromise) return this.listenPromise;
    const session = ++this.sequence;
    const android = this.android;
    if (!auto) this.speechStream.startSession();
    this.listening$.next(true);
    let stopped = false;
    let started = false;
    let handle: PluginListenerHandle | undefined;
    let cancel!: () => void;
    const cancelled = new Promise<void>(resolve => cancel = resolve);
    this.markStopRequested = () => {
      if (stopped) return;
      stopped = true;
      if (!auto && android && started) {
        void android.finish({session}).catch(() => {
          if (session === this.sequence) this.closeAuto();
          cancel();
        });
        return;
      }
      this.closeAuto();
      cancel();
    };

    const listen = async () => {
      if (!android) {
        this.bindingOpen = true;
        // The community plugin resolves immediately if partialResults is enabled.
        return this.recognition.start({language, maxResults: 1, partialResults: false, popup: false});
      }
      handle = await android.addListener('speech', event => {
        if (stopped || event.session !== session || this.sequence !== session) return;
        if (event.text === undefined) callbacks?.onSpeechStart();
        else if (event.text.trim()) {
          if (auto) callbacks?.onPartial(event.text);
          else this.speechStream.feedCumulative(event.text);
        }
      });
      if (stopped) {
        await handle.remove();
        return;
      }
      this.bindingOpen = true;
      started = true;
      return android.start({language, session});
    };

    this.listenPromise = Promise.race([listen(), cancelled]).then(response => {
      if (auto && stopped) return '';
      const text = response?.matches?.[0]?.trim() ?? '';
      if (!callbacks && (!auto || text)) this.speechStream.feedCumulative(text);
      return text;
    }).finally(() => {
      stopped = true;
      if (started) void handle?.remove().catch(() => {});
      if (!auto) this.closeAuto();
      this.listening$.next(false);
      this.processing$.next(false);
      this.listenPromise = null;
      this.markStopRequested = null;
    });
    return this.listenPromise;
  }

  /** Keep the Android binding between Auto phrases, release it on exit. */
  closeAuto(): void {
    if (!this.bindingOpen) return;
    this.bindingOpen = false;
    void (this.android ?? this.recognition).stop().catch(() => {});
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
    if (this.android) return this.listenForFinal(language, false);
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
    // The community plugin can emit "stopped" before release, without emitting it again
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
