import { Injectable, NgZone } from '@angular/core';
import { OfflineTtsService } from './offline-tts.service';
import { PiperVoice, piperVoice } from './piper-voices';

@Injectable({providedIn: 'root'})
export class PiperService extends OfflineTtsService {
  readonly title = 'Piper';
  readonly description = 'piper.description';
  protected readonly workerPath = 'assets/piper/worker.js';
  protected readonly workerType = 'classic';

  constructor(zone: NgZone) { super(zone); }

  protected override modelFor(lang: string, voice: string): PiperVoice {
    return piperVoice(lang, voice);
  }
}
