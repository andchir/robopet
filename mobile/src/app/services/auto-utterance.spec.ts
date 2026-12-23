import { fakeAsync, tick } from '@angular/core/testing';
import { AutoUtterance } from './auto-utterance';
import { SpeechStreamService } from './speech-stream.service';
import { VoiceService } from './voice.service';

describe('Auto interruptions', () => {
  let voice: {recentPlayback?: {text: string}};
  let stream: jasmine.SpyObj<SpeechStreamService>;
  let interrupt: jasmine.Spy;
  let active: boolean;
  let turn: AutoUtterance;

  beforeEach(() => {
    voice = {recentPlayback: {text: 'Сейчас я расскажу тебе о планетах и звёздах.'}};
    stream = jasmine.createSpyObj('SpeechStreamService', ['startSession', 'feedCumulative']);
    interrupt = jasmine.createSpy();
    active = true;
    turn = new AutoUtterance(voice as VoiceService, stream, interrupt, () => active);
  });

  it('ignores background sounds with no lexical result, including after a long delay', fakeAsync(() => {
    turn.onSpeechStart();
    tick(15000);
    for (const noise of ['', '  ', '...', '[шум]', '[noise]', 'э-э-э', 'ммм', 'uh', 'а', '!!!']) {
      turn.onPartial(noise);
      turn.onPartial(noise);
    }
    expect(turn.finish('...')).toBe('');
    expect(interrupt).not.toHaveBeenCalled();
    expect(stream.feedCumulative).not.toHaveBeenCalled();
  }));

  it('recognizes echo despite punctuation, skipped words and a slightly different ending', () => {
    turn.onSpeechStart();
    turn.onPartial('СЕЙЧАС расскажу теб');
    turn.onPartial('о планетах и звез');
    voice.recentPlayback = undefined;
    expect(turn.finish('О планетах и звёздам!')).toBe('');
    expect(interrupt).not.toHaveBeenCalled();
    expect(stream.feedCumulative).not.toHaveBeenCalled();
  });

  it('retains the thinking phrase when the bot begins another reply', () => {
    turn.onSpeechStart();
    voice.recentPlayback = {text: 'Наша солнечная система'};
    turn.onPartial('Сейчас я расскажу');
    turn.onPartial('Наша солнечная сист');
    expect(turn.finish('расскажу о планетах и звездах')).toBe('');
    expect(interrupt).not.toHaveBeenCalled();
  });

  it('removes echo around a spoken command in both the preview and the final text', () => {
    turn.onPartial('сейчас я расскажу стоп о планетах');
    expect(stream.feedCumulative).toHaveBeenCalledOnceWith('стоп');
    expect(turn.finish('Сейчас я расскажу Стоп о планетах и звёздах')).toBe('Стоп');
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('confirms a word while preserving punctuation and the rest of the question', () => {
    turn.onPartial('Как');
    expect(interrupt).not.toHaveBeenCalled();
    turn.onPartial('Как наз');
    expect(interrupt).toHaveBeenCalledTimes(1);
    expect(turn.finish('Как называется эта планета?')).toBe('Как называется эта планета?');
    expect(interrupt).toHaveBeenCalledTimes(1);
  });

  it('does not interrupt for a command the bot itself just said', () => {
    voice.recentPlayback = {text: 'You can say “stop” to interrupt.'};
    turn.onPartial('Stop');
    expect(turn.finish('stop')).toBe('');
    expect(interrupt).not.toHaveBeenCalled();
  });

  it('discards late words when capture has been cancelled', () => {
    turn.onSpeechStart();
    active = false;
    turn.onPartial('Стоп');
    expect(turn.finish('Подожди')).toBe('');
    expect(interrupt).not.toHaveBeenCalled();
    expect(stream.feedCumulative).not.toHaveBeenCalled();
  });
});
