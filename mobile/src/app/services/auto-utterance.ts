import { AutoSpeechCallbacks, SpeechStreamService } from './speech-stream.service';
import { VoiceService } from './voice.service';

function normalize(text: string): string {
  return text.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

/** One microphone turn, including any playback it overlaps. */
export class AutoUtterance implements AutoSpeechCallbacks {
  private readonly opened = Date.now();
  private echo = '';
  private interrupted = false;
  private preview = false;
  private onsetTimer?: ReturnType<typeof setTimeout>;

  constructor(
    private voice: VoiceService,
    private stream: SpeechStreamService,
    private interrupt: () => void,
    private active: () => boolean,
  ) {}

  onSpeechStart(hasPartialResults = true): void {
    if (!this.active()) return;
    const playback = this.voice.recentPlayback;
    if (playback) {
      this.echo = normalize(playback.text);
      // A recognizer that immediately hears the loudspeaker can report
      // speech-start for the robot itself. Wait for a distinct hypothesis
      // only at the start of overlapping playback and microphone capture.
      if (hasPartialResults && Date.now() - Math.max(this.opened, playback.started) < 600) {
        // Some Android recognizers never deliver partial results. Don't
        // leave playback running until the end of the user's utterance.
        this.onsetTimer ??= setTimeout(() => {
          if (this.active()) this.interruptOnce();
        }, 400);
        return;
      }
    }
    this.interruptOnce();
  }

  onPartial(text: string): void {
    if (text.trim()) this.cancelPendingOnset();
    if (!this.active() || !this.isUserSpeech(text, true)) return;
    this.interruptOnce();
    this.preview = true;
    this.stream.feedCumulative(text);
  }

  cancelPendingOnset(): void {
    clearTimeout(this.onsetTimer);
    this.onsetTimer = undefined;
  }

  finish(text: string): string {
    this.cancelPendingOnset();
    if (!this.active()) return '';
    if (!this.isUserSpeech(text, false)) {
      if (this.preview) this.stream.startSession();
      return '';
    }
    this.interruptOnce();
    this.stream.feedCumulative(text);
    return text.trim();
  }

  private isUserSpeech(text: string, partial: boolean): boolean {
    const words = normalize(text);
    if (!words) return false;
    const playback = this.voice.recentPlayback;
    if (playback) this.echo = normalize(playback.text);
    const phrase = ' ' + words + (partial ? '' : ' ');
    return !this.echo || !(' ' + this.echo + ' ').includes(phrase);
  }

  private interruptOnce(): void {
    if (this.interrupted) return;
    this.interrupted = true;
    this.interrupt();
  }
}
