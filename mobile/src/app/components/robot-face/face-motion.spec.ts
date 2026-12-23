import { EmotionService } from '../../services/emotion.service';
import { FaceMotion } from './face-motion';

describe('FaceMotion', () => {
  const emotions = new EmotionService();
  const neutral = emotions.getPreset('neutral');
  let face: FaceMotion;

  beforeEach(() => {
    face = new FaceMotion(neutral, () => 0.5);
  });

  it('eases an interrupted expression from the current pose', () => {
    face.express('surprised', emotions.getPreset('surprised'));
    face.advance(16);
    expect(face.params.eyeHeight).toBeGreaterThan(40);
    expect(face.params.eyeHeight).toBeLessThan(41);
    face.advance(175);
    const pose = { ...face.params };
    face.express('happy', emotions.getPreset('happy'));
    face.advance(0);
    expect(face.params).toEqual(pose);
    face.advance(550);
    expect(face.params.eyeHeight).toBe(36);
    expect(face.params.pupilSize).toBe(14);
  });

  it('glances aside, lets the head follow and returns to eye contact', () => {
    face.advance(1650);
    face.advance(70);
    expect(face.gazeX).toBeGreaterThan(0);
    expect(face.gazeX).toBeLessThan(8);
    expect(face.headX).toBeLessThan(face.gazeX);
    face.advance(300);
    expect(face.gazeX).toBeCloseTo(8);
    face.advance(1180);
    expect(face.gazeX).toBeCloseTo(0);
  });

  it('uses the same gaze and expression timing at different frame rates', () => {
    const fast = new FaceMotion(neutral, () => 0.5);
    for (const motion of [face, fast]) {
      motion.express('thinking', emotions.getPreset('thinking'));
    }
    for (let frame = 0; frame < 60; frame++) {
      face.advance(1000 / 30);
      for (let i = 0; i < 4; i++) fast.advance(1000 / 120);
      expect(fast.gazeX).toBeCloseTo(face.gazeX, 5);
      expect(fast.gazeY).toBeCloseTo(face.gazeY, 5);
      expect(fast.params.eyeWidth).toBeCloseTo(face.params.eyeWidth, 5);
    }
  });

  it('closes the lids fully, then reopens more slowly without changing eye geometry', () => {
    face.advance(3740);
    const closing = face.openness;
    expect(closing).toBeGreaterThan(0);
    expect(closing).toBeLessThan(1);
    face.advance(60);
    expect(face.openness).toBe(0);
    face.advance(55);
    expect(face.openness).toBeLessThan(closing);
    face.advance(125);
    expect(face.openness).toBe(1);
    expect(face.params).toEqual(neutral);
  });

  it('blends speech in and out instead of switching mouth shapes on a single frame', () => {
    face.speaking = true;
    face.advance(16);
    expect(face.speech).toBeGreaterThan(0);
    expect(face.speech).toBeLessThan(0.5);
    face.advance(400);
    face.speaking = false;
    face.advance(16);
    expect(face.speech).toBeGreaterThan(0.5);
    face.advance(400);
    expect(face.speech).toBeCloseTo(0);
  });
});
