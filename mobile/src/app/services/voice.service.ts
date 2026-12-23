import { SpeechSegment, splitBilingualSpeech } from './bilingual-speech';
import { speechText } from './speech-text';
import { PiperService } from './piper.service';
import { savedPiperVoice } from './piper-voices';
import { SupertonicService } from './supertonic.service';
import { Preferences } from '@capacitor/preferences';
import { Capacitor } from '@capacitor/core';
import { Injectable } from '@angular/core';
import { VoiceRecorder } from 'capacitor-voice-recorder';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { BehaviorSubject, Observable } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class VoiceService {
  private readonly preparing$ = new BehaviorSubject<boolean>(false);
  readonly isPreparing$ = this.preparing$.asObservable();
  /** The response is active, including synthesis. */
  private readonly speaking$ = new BehaviorSubject<boolean>(false);
  private readonly playing$ = new BehaviorSubject<boolean>(false);
  /** Only actual playback should animate the character's mouth. */
  readonly isPlaying$ = this.playing$.asObservable();
  private readonly recording$ = new BehaviorSubject<boolean>(false);
  private playback?: {text: string; started: number; ended?: number};
  private speakGeneration = 0;
  private audioContext?: AudioContext;
  private source?: AudioBufferSourceNode;
  private finishPlayback?: () => void;
  constructor(private supertonic: SupertonicService, private piper: PiperService) {}

  /** Cover delayed results even when a recognizer omits speech-start. */
  get recentPlayback() {
    const playback = this.playback;
    return playback?.ended !== undefined && Date.now() - playback.ended > 1500 ? undefined : playback;
  }

  private endPlayback(): void {
    if (this.playback && this.playback.ended === undefined) this.playback.ended = Date.now();
    this.playing$.next(false);
  }

  private stopPlayback(): void {
    this.endPlayback();
    this.source?.stop(); this.source = undefined;
    this.finishPlayback?.(); this.finishPlayback = undefined;
  }


  private mediaRecorder: MediaRecorder | null = null;
  private recordChunks: Blob[] = [];

  get isSpeaking$(): Observable<boolean> {
    return this.speaking$.asObservable();
  }

  get isRecording$(): Observable<boolean> {
    return this.recording$.asObservable();
  }

  async requestPermission(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({audio: true});
        stream.getTracks().forEach(track => track.stop());
        return true;
      } catch { return false; }
    }
    const result = await VoiceRecorder.requestAudioRecordingPermission();
    return result.value;
  }

  async startRecording(): Promise<void> {
    console.log('[Voice] Recording started');
    await VoiceRecorder.startRecording();
    this.recording$.next(true);
  }

  async stopRecording(): Promise<string> {
    // Capture ends on release; retrieving/encoding the audio can take longer.
    this.recording$.next(false);
    const result = await VoiceRecorder.stopRecording();
    const audio = result.value.recordDataBase64 ?? '';
    const kb = ((audio.length * 3) / 4 / 1024).toFixed(1);
    console.log(`[Voice] Recording stopped — audio size≈${kb} KB`);
    return audio;
  }

  speak(text: string, lang = 'ru-RU', engineOverride?: string, voiceOverride?: string): Promise<void> {
    const plain = speechText(text);
    return this.speakSegments(plain ? [{text: plain, lang}] : [], engineOverride, voiceOverride);
  }

  speakBilingual(text: string, fallbackLang: string): Promise<void> {
    return this.speakSegments(splitBilingualSpeech(speechText(text), fallbackLang));
  }

  // One generation covers the whole reply, including pauses between languages.
  private async speakSegments(segments: SpeechSegment[], engineOverride?: string, voiceOverride?: string): Promise<void> {
    if (!segments.length) return this.stopSpeaking();
    const generation = ++this.speakGeneration;
    this.stopPlayback();
    this.supertonic.cancelSynthesis();
    this.piper.cancelSynthesis();
    this.speaking$.next(true);
    this.preparing$.next(true);
    try {
      // Resume before asynchronous model loading, without treating a blocked
      // audio context as successful playback.
      this.audioContext ??= new AudioContext();
      const resumed = this.audioContext.resume().then(() => true, () => false);
      // Android may have no system TTS engine. Offline voices still work.
      try { await TextToSpeech.stop(); } catch { /* No system playback to stop. */ }
      const engine = engineOverride ?? (await Preferences.get({key: 'ttsEngine'})).value ?? 'supertonic';
      const offline = engine === 'piper' ? this.piper : this.supertonic;
      for (const [index, {text, lang}] of segments.entries()) {
        if (generation !== this.speakGeneration) return;
        if (index > 0) {
          this.endPlayback();
          this.source = undefined;
          this.finishPlayback = undefined;
          this.preparing$.next(true);
        }
        if (engine === 'system') {
          await this.speakSystem(text, lang, generation);
        } else {
          const voice = voiceOverride ?? (engine === 'piper'
            ? await savedPiperVoice(lang)
            : (await Preferences.get({key: 'ttsVoice'})).value ?? 'M1');
          if (generation !== this.speakGeneration) return;
          const result = await offline.synthesize(text, lang, voice);
          if (!result || generation !== this.speakGeneration) return;
          const ready = await resumed;
          if (generation !== this.speakGeneration) return;
          if (!ready) throw new Error('Audio playback is unavailable');
          await this.playAudio(this.audioContext, text, result.audio, result.sampleRate);
        }
      }
    } catch (error) {
      if ((error as Error).message !== 'CANCELLED') console.error('[Voice] TTS error', error);
    } finally {
      if (generation === this.speakGeneration) {
        this.endPlayback();
        this.preparing$.next(false);
        this.source = undefined;
        this.finishPlayback = undefined;
        this.speaking$.next(false);
      }
    }
  }

  private playAudio(context: AudioContext, text: string, audio: Float32Array, sampleRate: number): Promise<void> {
    const buffer = context.createBuffer(1, audio.length, sampleRate);
    buffer.copyToChannel(new Float32Array(audio), 0);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    this.source = source;
    return new Promise<void>(resolve => {
      this.finishPlayback = resolve;
      source.onended = () => {source.disconnect(); resolve();};
      source.start();
      this.playback = {text, started: Date.now()};
      this.preparing$.next(false);
      this.playing$.next(true);
    });
  }

  private async speakSystem(text: string, lang: string, generation: number): Promise<void> {
    const started = () => {
      if (generation !== this.speakGeneration) return;
      this.preparing$.next(false);
      this.playing$.next(true);
    };
    if (!Capacitor.isNativePlatform()) {
      // The plugin's web implementation does not expose utterance.onstart.
      await new Promise<void>((resolve, reject) => {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = lang;
        utterance.rate = 1;
        utterance.onstart = () => {
          if (generation === this.speakGeneration) this.playback = {text, started: Date.now()};
          started();
        };
        utterance.onend = () => resolve();
        utterance.onerror = event => reject(new Error(event.error));
        this.finishPlayback = resolve;
        window.speechSynthesis.speak(utterance);
      });
      return;
    }
    // Native engines report the first spoken text range after synthesis.
    const listener = await TextToSpeech.addListener('onRangeStart', started);
    try {
      if (generation !== this.speakGeneration) return;
      // Some engines never send onRangeStart. Guard against their echo too.
      this.playback = {text, started: Date.now()};
      await TextToSpeech.speak({text, lang, rate: 1.0});
    } finally {
      await listener.remove();
    }
  }

  async stopSpeaking(): Promise<void> {
    ++this.speakGeneration;
    this.stopPlayback(); this.supertonic.cancelSynthesis();
    this.piper.cancelSynthesis();
    this.speaking$.next(false);
    this.preparing$.next(false);
    try {await TextToSpeech.stop();} catch { /* Already stopped. */ }
  }

  /**
   * Start recording from an existing MediaStream (e.g. the VAD stream) using
   * the browser's MediaRecorder API. Avoids opening a second mic capture
   * session on Android, where concurrent audio captures often conflict.
   */
  startRecordingFromStream(stream: MediaStream): void {
    if (this.mediaRecorder) {
      console.warn('[Voice] Stream recording already active');
      return;
    }

    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', ''].find(
      t => !t || MediaRecorder.isTypeSupported(t),
    ) ?? '';

    this.recordChunks = [];
    try {
      this.mediaRecorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
    } catch {
      this.mediaRecorder = new MediaRecorder(stream);
    }

    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.recordChunks.push(e.data);
    };
    this.mediaRecorder.start();
    this.recording$.next(true);
    console.log('[Voice] Stream recording started, mimeType:', this.mediaRecorder.mimeType);
  }

  /** Stop stream recording and return the captured audio as a base64 string. */
  stopRecordingFromStream(): Promise<string> {
    return new Promise((resolve, reject) => {
      if (!this.mediaRecorder) {
        this.recording$.next(false);
        resolve('');
        return;
      }

      const mr = this.mediaRecorder;
      const chunks = this.recordChunks;
      mr.onerror = () => { this.recording$.next(false); reject(new Error("Recording failed")); };
      mr.onstop = () => {
        const blob = new Blob(chunks, { type: mr.mimeType });
        const reader = new FileReader();
        reader.onerror = () => { this.recording$.next(false); reject(new Error("Audio read failed")); };
        reader.onload = () => {
          const dataUrl = reader.result as string;
          const base64 = dataUrl.split(',')[1] ?? '';
          const kb = ((base64.length * 3) / 4 / 1024).toFixed(1);
          console.log(`[Voice] Stream recording stopped — audio size≈${kb} KB`);
          this.recording$.next(false);
          resolve(base64);
        };
        reader.readAsDataURL(blob);
      };
      this.recording$.next(false);
      this.mediaRecorder.stop();
      this.mediaRecorder = null;
    });
  }

  /** Discard any in-progress stream recording without processing the result. */
  cancelStreamRecording(): void {
    if (!this.mediaRecorder) return;
    this.mediaRecorder.ondataavailable = null;
    this.mediaRecorder.onstop = null;
    try { this.mediaRecorder.stop(); } catch { /* ignore */ }
    this.mediaRecorder = null;
    this.recordChunks = [];
    this.recording$.next(false);
    console.log('[Voice] Stream recording cancelled');
  }
}
