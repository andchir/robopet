import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { EMPTY, Observable, Subscription, combineLatest, map, switchMap } from 'rxjs';
import { AutoUtterance } from '../../services/auto-utterance';
import { VoiceService } from '../../services/voice.service';
import { ChatService } from '../../services/chat.service';
import { GigaAmService } from '../../services/gigaam.service';
import { NativeSpeechError, NativeSpeechService } from '../../services/native-speech.service';
import { CapacitorSpeechService } from '../../services/capacitor-speech.service';
import { VadService } from '../../services/vad.service';
import { SpeechStreamService } from '../../services/speech-stream.service';

@Component({
  selector: 'app-voice-button',
  templateUrl: './voice-button.component.html',
  styleUrls: ['./voice-button.component.scss'],
  standalone: false,
})
export class VoiceButtonComponent implements OnInit, OnDestroy {
  isRecording$: Observable<boolean>;
  isLoading$: Observable<boolean>;
  isTranscribing$: Observable<boolean>;

  /** True while the button should be disabled (model loading or STT running). */
  isDisabled$: Observable<boolean>;

  /** Visual state label for template logic. */
  state$: Observable<'idle' | 'recording' | 'loading' | 'transcribing'>;

  /** Exposed so the template can react to robot speaking state. */
  readonly isSpeaking$ = this.voiceService.isPlaying$;
  readonly isPreparingReply$ = this.voiceService.isPreparing$;

  /** Whether auto (VAD-triggered) mode is active. */
  autoMode = false;
  private lessonLanguage?: 'ru' | 'en';

  get showLessonLanguage(): boolean {
    return this.chatService.getSttMode() !== 'gigaam' && this.chatService.getRole() === 'englishTeacher';
  }

  get inputLanguage(): 'ru' | 'en' {
    if (this.showLessonLanguage && this.lessonLanguage) return this.lessonLanguage;
    return this.chatService.getLanguage() === 'ru' ? 'ru' : 'en';
  }

  private get systemLocale(): string {
    return this.inputLanguage === 'ru' ? 'ru-RU' : 'en-US';
  }

  get languageLocked(): boolean {
    return this.starting || this.releasing || this.recording;
  }

  async selectLanguage(language: 'ru' | 'en'): Promise<void> {
    if (!this.showLessonLanguage || this.languageLocked || language === this.inputLanguage) return;
    this.lessonLanguage = language;
    this.voiceError = '';
    // Invalidate the previous listener before accepting any results in the new language.
    if (this.autoMode) await this.onAutoModeChange();
  }

  private recording = false;
  starting = false;
  releasing = false;
  private stopping: Promise<void> = Promise.resolve();
  private autoTransition = 0;
  private autoSetup: Promise<void> = Promise.resolve();
  private releasePromise: Promise<void> = Promise.resolve();
  private generation = 0;
  private streamRecording = false;
  voiceError = '';
  private pointerId: number | null = null;

  onPointerDown(event: PointerEvent): void {
    if (this.autoMode || this.releasing || event.button !== 0 || event.isPrimary === false) return;
    // A new primary press can recover a hold whose release was lost by the OS.
    if (this.starting && this.pointerId === null) return;
    event.preventDefault();
    this.pointerId = event.pointerId;
    try {
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } catch {
      // Some WebViews reject capture; document listeners still handle release.
    }
    void this.onPress();
  }

  @HostListener('document:pointerup', ['$event'])
  onPointerUp(event: PointerEvent): void {
    if (this.pointerId !== event.pointerId) return;
    this.pointerId = null;
    void this.onRelease();
  }

  @HostListener('document:pointercancel', ['$event'])
  onPointerCancel(event: PointerEvent): void {
    if (this.pointerId !== event.pointerId) return;
    this.pointerId = null;
    this.discardActiveStt();
  }

  @HostListener('window:blur')
  onWindowBlur(): void {
    if (this.autoMode || this.pointerId === null) return;
    this.pointerId = null;
    this.discardActiveStt();
  }

  @HostListener('document:visibilitychange')
  onVisibilityChange(): void {
    if (document.hidden) this.onWindowBlur();
  }

  private permissionGranted = false;
  private nativeListenPromise: Promise<string> | null = null;
  private capacitorListenPromise: Promise<string> | null = null;

  private autoModeSubs: Subscription[] = [];
  private speakingSub: Subscription | null = null;
  private currentlySpeaking = false;
  private gigaamUtterance?: AutoUtterance;
  /** Guard: prevents concurrent speech-end processing in auto mode. */
  private isProcessingAutoSpeech = false;
  /** Tracks the running onPress() so onRelease() can wait for it to finish. */
  private pressPromise: Promise<void> = Promise.resolve();

  constructor(
    private voiceService: VoiceService,
    private chatService: ChatService,
    private gigaamService: GigaAmService,
    private nativeSpeechService: NativeSpeechService,
    private capacitorSpeechService: CapacitorSpeechService,
    private vadService: VadService,
    private speechStream: SpeechStreamService,
  ) {
    this.isRecording$ = combineLatest([
      this.voiceService.isRecording$,
      this.nativeSpeechService.isListening$,
      this.capacitorSpeechService.isListening$,
    ]).pipe(map(([rec, listen, capListen]) => rec || listen || capListen));

    this.isLoading$ = this.gigaamService.isLoading$;

    this.isTranscribing$ = combineLatest([
      this.gigaamService.isTranscribing$,
      this.nativeSpeechService.isProcessing$,
      this.capacitorSpeechService.isProcessing$,
    ]).pipe(map(([wt, np, cp]) => wt || np || cp));

    // isSpeaking$ intentionally excluded: pressing while robot speaks now interrupts it.
    this.isDisabled$ = combineLatest([
      this.gigaamService.isBusy$,
      this.nativeSpeechService.isProcessing$,
      this.capacitorSpeechService.isProcessing$,
    ]).pipe(map(([wb, np, cp]) => wb || np || cp));

    this.state$ = combineLatest([
      this.isRecording$,
      this.isLoading$,
      this.isTranscribing$,
    ]).pipe(
      map(([recording, loading, transcribing]) => {
        if (recording) return 'recording';
        if (loading) return 'loading';
        if (transcribing) return 'transcribing';
        return 'idle';
      }),
    );
  }

  ngOnInit(): void {
    this.speakingSub = this.voiceService.isSpeaking$.subscribe(s => {
      this.currentlySpeaking = s;
    });
  }

  stopCapture(): void {
    ++this.autoTransition;
    this.autoMode = false;
    this.pointerId = null;
    this.stopAutoMode();
  }

  ngOnDestroy(): void {
    this.speakingSub?.unsubscribe();
    this.stopCapture();
  }

  // ── Auto mode ─────────────────────────────────────────────────────────────

  async onAutoModeChange(): Promise<void> {
    const transition = ++this.autoTransition;
    this.pointerId = null;
    this.stopAutoMode();
    if (!this.autoMode) return;
    this.voiceError = '';
    await this.pressPromise;
    await this.releasePromise;
    await this.stopping;
    await this.autoSetup.catch(() => {});
    if (transition !== this.autoTransition) return;
    if (this.autoMode) {
      try {
        this.autoSetup = this.startAutoMode();
        await this.autoSetup;
      } catch (error) {
        if (transition !== this.autoTransition) return;
        this.voiceError = String(error);
        this.autoMode = false;
        this.stopAutoMode();
      }
    }
  }

  private async startAutoMode(): Promise<void> {
    const generation = this.generation;
    const mode = this.chatService.getSttMode();
    if (mode === 'gigaam') await this.gigaamService.initialize(this.chatService.getSttLanguage());
    if (!this.autoMode || generation !== this.generation) return;
    if (!await this.ensurePermission()) throw new Error('Нет доступа к микрофону');
    if (!this.autoMode || generation !== this.generation) return;
    if (mode === 'native' || mode === 'capacitor') {
      // Both Android recognizers own the microphone and detect pauses.
      // A separate WebView VAD stream would compete for audio capture.
      const available = mode === 'native'
        ? this.nativeSpeechService.isSupported()
        : await this.capacitorSpeechService.isAvailable();
      if (!this.autoMode || generation !== this.generation) return;
      if (!available) {
        throw new Error('Распознавание речи недоступно на этом устройстве');
      }
      void this.listenAutoUtterances(mode, generation);
      return;
    }

    await this.vadService.start();
    if (!this.autoMode || generation !== this.generation) { this.vadService.stop(); return; }

    // Record continuously across playback on the same echo-cancelled VAD
    // stream. Opening a recorder at speech-start would lose the first 280 ms.
    let previewPending = false;
    this.autoModeSubs.push(
      this.voiceService.isSpeaking$.pipe(
        switchMap(speaking => speaking ? this.vadService.onSpeechPreview$ : EMPTY),
      ).subscribe(async buffer => {
        const take = this.gigaamUtterance;
        if (!take || !this.recording || previewPending) return;
        // Never queue previews behind a slow inference or use the previous
        // take's result to interrupt a subsequent reply.
        previewPending = true;
        try {
          const text = await this.gigaamService.transcribePreview(buffer, this.chatService.getSttLanguage());
          if (take === this.gigaamUtterance && this.recording && this.currentlySpeaking) take.onPartial(text);
        } catch {
          // The full recording still goes through normal recognition on pause.
        } finally {
          previewPending = false;
        }
      }),
      this.vadService.onSpeechStart$.subscribe(() => {
        this.gigaamUtterance?.onSpeechStart();
      }),
      this.vadService.onSpeechEnd$.subscribe(async () => {
        if (this.isProcessingAutoSpeech || !this.recording) return;
        this.isProcessingAutoSpeech = true;
        try {
          await this.onRelease();
          if (this.autoMode && generation === this.generation) await this.startAutoRecording(generation);
        } finally {
          if (generation === this.generation) this.isProcessingAutoSpeech = false;
        }
      }),
    );
    await this.startAutoRecording(generation);
  }

  private async startAutoRecording(generation: number): Promise<void> {
    await this.onPress();
    if (generation === this.generation && !this.recording && this.voiceError) this.stopCapture();
  }

  private autoUtterance(generation: number): AutoUtterance {
    return new AutoUtterance(this.voiceService, this.speechStream, () => {
      // Cancel a pending online reply even in the gap after the thinking phrase.
      this.chatService.notifyInterrupted();
      if (this.currentlySpeaking) void this.voiceService.stopSpeaking();
    }, () => this.autoMode && generation === this.generation);
  }

  private async listenAutoUtterances(mode: 'native' | 'capacitor', generation: number): Promise<void> {
    const language = this.systemLocale;
    const active = () => this.autoMode && generation === this.generation;
    let retriedCapture = false;
    await this.stopping;
    while (active()) {
      const callbacks = this.autoUtterance(generation);
      try {
        let text: string;
        if (mode === 'capacitor') {
          this.capacitorListenPromise = this.capacitorSpeechService.listenOnce(language, callbacks);
          text = await this.capacitorListenPromise;
        } else {
          this.nativeListenPromise = this.nativeSpeechService.startListening(language, {continuous: false, callbacks});
          text = await this.nativeListenPromise;
        }
        if (!active()) return;
        if (mode === 'capacitor') this.capacitorListenPromise = null;
        else this.nativeListenPromise = null;
        retriedCapture = false;
        const final = callbacks.finish(text);
        if (final) this.chatService.processMessage(final);
      } catch (error) {
        if (!active()) return;
        // Android may still be releasing the previous capture session.
        const captureError = mode === 'capacitor'
          ? (error as {code?: string} | null)?.code === 'CAPTURE_BUSY'
          : error instanceof NativeSpeechError && error.code === 'audio-capture';
        if (!captureError || retriedCapture) {
          this.voiceError = this.recognitionError(error);
          this.stopCapture();
          return;
        }
        retriedCapture = true;
      }
      if (!active()) return;
      // Leave time for Android to release the microphone, including after
      // a no-speech timeout. Disabling Auto invalidates this generation.
      await new Promise<void>(resolve => setTimeout(resolve, retriedCapture ? 500 : 200));
    }
  }

  private stopAutoMode(): void {
    console.log('[AutoMode] stopAutoMode() called');
    this.discardActiveStt();
    this.capacitorSpeechService.closeAuto();
    this.vadService.stop();
    this.gigaamUtterance = undefined;
    this.autoModeSubs.forEach(s => s.unsubscribe());
    this.autoModeSubs = [];
    this.isProcessingAutoSpeech = false;
    console.log('[AutoMode] Stopped, subs cleaned up');
  }

  /** Stop any running STT session without processing its results. */
  private discardActiveStt(): void {
    this.generation++;
    const wasRecording = this.recording;
    this.recording = false;
    const mode = this.chatService.getSttMode();
    if (mode === 'native') {
      this.nativeSpeechService.stopListening();
      if (this.nativeListenPromise) this.stopping = this.nativeListenPromise.then(() => {}, () => {});
      this.nativeListenPromise = null;
    } else if (mode === 'capacitor') {
      this.capacitorSpeechService.stopListening();
      if (this.capacitorListenPromise) this.stopping = this.capacitorListenPromise.then(() => {}, () => {});
      this.capacitorListenPromise = null;
    } else {
      // In auto mode gigaam uses the VAD stream via MediaRecorder; cancel it
      // without waiting for a result. Fall back to VoiceRecorder otherwise.
      if (this.streamRecording) {
        this.voiceService.cancelStreamRecording();
      } else if (wasRecording) {
        this.stopping = this.voiceService.stopRecording().then(() => {}, () => {});
      }
    }
  }

  // ── Button press / release ────────────────────────────────────────────────

  async onPress(): Promise<void> {
    if (this.recording || this.starting || this.releasing) return;
    this.starting = true;
    this.voiceError = '';
    const generation = this.generation;
    this.pressPromise = (async () => {
      try {
        await this.stopping;
        if (generation !== this.generation) return;
        await this.doPress(generation);
        if (generation !== this.generation) this.discardActiveStt();
      } catch (error) { this.voiceError = String(error); }
      finally { this.starting = false; }
    })();
    await this.pressPromise;
  }

  async onRelease(): Promise<void> {
    if (this.releasing) return;
    if (this.starting && !this.autoMode) {
      // Releasing during permission/model preparation must not start a take
      // later. If the recorder is already opening, discard it once it opens.
      this.discardActiveStt();
      await this.pressPromise;
      await this.stopping;
      return;
    }
    this.releasing = true;
    this.releasePromise = this.finishRelease();
    await this.releasePromise;
  }

  private async finishRelease(): Promise<void> {
    try {
      await this.pressPromise;
      if (!this.recording) return;
      this.recording = false;
      const mode = this.chatService.getSttMode();
      if (mode === 'native') await this.onReleaseNative();
      else if (mode === 'capacitor') await this.onReleaseCapacitor();
      else await this.onReleaseGigaAm();
    } catch (error) { this.voiceError = String(error); }
    finally { this.releasing = false; }
  }

  private async doPress(generation: number): Promise<void> {
    // When not in auto mode, pressing while robot speaks interrupts it.
    if (!this.autoMode) this.chatService.notifyInterrupted();
    if (this.currentlySpeaking && !this.autoMode) {
      await this.voiceService.stopSpeaking();
      await new Promise<void>(r => setTimeout(r, 150));
    }

    if (!await this.ensurePermission()) {
      throw new Error('Нет доступа к микрофону');
    }
    if (generation !== this.generation) return;

    const mode = this.chatService.getSttMode();
    if (mode === 'native') {
      await this.onPressNative();
    } else if (mode === 'capacitor') {
      await this.onPressCapacitor();
    } else {
      if (!await this.onPressGigaAm(generation)) return;
    }
    this.recording = true;
  }

  private async ensurePermission(): Promise<boolean> {
    if (this.permissionGranted) return true;

    const mode = this.chatService.getSttMode();
    if (mode === 'capacitor') {
      this.permissionGranted = await this.capacitorSpeechService.requestPermissions();
    } else {
      this.permissionGranted = await this.voiceService.requestPermission();
    }

    console.log(`[VoiceButton] Permission ${this.permissionGranted ? 'granted' : 'denied'}`);
    return this.permissionGranted;
  }

  // ── GigaAM (ONNX Runtime) mode ──────────────────────────────────────────────────

  private async onPressGigaAm(generation: number): Promise<boolean> {
    if (!this.autoMode) {
      await this.gigaamService.initialize(this.chatService.getSttLanguage());
      if (generation !== this.generation) return false;
      this.speechStream.startSession();
    } else {
      this.gigaamUtterance = this.autoUtterance(generation);
    }
    // In auto mode the VAD already holds an open MediaStream — reuse it so
    // that MediaRecorder and the ScriptProcessorNode share a single capture
    // session. Opening a second getUserMedia on Android often fails silently.
    const vadStream = this.autoMode ? this.vadService.getStream() : null;
    this.streamRecording = !!vadStream;
    if (vadStream) {
      this.voiceService.startRecordingFromStream(vadStream);
    } else {
      await this.voiceService.startRecording();
    }
    return true;
  }

  private async onReleaseGigaAm(): Promise<void> {
    const generation = this.generation;
    let audioBase64: string;
    try {
      if (this.streamRecording) {
        audioBase64 = await this.voiceService.stopRecordingFromStream();
      } else {
        audioBase64 = await this.voiceService.stopRecording();
      }
    } catch {
      return;
    }
    if (!audioBase64) {
      console.warn('[VoiceButton] Empty audio — skipping');
      return;
    }

    const lang = this.chatService.getSttLanguage();
    let text = '';
    try {
      text = await this.gigaamService.transcribe(audioBase64, lang);
    } catch (err) {
      this.voiceError = String(err);
      console.error('[VoiceButton] Transcription error:', err);
      return;
    }

    if (generation !== this.generation) return;
    if (this.autoMode) text = this.gigaamUtterance?.finish(text) ?? '';
    else this.speechStream.feedCumulative(text);
    if (text) this.chatService.processMessage(text);
  }

  // ── Native (Web Speech API) mode ──────────────────────────────────────────

  private async onPressNative(): Promise<void> {
    if (!this.nativeSpeechService.isSupported()) {
      throw new Error('Распознавание речи недоступно на этом устройстве');
    }

    const generation = this.generation;
    this.nativeListenPromise = this.nativeSpeechService.startListening(this.systemLocale).catch(error => {
      if (generation === this.generation) this.voiceError = this.recognitionError(error);
      return '';
    });
  }

  private async onReleaseNative(): Promise<void> {
    if (!this.nativeListenPromise) return;
    const generation = this.generation;

    this.nativeSpeechService.stopListening();

    let text = '';
    try {
      text = await this.nativeListenPromise;
    } catch (err) {
      console.error('[VoiceButton] Native speech error:', err);
      return;
    } finally {
      this.nativeListenPromise = null;
    }

    if (!text) {
      console.warn('[VoiceButton] Empty native transcription — not sending');
      return;
    }

    if (generation !== this.generation) return;
    console.log(`[VoiceButton] Native result: "${text}"`);
    this.chatService.processMessage(text);
  }

  // ── Capacitor SpeechRecognition mode ──────────────────────────────────────

  private recognitionError(error: unknown): string {
    const code = (error as {code?: string} | null)?.code;
    const ru = this.chatService.getLanguage() === 'ru';
    if (code === 'NETWORK') return ru
      ? 'Проверьте интернет или выберите другой режим распознавания.'
      : 'Check your connection or choose a different recognizer.';
    if (code === 'LANGUAGE_UNAVAILABLE') return ru
      ? 'Установите язык распознавания в Android или смените режим.'
      : 'Install the speech language in Android or change modes.';
    return error instanceof Error ? error.message : String(error);
  }

  private async onPressCapacitor(): Promise<void> {
    const available = await this.capacitorSpeechService.isAvailable();
    if (!available) {
      throw new Error('Распознавание речи недоступно на этом устройстве');
    }

    const generation = this.generation;
    this.capacitorListenPromise = this.capacitorSpeechService.startListening(this.systemLocale).catch(error => {
      if (generation === this.generation) this.voiceError = this.recognitionError(error);
      return '';
    });
  }

  private async onReleaseCapacitor(): Promise<void> {
    if (!this.capacitorListenPromise) return;
    const generation = this.generation;

    this.capacitorSpeechService.stopListening();

    let text = '';
    try {
      text = await this.capacitorListenPromise;
    } catch (err) {
      console.error('[VoiceButton] Capacitor speech error:', err);
      return;
    } finally {
      this.capacitorListenPromise = null;
    }

    if (!text) {
      console.warn('[VoiceButton] Empty Capacitor transcription — not sending');
      return;
    }

    if (generation !== this.generation) return;
    console.log(`[VoiceButton] Capacitor result: "${text}"`);
    this.chatService.processMessage(text);
  }
}
