import { Injectable, NgZone } from '@angular/core';
import { OfflineTtsService } from './offline-tts.service';

@Injectable({providedIn: 'root'})
export class SupertonicService extends OfflineTtsService {
  readonly title = 'Supertonic 3';
  readonly description = 'supertonic.description';
  protected readonly workerPath = 'assets/supertonic/worker.mjs';
  protected readonly workerType = 'module';

  constructor(zone: NgZone) { super(zone); }
}
