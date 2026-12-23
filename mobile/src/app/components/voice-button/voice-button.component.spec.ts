import { CommonModule } from '@angular/common';
import { NO_ERRORS_SCHEMA, Pipe } from '@angular/core';
import { fakeAsync, flushMicrotasks, TestBed, tick } from '@angular/core/testing';
import { VoiceService } from '../../services/voice.service';
import { ChatService } from '../../services/chat.service';
import { GigaAmService } from '../../services/gigaam.service';
import { NativeSpeechService } from '../../services/native-speech.service';
import { CapacitorSpeechService } from '../../services/capacitor-speech.service';
import { VadService } from '../../services/vad.service';
import { SpeechStreamService } from '../../services/speech-stream.service';
import { BehaviorSubject, Subject, of } from 'rxjs';
import { VoiceButtonComponent } from './voice-button.component';

@Pipe({name: 'transloco', standalone: false})
class TranslationStub { transform(value: string): string { return value; } }

describe('Voice button and auto conversation', () => {
  let component: VoiceButtonComponent;
  let voice: any, chat: any, gigaam: any, vad: any;
  let capacitor: CapacitorSpeechService;
  let speaking: BehaviorSubject<boolean>, speechEnd: Subject<void>, speechStart: Subject<void>;
  let preview: Subject<AudioBuffer>;
  let stream: jasmine.SpyObj<SpeechStreamService>;
  const flush = async () => { for (let i=0;i<30;i++) await Promise.resolve(); };
  beforeEach(() => {
    preview = new Subject();
    speaking = new BehaviorSubject(false); speechEnd = new Subject(); speechStart = new Subject();
    voice = {
      isSpeaking$: speaking, isPlaying$: speaking, isPreparing$: of(false), isRecording$: of(false),
      requestPermission: jasmine.createSpy().and.resolveTo(true),
      startRecording: jasmine.createSpy().and.resolveTo(), stopRecording: jasmine.createSpy().and.resolveTo('audio'),
      startRecordingFromStream: jasmine.createSpy(), stopRecordingFromStream: jasmine.createSpy().and.resolveTo('audio'),
      cancelStreamRecording: jasmine.createSpy(), stopSpeaking: jasmine.createSpy().and.resolveTo(),
    };
    chat = {getRole: () => 'standard', getSttMode: () => 'gigaam', getLanguage: () => 'ru', getSttLanguage: () => 'ru',
      processMessage: jasmine.createSpy(), notifyInterrupted: jasmine.createSpy()};
    gigaam = {isLoading$: of(false),isTranscribing$: of(false),isBusy$: of(false),initialize:jasmine.createSpy().and.resolveTo(),transcribePreview:jasmine.createSpy().and.resolveTo(''),transcribe:jasmine.createSpy().and.resolveTo('Привет')};
    vad = {start:jasmine.createSpy().and.resolveTo(),stop:jasmine.createSpy(),reset:jasmine.createSpy(),getStream:()=>({}),onSpeechEnd$:speechEnd,onSpeechStart$:speechStart,onSpeechPreview$:preview};
    stream = jasmine.createSpyObj<SpeechStreamService>('stream', ['startSession', 'feedCumulative']);
    const native = new NativeSpeechService(stream);
    capacitor = new CapacitorSpeechService(stream);
    component = new VoiceButtonComponent(voice,chat,gigaam,native,capacitor,vad,stream);
    (component as any).permissionGranted = true;
    speaking.subscribe(value => (component as any).currentlySpeaking = value);
  });

  function startAuto(): void {
    component.autoMode = true;
    void component.onAutoModeChange();
    flushMicrotasks();
  }

  it('uses the multilingual model for manual and Auto lessons, including previews', async () => {
    chat.getSttLanguage = () => 'multilingual';
    gigaam.transcribe.and.resolveTo('как сказать good morning');
    await component.onPress();
    await component.onRelease();
    expect(chat.processMessage).toHaveBeenCalledOnceWith('как сказать good morning');
    component.autoMode = true;
    await component.onAutoModeChange();
    const sample = {} as AudioBuffer;
    speaking.next(true);
    preview.next(sample);
    await flush();
    expect(gigaam.transcribePreview).toHaveBeenCalledOnceWith(sample, 'multilingual');
    speaking.next(false);
    gigaam.transcribe.and.resolveTo('good morning');
    speechEnd.next();
    await flush();
    expect(chat.processMessage.calls.allArgs()).toEqual([['как сказать good morning'], ['good morning']]);
    expect(gigaam.initialize.calls.allArgs()).toEqual([['multilingual'], ['multilingual']]);
    expect(gigaam.transcribe.calls.allArgs()).toEqual([['audio', 'multilingual'], ['audio', 'multilingual']]);
    component.stopCapture();
  });

  describe('Android SpeechRecognizer via Capacitor', () => {
    let plugin: any;
    let speech: (event: {session: number; text?: string}) => void;
    beforeEach(() => {
      chat.getSttMode = () => 'capacitor';
      plugin = {
        addListener: jasmine.createSpy().and.callFake(async (_: string, handler: typeof speech) => {
          speech = handler;
          return {remove: async () => {}};
        }),
        available: jasmine.createSpy().and.resolveTo({available: true}),
        start: jasmine.createSpy().and.returnValue(new Promise(() => {})),
        stop: jasmine.createSpy().and.returnValue(new Promise(() => {})),
      };
      (capacitor as any).recognition = plugin;
      (capacitor as any).android = plugin;
    });
    afterEach(() => component.ngOnDestroy());

    it('uses the selected lesson language for a whole hold without changing other roles', async () => {
      expect(component.showLessonLanguage).toBeFalse();
      chat.getRole = () => 'englishTeacher';
      expect(component.showLessonLanguage).toBeTrue();
      expect(component.inputLanguage).toBe('ru');
      await component.selectLanguage('en');
      plugin.start.and.resolveTo({matches: ['hello']});
      await component.onPress();
      await component.selectLanguage('ru');
      expect(component.inputLanguage).toBe('en');
      await component.onRelease();
      expect(plugin.start).toHaveBeenCalledOnceWith({language: 'en-US', session: 1});
      expect(chat.processMessage).toHaveBeenCalledOnceWith('hello');
      expect(chat.getLanguage()).toBe('ru');
      chat.getRole = () => 'standard';
      expect(component.inputLanguage).toBe('ru');
      expect(gigaam.initialize).not.toHaveBeenCalled();
    });

    it('restarts Auto in the new language and ignores stale recognition', fakeAsync(() => {
      chat.getRole = () => 'englishTeacher';
      let finish!: (value: {matches: string[]}) => void;
      plugin.start.and.callFake(() => new Promise(resolve => finish = resolve));
      startAuto();
      const old = finish;
      void component.selectLanguage('en');
      flushMicrotasks();
      expect(plugin.start.calls.allArgs()).toEqual([
        [{language: 'ru-RU', session: 1}], [{language: 'en-US', session: 2}],
      ]);
      old({matches: ['старая фраза']});
      speech({session: 1, text: 'старая фраза'});
      finish({matches: ['new phrase']});
      tick(200);
      expect(chat.processMessage).toHaveBeenCalledOnceWith('new phrase');
      expect(plugin.start.calls.mostRecent().args[0].language).toBe('en-US');
      expect(component.autoMode).toBeTrue();
      expect(gigaam.initialize).not.toHaveBeenCalled();
      component.stopCapture();
      flushMicrotasks();
    }));

    it('restarts on timeout or no match and retries a busy microphone once', fakeAsync(() => {
      plugin.start.and.resolveTo({});
      startAuto();
      expect(vad.start).not.toHaveBeenCalled();
      expect(plugin.start).toHaveBeenCalledOnceWith({
        language: 'ru-RU', session: 1,
      });
      plugin.start.and.resolveTo({matches: []});
      tick(200);
      plugin.start.and.rejectWith(Object.assign(new Error('RecognitionService busy'), {code: 'CAPTURE_BUSY'}));
      tick(200);
      expect(plugin.start).toHaveBeenCalledTimes(3);
      expect(component.voiceError).toBe('');
      tick(500);
      expect(plugin.start).toHaveBeenCalledTimes(4);
      expect(component.voiceError).toContain('RecognitionService busy');
      expect(component.autoMode).toBeFalse();
      expect(chat.processMessage).not.toHaveBeenCalled();
    }));

    it('keeps listening during TTS and discards late results after stop', fakeAsync(() => {
      let finish!: (value: {matches: string[]}) => void;
      plugin.start.and.callFake(() => new Promise(resolve => finish = resolve));
      chat.processMessage.and.callFake(() => speaking.next(true));
      startAuto();
      speechEnd.next(); tick(1000);
      expect(plugin.stop).not.toHaveBeenCalled();
      finish({matches: ['Привет']}); tick(1000);
      expect(chat.processMessage).toHaveBeenCalledOnceWith('Привет');
      expect(speaking.value).toBeTrue();
      expect(stream.startSession).not.toHaveBeenCalled();
      expect(plugin.start).toHaveBeenCalledTimes(2);
      const late = finish;
      component.stopCapture(); startAuto();
      expect(plugin.stop).toHaveBeenCalledTimes(1);
      expect(plugin.start).toHaveBeenCalledTimes(3);
      late({matches: ['Поздний результат']}); tick(1000);
      expect(chat.processMessage).toHaveBeenCalledTimes(1);
      finish({matches: ['Вторая фраза']}); flushMicrotasks();
      expect(chat.processMessage.calls.allArgs()).toEqual([['Привет'], ['Вторая фраза']]);
    }));

    it('interrupts only after recognizing a word and sends only the corrected Android final', fakeAsync(() => {
      let finish!: (value: {matches: string[]}) => void;
      plugin.start.and.callFake(() => new Promise(resolve => finish = resolve));
      startAuto();
      speaking.next(true);
      voice.recentPlayback = {text: 'Сейчас расскажу о планетах', started: Date.now()};
      tick(800);
      speech({session: 1});
      speech({session: 1, text: 'Подож'});
      tick(1500);
      expect(voice.stopSpeaking).not.toHaveBeenCalled();
      expect(chat.notifyInterrupted).not.toHaveBeenCalled();
      speech({session: 1, text: 'Подожди'});
      expect(voice.stopSpeaking).toHaveBeenCalledTimes(1);
      expect(chat.notifyInterrupted).toHaveBeenCalledTimes(1);
      speaking.next(false);
      expect(stream.feedCumulative).toHaveBeenCalledWith('Подожди');
      expect(chat.processMessage).not.toHaveBeenCalled();
      finish({matches: ['Подожди']}); tick(200);
      expect(chat.processMessage).toHaveBeenCalledOnceWith('Подожди');
      expect(stream.feedCumulative.calls.mostRecent().args).toEqual(['Подожди']);
      expect(plugin.start).toHaveBeenCalledTimes(2);
      speech({session: 1, text: 'Поздно'});
      expect(stream.feedCumulative).toHaveBeenCalledTimes(2);
      expect(voice.stopSpeaking).toHaveBeenCalledTimes(1);
      expect(plugin.stop).not.toHaveBeenCalled();
    }));

    it('filters a loudspeaker echo and accepts different speech without a start event', fakeAsync(() => {
      let finish!: (value: {matches: string[]}) => void;
      plugin.start.and.callFake(() => new Promise(resolve => finish = resolve));
      speaking.next(true);
      voice.recentPlayback = {text: 'Сейчас расскажу о планетах!', started: Date.now()};
      startAuto();
      speech({session: 1});
      speech({session: 1, text: 'сейчас рас'});
      finish({matches: ['Сейчас расскажу']}); tick(200);
      expect(voice.stopSpeaking).not.toHaveBeenCalled();
      expect(stream.feedCumulative).not.toHaveBeenCalled();
      expect(chat.processMessage).not.toHaveBeenCalled();
      speech({session: 2, text: 'Стоп'});
      expect(voice.stopSpeaking).toHaveBeenCalledTimes(1);
      finish({matches: ['Стоп']}); tick(200);
      expect(chat.processMessage).toHaveBeenCalledOnceWith('Стоп');
    }));

    it('never stops Android playback on sound alone, even after long delays and retries', fakeAsync(() => {
      let finish!: (value: {matches: string[]}) => void;
      plugin.start.and.callFake(() => new Promise(resolve => finish = resolve));
      startAuto();
      speaking.next(true);
      voice.recentPlayback = {text: 'Сейчас расскажу о планетах', started: Date.now()};
      speech({session: 1});
      tick(2000);
      speech({session: 1});
      speech({session: 1, text: '...'});
      finish({matches: []}); tick(200);
      speech({session: 2});
      tick(5000);
      expect(voice.stopSpeaking).not.toHaveBeenCalled();
      expect(chat.notifyInterrupted).not.toHaveBeenCalled();
      expect(chat.processMessage).not.toHaveBeenCalled();
      expect(stream.feedCumulative).not.toHaveBeenCalled();
      finish({matches: ['Нет']}); tick(200);
      expect(voice.stopSpeaking).toHaveBeenCalledTimes(1);
      expect(chat.processMessage).toHaveBeenCalledOnceWith('Нет');
    }));

    it('does not open the microphone after cancellation during the availability check', fakeAsync(() => {
      let ready!: () => void;
      plugin.available.and.returnValue(new Promise(resolve => ready = () => resolve({available: true})));
      startAuto();
      component.stopCapture(); ready(); flushMicrotasks();
      expect(plugin.start).not.toHaveBeenCalled();
      expect(vad.start).not.toHaveBeenCalled();
    }));

    it('does not retry unrelated recognition errors', fakeAsync(() => {
      plugin.start.and.rejectWith(new Error('Network error'));
      startAuto(); tick(2000);
      expect(component.voiceError).toContain('Network error');
      expect(component.autoMode).toBeFalse();
      expect(plugin.start).toHaveBeenCalledTimes(1);
    }));
  });

  describe('Google Speech on Android', () => {
    let original: PropertyDescriptor | undefined;
    let sessions: any[];
    beforeEach(() => {
      chat.getSttMode = () => 'native';
      sessions = [];
      original = Object.getOwnPropertyDescriptor(window, 'SpeechRecognition');
      Object.defineProperty(window, 'SpeechRecognition', {configurable: true, value: class {
        start() { sessions.push(this); }
        stop = jasmine.createSpy();
      }});
    });
    afterEach(() => {
      component.ngOnDestroy();
      if (original) Object.defineProperty(window, 'SpeechRecognition', original);
      else Reflect.deleteProperty(window, 'SpeechRecognition');
    });
    function finish(session: any, transcript: string): void {
      session.onresult({resultIndex: 0, results: [{0: {transcript}, isFinal: true}]});
      session.onend();
      flushMicrotasks();
    }
    it('uses RU/EN for Web Speech lessons in both manual and Auto mode', fakeAsync(() => {
      chat.getRole = () => 'englishTeacher';
      void component.selectLanguage('en');
      void component.onPress();
      flushMicrotasks();
      expect(sessions[0].lang).toBe('en-US');
      void component.onRelease();
      flushMicrotasks();
      finish(sessions[0], 'hello');
      expect(chat.processMessage).toHaveBeenCalledOnceWith('hello');
      startAuto();
      expect(sessions[1].lang).toBe('en-US');
      void component.selectLanguage('ru');
      finish(sessions[1], 'stale');
      expect(sessions[2].lang).toBe('ru-RU');
      finish(sessions[2], 'привет');
      expect(chat.processMessage.calls.allArgs()).toEqual([['hello'], ['привет']]);
      expect(gigaam.initialize).not.toHaveBeenCalled();
      component.stopCapture();
      tick(200);
    }));

    it('uses one microphone and keeps listening during TTS', fakeAsync(() => {
      chat.processMessage.and.callFake(() => speaking.next(true));
      startAuto();
      expect(vad.start).not.toHaveBeenCalled();
      expect(sessions[0].continuous).toBeFalse();
      expect(sessions[0].lang).toBe('ru-RU');
      finish(sessions[0], 'Привет');
      expect(chat.processMessage).toHaveBeenCalledOnceWith('Привет');
      tick(1000);
      expect(sessions.length).toBe(2);
      speaking.next(false); speaking.next(false); flushMicrotasks();
      expect(sessions.length).toBe(2);
      component.stopCapture();
      expect(sessions[1].stop).toHaveBeenCalledOnceWith();
      finish(sessions[1], 'Поздний результат');
      tick(1000);
      expect(chat.processMessage).toHaveBeenCalledTimes(1);
      expect(sessions.length).toBe(2);
    }));
    it('restarts on silence only after onend, and cancels pending restarts', fakeAsync(() => {
      startAuto();
      sessions[0].onerror({error: 'no-speech'});
      tick(1000);
      expect(sessions.length).toBe(1);
      sessions[0].onend(); tick(200);
      expect(sessions.length).toBe(2);
      sessions[1].onend(); flushMicrotasks();
      component.stopCapture(); tick(1000);
      expect(sessions.length).toBe(2);
      expect(chat.processMessage).not.toHaveBeenCalled();
    }));
    it('retries a busy microphone once and releases Auto on persistent failure', fakeAsync(() => {
      startAuto();
      sessions[0].onerror({error: 'audio-capture'});
      tick(600);
      expect(sessions.length).toBe(1);
      sessions[0].onend(); flushMicrotasks();
      expect(sessions.length).toBe(2);
      expect(component.voiceError).toBe('');
      sessions[1].onerror({error: 'audio-capture'});
      sessions[1].onend(); tick(1500);
      expect(component.autoMode).toBeFalse();
      expect(component.voiceError).toContain('audio-capture');
      expect(sessions.length).toBe(2);
    }));
    it('recovers from a capture error and interrupts TTS without losing the utterance', fakeAsync(() => {
      startAuto();
      sessions[0].onerror({error: 'audio-capture'});
      sessions[0].onend(); tick(500);
      finish(sessions[1], 'Привет');
      tick(200);
      expect(component.voiceError).toBe('');
      expect(sessions.length).toBe(3);
      speaking.next(true);
      expect(sessions[2].stop).not.toHaveBeenCalled();
      voice.recentPlayback = {text: 'Доброе утро', started: Date.now()};
      sessions[2].onspeechstart();
      tick(1000);
      sessions[2].onresult({resultIndex: 0, results: [{0: {transcript: 'доброе ут'}, isFinal: false}]});
      expect(voice.stopSpeaking).not.toHaveBeenCalled();
      sessions[2].onresult({resultIndex: 0, results: [{0: {transcript: 'Доброе утро расскажи пр'}, isFinal: false}]});
      expect(voice.stopSpeaking).toHaveBeenCalledTimes(1);
      speaking.next(false);
      finish(sessions[2], 'Доброе утро расскажи про море');
      tick(200);
      expect(sessions.length).toBe(4);
      expect(chat.processMessage.calls.allArgs()).toEqual([['Привет'], ['расскажи про море']]);
    }));
    it('recovers when Web Speech omits onend and ignores callbacks from the expired take', fakeAsync(() => {
      startAuto();
      const expired = sessions[0];
      expired.onresult({resultIndex: 0, results: [{0: {transcript: 'Что та'}, isFinal: false}]});
      expired.onspeechend();
      tick(5200);
      expect(sessions.length).toBe(2);
      finish(expired, 'Поздний ответ');
      expect(chat.processMessage).not.toHaveBeenCalled();
      finish(sessions[1], 'Новый вопрос');
      expect(chat.processMessage).toHaveBeenCalledOnceWith('Новый вопрос');
      component.stopCapture();
      tick(200);
    }));
    it('retains continuous recognition for push-to-talk', fakeAsync(() => {
      void component.onPress(); flushMicrotasks();
      expect(sessions[0].continuous).toBeTrue();
      void component.onRelease(); flushMicrotasks();
      expect(sessions[0].stop).toHaveBeenCalledOnceWith();
      finish(sessions[0], 'Вопрос');
      expect(chat.processMessage).toHaveBeenCalledOnceWith('Вопрос');
    }));
  });
  it('release while the microphone opens discards the take without answering', async () => {
    let finish!: () => void;
    voice.startRecording.and.returnValue(new Promise<void>(resolve=>finish=resolve));
    const start=component.onPress(); await flush();
    const end=component.onRelease(); const duplicate=component.onRelease();
    expect(voice.stopRecording).not.toHaveBeenCalled();
    finish(); await Promise.all([start,end,duplicate]);
    expect(voice.startRecording).toHaveBeenCalledTimes(1);
    expect(voice.stopRecording).toHaveBeenCalledTimes(1);
    expect(gigaam.transcribe).not.toHaveBeenCalled();
    expect(chat.processMessage).not.toHaveBeenCalled();
  });
  it('auto pause answers once and restarts listening', async () => {
    component.autoMode=true; await component.onAutoModeChange();
    speechEnd.next(); speechEnd.next(); await flush();
    expect(chat.processMessage).toHaveBeenCalledOnceWith('Привет');
    expect(voice.startRecordingFromStream).toHaveBeenCalledTimes(2);
    component.autoMode=false; await component.onAutoModeChange();
    expect(voice.cancelStreamRecording).toHaveBeenCalled();
  });
  it('waits for GigaAM words and rejects noise and delayed speaker echo', async () => {
    speaking.next(true);
    voice.recentPlayback = {text: 'Доброе утро', started: Date.now()};
    component.autoMode = true; await component.onAutoModeChange();
    for (const text of ['', '...', 'Доброе утро']) {
      speechStart.next();
      expect(voice.stopSpeaking).not.toHaveBeenCalled();
      if (text === 'Доброе утро') voice.recentPlayback = undefined;
      gigaam.transcribe.and.resolveTo(text);
      speechEnd.next(); await flush();
    }
    expect(voice.stopSpeaking).not.toHaveBeenCalled();
    expect(chat.notifyInterrupted).not.toHaveBeenCalled();
    expect(chat.processMessage).not.toHaveBeenCalled();
    expect(stream.feedCumulative).not.toHaveBeenCalled();
    speechStart.next();
    expect(voice.stopSpeaking).not.toHaveBeenCalled();
    gigaam.transcribe.and.resolveTo('Другой вопрос');
    speechEnd.next(); await flush();
    expect(voice.stopSpeaking).toHaveBeenCalledTimes(1);
    expect(chat.processMessage).toHaveBeenCalledOnceWith('Другой вопрос');
    expect(voice.startRecordingFromStream).toHaveBeenCalledTimes(5);
    component.ngOnDestroy();
  });
  it('checks GigaAM previews during a reply without cutting the final recording', async () => {
    component.autoMode = true; await component.onAutoModeChange();
    const sample = new AudioBuffer({length: 12000, sampleRate: 16000});
    preview.next(sample);
    expect(gigaam.transcribePreview).not.toHaveBeenCalled();
    speaking.next(true);
    voice.recentPlayback = {text: 'Сейчас расскажу о планетах'};
    speechStart.next();
    gigaam.transcribePreview.and.resolveTo('сейчас расскажу');
    preview.next(sample); preview.next(sample); await flush();
    expect(gigaam.transcribePreview).toHaveBeenCalledOnceWith(sample, 'ru');
    expect(voice.stopSpeaking).not.toHaveBeenCalled();
    gigaam.transcribePreview.and.resolveTo('Стоп');
    preview.next(sample); await flush();
    expect(voice.stopSpeaking).toHaveBeenCalledTimes(1);
    expect(voice.stopRecordingFromStream).not.toHaveBeenCalled();
    expect(chat.processMessage).not.toHaveBeenCalled();
    speaking.next(false);
    gigaam.transcribe.and.resolveTo('Стоп, ещё раз');
    speechEnd.next(); await flush();
    expect(chat.processMessage).toHaveBeenCalledOnceWith('Стоп, ещё раз');
    expect(voice.stopSpeaking).toHaveBeenCalledTimes(1);
    component.ngOnDestroy();
  });

  it('ignores a GigaAM preview that completes in a different turn', async () => {
    let finish!: (value: string) => void;
    gigaam.transcribePreview.and.returnValue(new Promise<string>(resolve => finish = resolve));
    gigaam.transcribe.and.resolveTo('');
    speaking.next(true);
    component.autoMode = true; await component.onAutoModeChange();
    speechStart.next(); preview.next(new AudioBuffer({length: 12000, sampleRate: 16000}));
    speechEnd.next(); await flush();
    finish('Стоп'); await flush();
    expect(voice.stopSpeaking).not.toHaveBeenCalled();
    expect(chat.processMessage).not.toHaveBeenCalled();
    component.ngOnDestroy();
  });
  it('turning Auto off during recognition discards stale text', async () => {
    let finish!: (text:string)=>void;
    gigaam.transcribe.and.returnValue(new Promise<string>(resolve=>finish=resolve));
    component.autoMode=true; await component.onAutoModeChange(); speechEnd.next(); await flush();
    component.autoMode=false; await component.onAutoModeChange();
    finish('stale'); await flush(); expect(chat.processMessage).not.toHaveBeenCalled();
  });
  it('missing model leaves Auto off and does not capture audio', async () => {
    gigaam.initialize.and.rejectWith(new Error('MODEL_MISSING'));
    component.autoMode=true; await component.onAutoModeChange();
    expect(component.autoMode).toBeFalse(); expect(vad.start).not.toHaveBeenCalled();
    await component.onPress(); await component.onRelease();
    expect(voice.startRecording).not.toHaveBeenCalled(); expect(gigaam.transcribe).not.toHaveBeenCalled();
  });
  it('records on the first press after microphone permission is granted', async () => {
    (component as any).permissionGranted = false;
    await component.onPress();
    expect(voice.startRecording).toHaveBeenCalledTimes(1);
    expect(chat.processMessage).not.toHaveBeenCalled();
    await component.onRelease();
    expect(chat.processMessage).toHaveBeenCalledOnceWith('Привет');
  });
  it('cancelling a touch during permission request never starts recording', async () => {
    let grant!: (value: boolean) => void;
    (component as any).permissionGranted = false;
    voice.requestPermission.and.returnValue(new Promise<boolean>(resolve => grant = resolve));
    const event = {button: 0, pointerId: 1, preventDefault() {}, currentTarget: {setPointerCapture() {}}} as any;
    component.onPointerDown(event); await flush();
    component.onPointerCancel(event);
    grant(true); await flush();
    expect(voice.startRecording).not.toHaveBeenCalled();
    expect(chat.processMessage).not.toHaveBeenCalled();
  });
  it('switching to Auto discards manual recording before starting stream capture', async () => {
    await component.onPress();
    let stopped!: (audio: string) => void;
    voice.stopRecording.and.returnValue(new Promise<string>(resolve => stopped = resolve));
    component.autoMode = true;
    const change = component.onAutoModeChange(); await flush();
    expect(voice.startRecordingFromStream).not.toHaveBeenCalled();
    stopped('discard'); await change;
    expect(voice.startRecordingFromStream).toHaveBeenCalledTimes(1);
    expect(chat.processMessage).not.toHaveBeenCalled();
    component.ngOnDestroy();
  });
  it('switching to Auto during transcription waits and ignores the old result', async () => {
    let finish!: (text: string) => void;
    gigaam.transcribe.and.returnValue(new Promise<string>(resolve => finish = resolve));
    await component.onPress(); const release = component.onRelease(); await flush();
    component.autoMode = true; const change = component.onAutoModeChange(); await flush();
    finish('old'); await Promise.all([release, change]);
    expect(chat.processMessage).not.toHaveBeenCalled();
    expect(voice.startRecordingFromStream).toHaveBeenCalledTimes(1);
    component.ngOnDestroy();
  });
  it('ignores manual pointer input in Auto', async () => {
    component.autoMode = true; await component.onAutoModeChange();
    component.onPointerDown({button: 0, pointerId: 1} as PointerEvent);
    component.onPointerUp({pointerId: 1} as PointerEvent); await flush();
    expect(chat.processMessage).not.toHaveBeenCalled();
    expect(voice.startRecording).not.toHaveBeenCalled();
    component.ngOnDestroy();
  });

  it('renders status colors and a spinner, including when Auto disables the button', async () => {
    const recording = new BehaviorSubject(false);
    const loading = new BehaviorSubject(false);
    const transcribing = new BehaviorSubject(false);
    const preparingReply = new BehaviorSubject(false);
    voice.isPreparing$ = preparingReply;
    voice.isRecording$ = recording;
    gigaam.isLoading$ = loading;
    gigaam.isTranscribing$ = transcribing;
    const recognition = {isListening$: of(false), isProcessing$: of(false)};
    await TestBed.configureTestingModule({
      imports: [CommonModule], declarations: [VoiceButtonComponent, TranslationStub],
      schemas: [NO_ERRORS_SCHEMA],
      providers: [
        {provide: VoiceService, useValue: voice}, {provide: ChatService, useValue: chat},
        {provide: GigaAmService, useValue: gigaam}, {provide: VadService, useValue: vad},
        {provide: NativeSpeechService, useValue: recognition},
        {provide: CapacitorSpeechService, useValue: capacitor},
        {provide: SpeechStreamService, useValue: stream},
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(VoiceButtonComponent);
    spyOn(fixture.componentInstance, 'ngOnInit').and.stub();
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector('ion-button');
    expect(fixture.nativeElement.querySelector('.lesson-language')).toBeNull();
    chat.getSttMode = () => 'capacitor';
    chat.getRole = () => 'englishTeacher';
    fixture.detectChanges();
    const english = fixture.nativeElement.querySelector('.lesson-language [lang="en"]');
    expect(english.getAttribute('aria-pressed')).toBe('false');
    english.click();
    fixture.detectChanges();
    expect(english.getAttribute('aria-pressed')).toBe('true');
    chat.getSttMode = () => 'gigaam';
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.lesson-language')).toBeNull();
    expect(button.color).toBe('primary');
    expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('voice-button.ready');
    loading.next(true); fixture.detectChanges();
    expect(button.color).toBe('warning');
    expect(button.querySelector('ion-spinner')).not.toBeNull();
    expect(button.querySelector('ion-icon')).toBeNull();
    expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('voice-button.preparing');
    loading.next(false); recording.next(true); fixture.componentInstance.autoMode = true;
    fixture.detectChanges();
    expect(button.disabled).toBeTrue();
    expect(button.color).toBe('danger');
    expect(button.querySelector('ion-spinner')).toBeNull();
    fixture.componentInstance.releasing = true; fixture.detectChanges();
    expect(button.color).toBe('warning');
    expect(button.querySelector('ion-spinner')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('voice-button.processing');
    fixture.componentInstance.releasing = false;
    recording.next(false); transcribing.next(true); fixture.detectChanges();
    expect(button.color).toBe('warning');
    expect(button.querySelector('ion-spinner')).not.toBeNull();
    transcribing.next(false); preparingReply.next(true); fixture.detectChanges();
    expect(button.color).toBe('warning');
    expect(button.querySelector('ion-spinner')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('voice-button.preparingReply');
    preparingReply.next(false); speaking.next(true); fixture.detectChanges();
    expect(button.color).toBe('medium');
    expect(fixture.nativeElement.querySelector('[role=status]').textContent).toContain('voice-button.speaking');
    expect(button.querySelector('ion-spinner')).toBeNull();
    // Use DOM events as well: capture may be unavailable, but document release
    // must still end the hold when the pointer is no longer over the button.
    speaking.next(false); fixture.componentInstance.autoMode = false;
    fixture.detectChanges();
    button.dispatchEvent(new PointerEvent('pointerdown', {button: 0, pointerId: 7, isPrimary: true, bubbles: true}));
    await flush();
    expect(voice.startRecording).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new PointerEvent('pointerup', {pointerId: 7}));
    await flush();
    expect(chat.processMessage).toHaveBeenCalledOnceWith('Привет');
    fixture.destroy();
  });

  it('serializes rapid Auto toggles while microphone setup is pending', async () => {
    let started!: () => void;
    vad.start.and.returnValue(new Promise<void>(resolve => started = resolve));
    component.autoMode = true; const first = component.onAutoModeChange(); await flush();
    component.autoMode = false; await component.onAutoModeChange();
    component.autoMode = true; const second = component.onAutoModeChange(); await flush();
    expect(vad.start).toHaveBeenCalledTimes(1);
    started(); await Promise.all([first, second]);
    expect(vad.start).toHaveBeenCalledTimes(2);
    expect(voice.startRecordingFromStream).toHaveBeenCalledTimes(1);
    speechEnd.next(); await flush();
    expect(chat.processMessage).toHaveBeenCalledOnceWith('Привет');
    component.ngOnDestroy();
  });

  it('release during preparation leaves the microphone idle until another hold', async () => {
    let ready!: () => void;
    gigaam.initialize.and.returnValue(new Promise<void>(resolve => ready = resolve));
    const event = {button: 0, isPrimary: true, pointerId: 1, preventDefault() {}, currentTarget: {setPointerCapture() {}}} as any;
    component.onPointerDown(event); await flush();
    expect(component.starting).toBeTrue();
    component.onPointerUp(event);
    ready(); await flush();
    expect(component.starting).toBeFalse();
    expect(voice.startRecording).not.toHaveBeenCalled();
    expect(voice.stopRecording).not.toHaveBeenCalled();
    expect(chat.processMessage).not.toHaveBeenCalled();
    component.onPointerDown(event); await flush();
    expect(voice.startRecording).toHaveBeenCalledTimes(1);
    component.onPointerUp(event); component.onPointerUp(event); await flush();
    expect(chat.processMessage).toHaveBeenCalledOnceWith('Привет');
  });
  it('release during the permission prompt never opens the microphone afterwards', async () => {
    let grant!: (value: boolean) => void;
    (component as any).permissionGranted = false;
    voice.requestPermission.and.returnValue(new Promise<boolean>(resolve => grant = resolve));
    const press = component.onPress(); await flush();
    const release = component.onRelease();
    grant(true); await Promise.all([press, release]);
    expect(voice.startRecording).not.toHaveBeenCalled();
    expect(chat.processMessage).not.toHaveBeenCalled();
  });
  it('a new primary hold recovers a missed release, and secondary touches are ignored', async () => {
    const event = {button: 0, isPrimary: true, pointerId: 1, preventDefault() {}, currentTarget: {setPointerCapture() {}}} as any;
    component.onPointerDown(event); await flush();
    component.onPointerDown({...event, pointerId: 2, isPrimary: false});
    component.onPointerUp({...event, pointerId: 2}); await flush();
    expect(voice.stopRecording).not.toHaveBeenCalled();
    component.onPointerDown(event);
    component.onPointerUp(event); await flush();
    expect(voice.startRecording).toHaveBeenCalledTimes(1);
    expect(chat.processMessage).toHaveBeenCalledOnceWith('Привет');
  });
  it('losing window focus cancels manual capture without sending a question', async () => {
    const event = {button: 0, isPrimary: true, pointerId: 1, preventDefault() {}, currentTarget: {setPointerCapture() {}}} as any;
    component.onPointerDown(event); await flush();
    component.onWindowBlur(); await flush();
    expect(voice.stopRecording).toHaveBeenCalledTimes(1);
    expect(chat.processMessage).not.toHaveBeenCalled();
  });

});
