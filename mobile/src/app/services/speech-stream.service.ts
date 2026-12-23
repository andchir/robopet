import { Injectable, NgZone } from '@angular/core';
import { Subject } from 'rxjs';

export interface AutoSpeechCallbacks {
  onSpeechStart(): void;
  onPartial(text: string, confirmed?: boolean): void;
}

/** A recognizer can revise any part of a hypothesis, including its length. */
@Injectable({ providedIn: 'root' })
export class SpeechStreamService {
  private readonly transcript = new Subject<string[]>();
  readonly transcript$ = this.transcript.asObservable();

  constructor(private zone: NgZone) {}

  startSession(): void {
    this.feedCumulative('');
  }

  feedCumulative(text: string): void {
    const words = text.split(/\s+/).filter(Boolean);
    this.zone.run(() => this.transcript.next(words));
  }
}
