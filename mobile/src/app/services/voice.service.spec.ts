import { PiperService } from './piper.service';
import { VoiceService } from './voice.service';
import { SupertonicService } from './supertonic.service';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { Preferences } from '@capacitor/preferences';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => resolve = r);
  return {promise, resolve};
}

describe('VoiceService offline speech lifecycle', () => {
  let service: VoiceService;
  let piper: jasmine.SpyObj<PiperService>;
  let supertonic: jasmine.SpyObj<SupertonicService>;
  let source: any;
  let context: any;
  let speaking: boolean;
  let preparing: boolean;
  let playing: boolean;
  beforeEach(async () => {
    supertonic = jasmine.createSpyObj('SupertonicService', ['synthesize', 'cancelSynthesis']);
    source = {connect: jasmine.createSpy(), disconnect: jasmine.createSpy(), start: jasmine.createSpy(), stop: jasmine.createSpy(), onended: null};
    context = {resume: () => Promise.resolve(), createBuffer: () => ({copyToChannel: jasmine.createSpy()}), createBufferSource: jasmine.createSpy().and.returnValue(source), destination: {}};
    spyOn(window, 'AudioContext').and.returnValue(context);
    spyOn(window.speechSynthesis, 'cancel');
    spyOn(window.speechSynthesis, 'speak').and.callFake(utterance => {utterance.dispatchEvent(new Event('end'));});
    await TextToSpeech.stop();
    await Preferences.set({key: 'ttsEngine', value: 'supertonic'});
    await Preferences.set({key: 'ttsVoice', value: 'F3'});
    piper = jasmine.createSpyObj('PiperService', ['synthesize', 'cancelSynthesis']);
    service = new VoiceService(supertonic, piper);
    service.isSpeaking$.subscribe(value => speaking = value);
    service.isPreparing$.subscribe(value => preparing = value);
    service.isPlaying$.subscribe(value => playing = value);
  });
  afterEach(async () => {
    await Preferences.remove({key: 'ttsEngine'});
    await Preferences.remove({key: 'ttsVoice'});
    await Preferences.remove({key: 'piperVoice.ru'});
    await Preferences.remove({key: 'piperVoice.en'});
  });
  it('uses both saved Piper voices in order without ending the reply between phrases', async () => {
    await Preferences.set({key: 'ttsEngine', value: 'piper'});
    await Preferences.set({key: 'piperVoice.ru', value: 'ru_RU-denis'});
    await Preferences.set({key: 'piperVoice.en', value: 'en_US-ryan'});
    piper.synthesize.and.resolveTo({audio: new Float32Array(20), sampleRate: 22050});
    const states: boolean[] = [];
    service.isSpeaking$.subscribe(value => states.push(value));
    source.start.and.callFake(() => queueMicrotask(() => source.onended()));
    await service.speakBilingual('**Повтори:** «*Good morning!*» **Молодец!**', 'ru-RU');
    expect(piper.synthesize.calls.allArgs()).toEqual([
      ['Повтори:', 'ru-RU', 'ru_RU-denis'],
      ['«Good morning!»', 'en-US', 'en_US-ryan'],
      ['Молодец!', 'ru-RU', 'ru_RU-denis'],
    ]);
    expect(states).toEqual([false, true, false]);
    expect(source.start).toHaveBeenCalledTimes(3);
    expect(service.recentPlayback?.text).toBe('Молодец!');
  });
  it('switches Supertonic pronunciation and cancels all remaining phrases on stop', async () => {
    supertonic.synthesize.and.resolveTo({audio: new Float32Array(20), sampleRate: 44100});
    const done = service.speakBilingual('Hello! Привет! Hello!', 'ru-RU');
    await new Promise(r => setTimeout(r));
    expect(supertonic.synthesize).toHaveBeenCalledOnceWith('Hello!', 'en-US', 'F3');
    source.onended();
    await new Promise(r => setTimeout(r));
    expect(service.recentPlayback?.text).toBe('Привет!');
    expect(supertonic.synthesize).toHaveBeenCalledWith('Привет!', 'ru-RU', 'F3');
    await service.stopSpeaking();
    await done;
    expect(supertonic.synthesize).toHaveBeenCalledTimes(2);
    expect(speaking).toBeFalse();
    expect(playing).toBeFalse();
    expect(preparing).toBeFalse();
  });
  it('discards queued lesson phrases when a new reply takes over', async () => {
    await Preferences.set({key: 'ttsEngine', value: 'system'});
    const speak = window.speechSynthesis.speak as jasmine.Spy;
    speak.and.stub();
    const first = service.speakBilingual('Повтори: Hello!', 'ru-RU');
    await new Promise(r => setTimeout(r));
    const second = service.speakBilingual('Новая фраза.', 'en-US');
    await first;
    await new Promise(r => setTimeout(r));
    expect(speak.calls.allArgs().map(([u]) => u.text)).toEqual(['Повтори:', 'Новая фраза.']);
    speak.calls.mostRecent().args[0].dispatchEvent(new Event('end'));
    await second;
    expect(speaking).toBeFalse();
  });
  it('switches system languages for lessons and keeps ordinary replies in the selected language', async () => {
    await Preferences.set({key: 'ttsEngine', value: 'system'});
    await service.speakBilingual('**Hello!** [Привет!](https://example.org)', 'en-US');
    await service.speak('*Hello!* **Привет!**', 'ru-RU');
    const calls = (window.speechSynthesis.speak as jasmine.Spy).calls.allArgs();
    expect(calls.map(([u]) => [u.text, u.lang])).toEqual([
      ['Hello!', 'en-US'], ['Привет!', 'ru-RU'], ['Hello! Привет!', 'ru-RU'],
    ]);
  });
  it('skips formatting-only replies and sends plain text to Supertonic', async () => {
    await service.speak('***\n---');
    await service.speakBilingual('** \\* **', 'ru-RU');
    expect(speaking).toBeFalse();
    expect(supertonic.synthesize).not.toHaveBeenCalled();
    expect(window.speechSynthesis.speak).not.toHaveBeenCalled();
    supertonic.synthesize.and.resolveTo(null);
    await service.speak('**Привет!** Скажи \\*да\\*.');
    expect(supertonic.synthesize).toHaveBeenCalledOnceWith('Привет! Скажи да.', 'ru-RU', 'F3');
  });
  it('uses the saved Piper voice per language and ignores incompatible preferences', async () => {
    await Preferences.set({key: 'ttsEngine', value: 'piper'});
    await Preferences.set({key: 'piperVoice.ru', value: 'ru_RU-denis'});
    await Preferences.set({key: 'piperVoice.en', value: 'ru_RU-denis'});
    piper.synthesize.and.resolveTo(null);
    await service.speak('Привет', 'ru-RU');
    await service.speak('Hello', 'en-US');
    await service.speak('Hello', 'en-US', 'piper', 'en_US-ryan');
    expect(piper.synthesize.calls.allArgs()).toEqual([
      ['Привет', 'ru-RU', 'ru_RU-denis'], ['Hello', 'en-US', 'en_US-amy'], ['Hello', 'en-US', 'en_US-ryan'],
    ]);
    expect(supertonic.synthesize).not.toHaveBeenCalled();
    expect(playing).toBeFalse();
    expect(speaking).toBeFalse();
  });
  it('plays Piper output and stops the source when requested', async () => {
    piper.synthesize.and.resolveTo({audio: new Float32Array(20), sampleRate: 22050});
    const done = service.speak('Привет', 'ru-RU', 'piper', 'ru_RU-irina');
    await new Promise(resolve => setTimeout(resolve));
    expect(playing).toBeTrue();
    await service.stopSpeaking();
    await done;
    expect(source.stop).toHaveBeenCalled();
    expect(playing).toBeFalse();
    expect(speaking).toBeFalse();
  });
  it('distinguishes preparation from audible playback for echo detection', async () => {
    const synthesis = deferred<{audio: Float32Array; sampleRate: number}>();
    supertonic.synthesize.and.returnValue(synthesis.promise);
    const done = service.speak('Привет', 'ru-RU');
    await new Promise(r => setTimeout(r));
    expect(speaking).toBeTrue();
    expect(preparing).toBeTrue();
    expect(playing).toBeFalse();
    expect(service.recentPlayback).toBeUndefined();
    expect(supertonic.synthesize).toHaveBeenCalledWith('Привет', 'ru-RU', 'F3');
    synthesis.resolve({audio: new Float32Array(20), sampleRate: 44100});
    await new Promise(r => setTimeout(r));
    expect(source.start).toHaveBeenCalled(); expect(speaking).toBeTrue();
    expect(preparing).toBeFalse();
    expect(playing).toBeTrue();
    expect(service.recentPlayback?.text).toBe('Привет');
    source.onended(); await done;
    expect(service.recentPlayback?.ended).toBeDefined();
    expect(playing).toBeFalse();
    expect(speaking).toBeFalse();
  });
  it('does not play a synthesis result that arrives after Stop', async () => {
    const synthesis = deferred<{audio: Float32Array; sampleRate: number}>();
    supertonic.synthesize.and.returnValue(synthesis.promise);
    const done = service.speak('Hello', 'en-US', 'supertonic', 'M2');
    await new Promise(r => setTimeout(r));
    await service.stopSpeaking();
    expect(preparing).toBeFalse();
    synthesis.resolve({audio: new Float32Array(20), sampleRate: 44100});
    await done;
    expect(source.start).not.toHaveBeenCalled(); expect(speaking).toBeFalse();
    expect(playing).toBeFalse();
  });
  it('clears the spinner when the model download is required', async () => {
    supertonic.synthesize.and.resolveTo(null);
    await service.speak('Hello', 'en-US', 'supertonic', 'M1');
    expect(preparing).toBeFalse(); expect(speaking).toBeFalse();
    expect(source.start).not.toHaveBeenCalled();
  });
  it('uses the system engine when explicitly selected for preview', async () => {
    await service.speak('Hello', 'en-US', 'system', 'M1');
    expect(window.speechSynthesis.speak).toHaveBeenCalled();
    const utterance = (window.speechSynthesis.speak as jasmine.Spy).calls.mostRecent().args[0];
    expect(utterance.text).toBe('Hello'); expect(utterance.lang).toBe('en-US');
    expect(supertonic.synthesize).not.toHaveBeenCalled(); expect(speaking).toBeFalse();
  });
  it('waits for browser speech to actually start before animating', async () => {
    (window.speechSynthesis.speak as jasmine.Spy).and.stub();
    const done = service.speak('Hello', 'en-US', 'system');
    await new Promise(r => setTimeout(r));
    const utterance = (window.speechSynthesis.speak as jasmine.Spy).calls.mostRecent().args[0];
    expect(speaking).toBeTrue(); expect(preparing).toBeTrue(); expect(playing).toBeFalse();
    utterance.dispatchEvent(new Event('start'));
    expect(playing).toBeTrue(); expect(preparing).toBeFalse();
    utterance.dispatchEvent(new Event('end')); await done;
    expect(playing).toBeFalse(); expect(speaking).toBeFalse();
  });
  it('does not animate while the audio context is waiting to resume', async () => {
    const resumed = deferred<void>();
    context.resume = () => resumed.promise;
    supertonic.synthesize.and.resolveTo({audio: new Float32Array(20), sampleRate: 44100});
    const done = service.speak('Hello');
    await new Promise(r => setTimeout(r));
    expect(playing).toBeFalse(); expect(source.start).not.toHaveBeenCalled();
    resumed.resolve(); await new Promise(r => setTimeout(r));
    expect(playing).toBeTrue();
    await service.stopSpeaking(); await done;
    expect(playing).toBeFalse();
  });
  it('ignores a delayed browser start event after cancellation', async () => {
    (window.speechSynthesis.speak as jasmine.Spy).and.stub();
    const done = service.speak('Hello', 'en-US', 'system');
    await new Promise(r => setTimeout(r));
    const utterance = (window.speechSynthesis.speak as jasmine.Spy).calls.mostRecent().args[0];
    await service.stopSpeaking(); await done;
    utterance.dispatchEvent(new Event('start'));
    expect(playing).toBeFalse(); expect(preparing).toBeFalse();
  });

});
