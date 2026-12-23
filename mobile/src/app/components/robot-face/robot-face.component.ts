import { Component, ElementRef, NgZone, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Subscription } from 'rxjs';
import { EmotionService } from '../../services/emotion.service';
import { VoiceService } from '../../services/voice.service';
import { FaceMotion } from './face-motion';
import { FaceRenderer } from './face-renderer';

@Component({
  selector: 'app-robot-face',
  templateUrl: './robot-face.component.html',
  styleUrls: ['./robot-face.component.scss'],
  standalone: false,
})
export class RobotFaceComponent implements OnInit, OnDestroy {
  @ViewChild('canvas', { static: true }) canvasRef!: ElementRef<HTMLCanvasElement>;

  private readonly motion = new FaceMotion(this.emotionService.getPreset('neutral'));
  private readonly subs = new Subscription();
  private renderer!: FaceRenderer;
  private resizeObserver?: ResizeObserver;
  private animationId = 0;
  private lastFrameTime = 0;

  constructor(
    private emotionService: EmotionService,
    private voiceService: VoiceService,
    private zone: NgZone,
  ) {}

  ngOnInit(): void {
    const canvas = this.canvasRef.nativeElement;
    this.renderer = new FaceRenderer(canvas.getContext('2d')!);
    this.subs.add(this.emotionService.currentEmotion$.subscribe(emotion => {
      this.motion.express(emotion, this.emotionService.getPreset(emotion));
    }));
    this.subs.add(this.voiceService.isPlaying$.subscribe(playing => {
      this.motion.speaking = playing;
    }));

    this.zone.runOutsideAngular(() => {
      this.resizeObserver = new ResizeObserver(() => {
        const density = Math.max(2, window.devicePixelRatio || 1);
        canvas.width = Math.round(canvas.clientWidth * density);
        canvas.height = Math.round(canvas.clientHeight * density);
        this.renderer.draw(this.motion);
      });
      this.resizeObserver.observe(canvas);
      this.animationId = requestAnimationFrame(this.tick);
    });
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.animationId);
    this.subs.unsubscribe();
    this.resizeObserver?.disconnect();
  }

  private tick = (now: number): void => {
    // Limit the first step after a pause so a resumed WebView won't skip a blink.
    const dt = Math.min(50, now - this.lastFrameTime);
    this.lastFrameTime = now;
    this.motion.advance(dt);
    this.renderer.draw(this.motion);
    this.animationId = requestAnimationFrame(this.tick);
  };
}
