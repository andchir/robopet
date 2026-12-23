import { Emotion, EmotionParams } from '../../models/types';

function ease(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

function mix(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

/** All times are in milliseconds on the same animation clock. */
export class FaceMotion {
  readonly params: EmotionParams;
  time = 0;
  openness = 1;
  gazeX = 0;
  gazeY = 0;
  headX = 0;
  headY = 0;
  speech = 0;
  speaking = false;

  private from: EmotionParams;
  private target: EmotionParams;
  private emotion: Emotion = 'neutral';
  private expressionStart = 0;
  private nextBlink: number;
  private nextLook: number;
  private lookStart = 0;
  private lookDuration = 1;
  private fromX = 0;
  private fromY = 0;
  private toX = 0;
  private toY = 0;
  private lookingAway = false;

  constructor(initial: EmotionParams, private readonly random = Math.random) {
    this.params = { ...initial };
    this.from = this.target = initial;
    this.nextBlink = 2400 + random() * 2600;
    this.nextLook = 900 + random() * 1500;
  }

  express(emotion: Emotion, target: EmotionParams): void {
    if (emotion === this.emotion) return;
    this.emotion = emotion;
    this.from = { ...this.params };
    this.target = target;
    this.expressionStart = this.time;
    this.look(emotion === 'thinking' || emotion === 'sad');
  }

  advance(dt: number): void {
    this.time += dt;
    const age = this.time - this.expressionStart;
    const t = ease(age / 380);
    const { params, from, target } = this;
    params.eyeWidth = mix(from.eyeWidth, target.eyeWidth, t);
    params.eyeHeight = mix(from.eyeHeight, target.eyeHeight, t);
    params.browAngle = mix(from.browAngle, target.browAngle, t);
    params.mouthCurve = mix(from.mouthCurve, target.mouthCurve, t);
    params.mouthOpen = mix(from.mouthOpen, target.mouthOpen, t);
    params.pupilSize = mix(from.pupilSize, target.pupilSize, ease(age / 550));

    // Close quickly, hold briefly, then let the upper lid rise more slowly.
    const blink = this.time - this.nextBlink;
    this.openness = 1 - ease(blink / 85) + ease((blink - 115) / 165);
    if (blink >= 280) this.nextBlink += 280 + 2400 + this.random() * 3400;

    if (this.time >= this.nextLook) this.look(!this.lookingAway && !this.speaking, this.nextLook);
    // A small correction after the initial saccade settles the gaze on its target.
    const elapsed = this.time - this.lookStart;
    const progress = 0.94 * ease(elapsed / this.lookDuration)
      + 0.06 * ease((elapsed - this.lookDuration - 85) / 80);
    this.gazeX = mix(this.fromX, this.toX, progress);
    this.gazeY = mix(this.fromY, this.toY, progress);
    const follow = 1 - Math.exp(-dt / 180);
    this.headX = mix(this.headX, this.gazeX, follow);
    this.headY = mix(this.headY, this.gazeY, follow);
    this.speech = mix(this.speech, this.speaking ? 1 : 0, 1 - Math.exp(-dt / 65));
  }

  private look(away: boolean, start = this.time): void {
    this.lookingAway = away;
    this.fromX = this.gazeX;
    this.fromY = this.gazeY;
    this.lookStart = start;
    // Alternate short glances with longer periods of near-centre eye contact.
    if (away && this.emotion === 'thinking') {
      this.toX = 7;
      this.toY = -8;
    } else if (away && this.emotion === 'sad') {
      this.toX = -4;
      this.toY = 8;
    } else if (away) {
      this.toX = (this.random() < 0.5 ? -1 : 1) * (5 + this.random() * 6);
      this.toY = this.random() * 11 - 6;
    } else {
      this.toX = (this.random() - 0.5) * 2.8;
      this.toY = (this.random() - 0.5) * 2;
    }
    const distance = Math.hypot(this.toX - this.fromX, this.toY - this.fromY);
    this.lookDuration = 105 + distance * 6;
    const hold = away ? 520 + this.random() * 850 : 1300 + this.random() * 2000;
    this.nextLook = start + this.lookDuration + hold;
  }
}
