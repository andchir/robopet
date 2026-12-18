import { NgZone } from '@angular/core';

interface VoiceModel { name: string }
interface SpeechAudio { audio: Float32Array; sampleRate: number }

export abstract class OfflineTtsService {
  abstract readonly title: string;
  abstract readonly description: string;
  protected abstract readonly workerPath: string;
  protected abstract readonly workerType: WorkerType;

  dialogOpen = false;
  downloading = false;
  installed = false;
  progress = 0;
  error = '';
  model?: VoiceModel;
  private worker?: Worker;
  private sequence = 0;
  private pending = new Map<number, {resolve: (v: any) => void; reject: (e: Error) => void}>();

  constructor(private zone: NgZone) {}

  protected modelFor(_lang: string, _voice: string): VoiceModel | undefined {
    return undefined; // Supertonic has one package for all languages and voices.
  }

  private request<T>(type: string, values = {}): Promise<T> {
    if (!this.worker) {
      this.worker = new Worker(new URL(this.workerPath, document.baseURI), {type: this.workerType});
      this.worker.onmessage = ({data}) => this.zone.run(() => {
        if (data.progress !== undefined) { this.progress = data.progress; return; }
        const task = this.pending.get(data.id);
        this.pending.delete(data.id);
        if (data.error) task?.reject(new Error(data.error));
        else task?.resolve(data.result);
      });
      this.worker.onerror = () => this.zone.run(() => this.reset('WORKER_FAILED'));
    }
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {resolve, reject});
      this.worker!.postMessage({id, type, ...values});
    });
  }

  private reset(reason: string): void {
    this.worker?.terminate();
    this.worker = undefined;
    for (const task of this.pending.values()) task.reject(new Error(reason));
    this.pending.clear();
  }

  async openModels(model?: VoiceModel, onlyIfMissing = false): Promise<void> {
    if (this.downloading) return;
    this.model = model;
    this.error = '';
    this.installed = false;
    try {
      const installed = await this.request<boolean>('status', {model});
      if (this.model !== model) return;
      this.installed = installed;
      this.dialogOpen = !installed || !onlyIfMissing;
    } catch (error) {
      if (this.model !== model || (error as Error).message === 'CANCELLED') return;
      this.error = 'supertonic.failed';
      this.dialogOpen = true;
    }
  }

  async download(): Promise<void> {
    if (this.downloading || this.installed) return;
    this.downloading = true;
    this.error = '';
    this.progress = 0;
    try {
      void navigator.storage?.persist?.().catch(() => false);
      this.installed = await this.request<boolean>('download', {model: this.model});
      this.progress = 1;
    } catch (error) {
      this.error = (error as Error).message === 'CANCELLED' ? '' : 'supertonic.failed';
    } finally { this.downloading = false; }
  }

  cancelDownload(): void { this.worker?.postMessage({type: 'cancel'}); }

  cancelSynthesis(): void {
    if (!this.downloading && this.pending.size) this.reset('CANCELLED');
  }

  async synthesize(text: string, lang: string, voice: string): Promise<SpeechAudio | null> {
    if (this.downloading) { this.dialogOpen = true; return null; }
    const model = this.modelFor(lang, voice);
    try {
      this.model = model;
      this.error = '';
      this.installed = await this.request<boolean>('status', {model});
      if (!this.installed) { this.dialogOpen = true; return null; }
      return await this.request<SpeechAudio>('synthesize', {text, lang, voice, model});
    } catch (error) {
      if ((error as Error).message !== 'CANCELLED') {
        this.reset('WORKER_FAILED');
        this.error = 'supertonic.synthesis-failed';
        this.dialogOpen = true;
      }
      throw error;
    }
  }
}
