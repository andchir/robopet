import { FaceMotion } from './face-motion';

const TAU = Math.PI * 2;

function disc(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string | CanvasGradient): void {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

// Paint the fine radial fibres once. Both eyes use the same texture at any scale.
function createIris(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(128, 128);
  const colour = ctx.createRadialGradient(0, 0, 48, 0, 0, 127);
  colour.addColorStop(0, '#0b2d53');
  colour.addColorStop(0.35, '#128ab4');
  colour.addColorStop(0.65, '#37c6da');
  colour.addColorStop(0.86, '#17689c');
  colour.addColorStop(0.96, '#092746');
  colour.addColorStop(1, '#07182e');
  disc(ctx, 0, 0, 127, colour);
  for (let i = 0; i < 200; i++) {
    ctx.rotate(TAU / 200);
    ctx.strokeStyle = i % 2 ? 'rgba(0,30,74,0.28)' : 'rgba(163,249,255,0.32)';
    ctx.lineWidth = 1.5 + Math.sin(i * 3.8);
    ctx.beginPath();
    ctx.moveTo(64 + 14 * Math.cos(i * 5), 0);
    ctx.lineTo(102 + 13 * Math.sin(i * 7), Math.cos(i) * 4);
    ctx.stroke();
  }
  const shade = ctx.createLinearGradient(0, -117, 0, 110);
  shade.addColorStop(0, 'rgba(4,16,43,0.94)');
  shade.addColorStop(0.55, 'rgba(5,32,68,0.38)');
  shade.addColorStop(1, 'rgba(5,32,68,0)');
  disc(ctx, 0, 0, 127, shade);
  return canvas;
}

export class FaceRenderer {
  private readonly iris = createIris();

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly lineScale = 1,
  ) {}

  draw(face: FaceMotion): void {
    const { ctx } = this;
    const { width, height } = ctx.canvas;
    if (!width || !height) return;
    ctx.clearRect(0, 0, width, height);
    ctx.save();
    // Work in face coordinates, preserving fractional positions through rasterisation.
    const scale = Math.min(width, height) / 320;
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, scale);
    ctx.translate(face.headX * 0.32, 2 * Math.sin(face.time * 0.0015) + face.headY * 0.3);
    ctx.rotate(face.headX * 0.002);
    ctx.lineCap = ctx.lineJoin = 'round';
    this.eye(face, -1);
    this.eye(face, 1);
    this.mouth(face);
    ctx.restore();
  }

  private eye(face: FaceMotion, side: number): void {
    const { ctx } = this;
    const { params, time, openness } = face;
    const { eyeWidth: w, eyeHeight: h } = params;
    const gazeX = face.gazeX + Math.sin(time * 0.0037) * 0.45;
    const gazeY = face.gazeY + Math.cos(time * 0.0029) * 0.35;
    const tilt = Math.sin(params.browAngle * Math.PI / 180) * side;
    ctx.save();
    ctx.translate(side * 56, -20);

    // The brow follows expression and gaze, independently of the lid.
    ctx.save();
    ctx.translate(0, -h - 12 + face.headY * 0.23 + side * face.headX * 0.42 - params.mouthOpen * 0.22);
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.moveTo(-20, 2);
    ctx.quadraticCurveTo(0, -9 - params.mouthOpen * 0.3, 20, 2);
    ctx.strokeStyle = '#d1e6f8';
    ctx.lineWidth = 3.8 * this.lineScale;
    ctx.stroke();
    ctx.restore();

    const glow = ctx.createRadialGradient(0, 0, 20, 0, 0, w * 1.9);
    glow.addColorStop(0, 'rgba(87,196,255,0.15)');
    glow.addColorStop(0.65, 'rgba(87,196,255,0.035)');
    glow.addColorStop(1, 'rgba(87,196,255,0)');
    ctx.globalAlpha = openness;
    disc(ctx, 0, 0, w * 1.9, glow);
    ctx.globalAlpha = 1;

    // Both lids meet on the same curve. The iris stays round behind them.
    const closed = 1 - openness;
    const corner = closed * 4;
    const middle = closed * 12 + gazeY * 0.22 * openness;
    const top = middle - h * openness;
    const bottom = middle + (h - Math.max(0, params.mouthCurve) * 0.32) * openness;
    const rx = w * (1 - 0.16 * closed);
    const control = rx * (1 - 0.53 * closed);
    const upper = (4 * top - corner) / 3;
    const lower = (4 * bottom - corner) / 3;
    const slant = tilt * 35 * openness;
    const lid = new Path2D();
    lid.moveTo(-rx, corner);
    lid.bezierCurveTo(-control, upper - slant, control, upper + slant, rx, corner);
    lid.bezierCurveTo(control, lower, -control, lower, -rx, corner);
    lid.closePath();
    if (openness > 0) {
      ctx.save();
      ctx.clip(lid);
      const white = ctx.createRadialGradient(0, h * 0.14, 8, 0, 0, Math.max(w, h) * 1.12);
      white.addColorStop(0, '#ffffff');
      white.addColorStop(0.66, '#f4faff');
      white.addColorStop(1, '#aec8e2');
      ctx.fillStyle = white;
      ctx.fillRect(-w, -h - 8, w * 2, h * 2 + 16);
      this.pupil(face, gazeX - side * 1.6, gazeY - Math.max(0, params.mouthCurve) * 0.16);

      const shadow = ctx.createLinearGradient(0, top, 0, top + h * 0.7);
      shadow.addColorStop(0, 'rgba(13,36,68,0.36)');
      shadow.addColorStop(1, 'rgba(13,36,68,0)');
      ctx.fillStyle = shadow;
      ctx.fillRect(-w, -h - 8, w * 2, h * 2 + 16);
      ctx.restore();
    }
    ctx.strokeStyle = '#deefff';
    ctx.lineWidth = 1.2 + closed * 2.8;
    ctx.stroke(lid);
    ctx.restore();
  }

  private pupil(face: FaceMotion, x: number, y: number): void {
    const { ctx } = this;
    const { pupilSize, eyeWidth } = face.params;
    const r = 18 + eyeWidth * 0.22 + (pupilSize - 12) * 0.65;
    const pupil = pupilSize * 1.28 + 0.42 * Math.sin(face.time * 0.0022);
    ctx.save();
    ctx.translate(x, y);
    ctx.drawImage(this.iris, -r, -r, 2 * r, 2 * r);
    disc(ctx, 0, 0, pupil + 1, 'rgba(2,20,45,0.65)');
    disc(ctx, 0, 0, pupil, '#030c1d');

    // The corneal reflections move less than the pupil as the eyeball turns.
    ctx.translate(-x * 0.24, -y * 0.24);
    const gloss = ctx.createLinearGradient(0, -r, 0, 0);
    gloss.addColorStop(0, 'rgba(207,239,255,0.42)');
    gloss.addColorStop(1, 'rgba(156,214,255,0)');
    ctx.fillStyle = gloss;
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.39, r * 0.77, r * 0.51, 0, 0, TAU);
    ctx.fill();
    disc(ctx, -r * 0.36, -r * 0.4, r * 0.19, '#ffffff');
    disc(ctx, -r * 0.08, -r * 0.58, r * 0.075, '#e1faff');
    disc(ctx, r * 0.43, r * 0.42, r * 0.09, 'rgba(192,249,255,0.78)');
    ctx.restore();
  }

  private mouth(face: FaceMotion): void {
    const { ctx } = this;
    const { mouthCurve, mouthOpen } = face.params;
    const phase = face.time * 0.018;
    const syllable = 0.5 + 0.32 * Math.sin(phase) + 0.18 * Math.sin(phase * 2.3);
    const speech = face.speech;
    const opening = mouthOpen * (1 - speech) + speech * (3 + 21 * syllable);
    const smile = Math.max(0, mouthCurve);
    const width = (34 - mouthOpen + smile * 0.5) * (1 - speech) + (26 - syllable * 7) * speech;
    const curve = (4 + mouthCurve * 0.85) * (1 - speech * 0.55);
    const control = width * Math.min(1, 0.36 + opening * 0.035);
    const upper = curve - opening * 0.9;
    const lower = curve + opening * 0.85;
    ctx.save();
    ctx.translate(0, 44);
    const lips = new Path2D();
    lips.moveTo(-width, 0);
    lips.bezierCurveTo(-control, upper, control, upper, width, 0);
    lips.bezierCurveTo(control, lower, -control, lower, -width, 0);
    lips.closePath();
    ctx.fillStyle = '#081325';
    ctx.fill(lips);
    ctx.save();
    ctx.clip(lips);
    ctx.fillStyle = '#e57389';
    ctx.beginPath();
    ctx.ellipse(0, lower * 0.75, width * 0.74, opening * 0.46, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.lineWidth = 3.6 * this.lineScale;
    ctx.strokeStyle = '#e5f4ff';
    ctx.stroke(lips);
    ctx.restore();
  }
}
