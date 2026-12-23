import { fakeAsync, flushMicrotasks, tick } from '@angular/core/testing';
import { ChatService, detectIntent } from './chat.service';
import { CHAT_ROLES } from './chat-roles';
import { RobotResponse } from '../models/types';

describe('Local intent confidence', () => {
  it('matches complete RU/EN questions, including punctuation and apostrophes', () => {
    expect(detectIntent('Что ты умеешь?', 'ru', true)).toBe('what_can_you_do');
    expect(detectIntent('What is your name?', 'en', true)).toBe('who_are_you');
    expect(detectIntent('What’s your name?', 'en', true)).toBe('who_are_you');
    expect(detectIntent('Как дела?', 'ru', true)).toBe('how_are_you');
    expect(detectIntent('Привет!', 'ru', true)).toBe('greeting');
  });
  it('sends extended questions and sparse matches to the API', () => {
    for (const text of ['Привет, расскажи мне сегодня о погоде в Москве', 'Как дела обстоят с изучением космоса сейчас', 'Кто такой Пушкин', 'Что ты можешь рассказать о Луне', 'Пока я готовлю ужин расскажи интересную историю']) {
      expect(detectIntent(text, 'ru', true)).withContext(text).toBe('default');
    }
    expect(detectIntent('What do you know about the moon?', 'en', true)).toBe('default');
    expect(detectIntent('Hello please please please please please please', 'en', true)).toBe('default');
  });
  it('does not mistake substrings for keywords', () => {
    expect(detectIntent('покажи картинку', 'ru')).toBe('default');
    expect(detectIntent('this thing is interesting', 'en')).toBe('default');
  });
  it('uses permissive matching only in light mode', () => {
    expect(detectIntent('Привет расскажи мне про звезды', 'ru')).toBe('greeting');
    expect(detectIntent('Привет расскажи мне про звезды', 'ru', true)).toBe('default');
  });
});

describe('Chat API availability', () => {
  let service: ChatService;
  let responses: RobotResponse[];
  let fetchSpy: jasmine.Spy;
  let online: jasmine.Spy;
  const settings = {baseUrl: 'https://example.test/v1', apiKey: 'test', modelName: 'test'};
  beforeEach(() => {
    service = new ChatService(); service.setLanguage('ru'); service.setLlmSettings(settings);
    responses = []; service.onResponse$.subscribe(r => responses.push(r));
    online = spyOnProperty(navigator, 'onLine', 'get').and.returnValue(true);
    fetchSpy = spyOn(window, 'fetch');
  });
  afterEach(() => service.ngOnDestroy());
  it('keeps the selected engine across roles and uses the bilingual model only for offline lessons', () => {
    for (const mode of ['native', 'capacitor', 'gigaam'] as const) {
      service.setSttMode(mode);
      service.setRole({role: 'englishTeacher', customPrompt: ''});
      expect(service.getSttMode()).toBe(mode);
      expect(service.getSttLanguage()).toBe(mode === 'gigaam' ? 'multilingual' : 'ru');
      expect(service.getLanguage()).toBe('ru');
      service.setRole({role: 'teacher', customPrompt: ''});
      expect(service.getSttMode()).toBe(mode);
      expect(service.getSttLanguage()).toBe('ru');
    }
  });

  it('understands local questions in either language during the same offline lesson', () => {
    online.and.returnValue(false);
    service.setRole({role: 'englishTeacher', customPrompt: ''});
    service.processMessage('who are you');
    service.processMessage('кто ты');
    expect(responses[0].text).toContain('English teacher');
    expect(responses[1].text).toContain('учитель английского');
    expect(service.getLanguage()).toBe('ru');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('uses distinct localized preset introductions without an API call', () => {
    service.setRobotName('Sparky');
    for (const [lang, question] of [['ru', 'Кто ты?'], ['en', 'Who are you?']]) {
      service.setLanguage(lang);
      const answers = new Set<string>();
      for (const role of CHAT_ROLES) {
        if (role === 'custom') continue;
        service.setRole({role, customPrompt: ''});
        service.processMessage(question);
        const answer = responses[responses.length - 1].text;
        expect(answer).toContain('Sparky');
        expect(/[а-я]/i.test(answer)).toBe(lang === 'ru');
        answers.add(answer);
      }
      expect(answers.size).toBe(CHAT_ROLES.filter(role => role !== 'custom').length);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('allows English practice alongside explanations in the learner’s language', fakeAsync(() => {
    fetchSpy.and.resolveTo({ok: true, json: async () => ({choices: [{message: {content: 'I like cats.'}}]})});
    service.setRole({role: 'englishTeacher', customPrompt: ''});
    service.processMessage('Как сказать «Я люблю кошек» по-английски?');
    flushMicrotasks();
    const prompt = JSON.parse(fetchSpy.calls.mostRecent().args[1].body).messages[0].content;
    expect(prompt).toContain('English teacher');
    expect(prompt).toContain('use English for examples');
    expect(prompt).not.toContain('Reply in the same language');
  }));

  it('sends even greetings with custom instructions and starts fresh when the role changes', fakeAsync(() => {
    fetchSpy.and.resolveTo({ok: true, json: async () => ({choices: [{message: {content: 'На связи!'}}]})});
    service.processMessage('Как дела?');
    const custom = {role: 'custom', customPrompt: 'Говори как капитан.'} as const;
    service.setRole(custom);
    service.processMessage('Привет');
    flushMicrotasks();
    const messages = JSON.parse(fetchSpy.calls.mostRecent().args[1].body).messages;
    expect(messages.length).toBe(2);
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain(custom.customPrompt);
    expect(messages[1]).toEqual({role: 'user', content: 'Привет'});
    service.setRole(custom);
    expect(service.getHistory().length).toBe(2);
    service.setRole({...custom, customPrompt: 'Говори как штурман.'});
    expect(service.getHistory()).toEqual([]);
  }));

  it('uses standard replies offline for custom roles and stays in character for presets', () => {
    online.and.returnValue(false);
    service.setRole({role: 'custom', customPrompt: 'Будь капитаном.'});
    service.processMessage('Кто ты?');
    expect(responses[0].text).toContain('RoboPet');
    service.setRole({role: 'alien', customPrompt: ''});
    service.processMessage('Привет');
    expect(responses[1].text).toContain('орбиты');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('discards a pending response when switching roles', fakeAsync(() => {
    fetchSpy.and.resolveTo({ok: true, json: async () => ({choices: [{message: {content: 'Старый ответ'}}]})});
    service.setRole({role: 'teacher', customPrompt: ''});
    service.processMessage('Расскажи о Луне');
    const request = fetchSpy.calls.mostRecent().args[1];
    expect(JSON.parse(request.body).messages[0].content).toContain('patient teacher');
    service.setRole({role: 'alien', customPrompt: ''});
    flushMicrotasks();
    expect(request.signal.aborted).toBeTrue();
    expect(service.getHistory()).toEqual([]);
    expect(responses.length).toBe(1);
    expect(responses[0].emotion).toBe('thinking');
  }));

  it('never requests API or thinking filler when offline or unconfigured', () => {
    online.and.returnValue(false); service.processMessage('Привет расскажи мне про звезды');
    expect(responses.length).toBe(1); expect(responses[0].emotion).toBe('happy');
    online.and.returnValue(true); service.setLlmSettings({...settings, apiKey: ''});
    service.processMessage('Объясни устройство атома');
    expect(responses.length).toBe(2); expect(fetchSpy).not.toHaveBeenCalled();
  });
  it('uses local replies only for confident online matches', fakeAsync(() => {
    fetchSpy.and.resolveTo({ok: true, json: () => Promise.resolve({choices: [{message: {content: 'API answer'}}]})});
    service.processMessage('Что ты умеешь?'); expect(fetchSpy).not.toHaveBeenCalled();
    service.processMessage('Привет расскажи мне про звезды'); flushMicrotasks();
    expect(fetchSpy).toHaveBeenCalledTimes(1); expect(responses[responses.length - 1]?.text).toBe('API answer');
  }));
  it('sends the last 30 messages by default and applies a smaller limit immediately', fakeAsync(() => {
    fetchSpy.and.resolveTo({ok: true, json: async () => ({choices: [{message: {content: 'Ответ'}}]})});
    const messages = () => JSON.parse(fetchSpy.calls.mostRecent().args[1].body).messages;
    for (let i = 1; i <= 16; i++) {
      service.processMessage('Вопрос ' + i);
      flushMicrotasks();
    }
    expect(messages().length).toBe(31);
    expect(messages()[0].role).toBe('system');
    expect(messages()[1]).toEqual({role: 'assistant', content: 'Ответ'});
    expect(messages()[2]).toEqual({role: 'user', content: 'Вопрос 2'});
    expect(messages()[30]).toEqual({role: 'user', content: 'Вопрос 16'});

    service.setLlmSettings({...settings, historySize: 3});
    service.processMessage('Следующий вопрос');
    flushMicrotasks();
    expect(messages()).toEqual([
      jasmine.objectContaining({role: 'system'}),
      {role: 'user', content: 'Вопрос 16'},
      {role: 'assistant', content: 'Ответ'},
      {role: 'user', content: 'Следующий вопрос'},
    ]);

    service.setLlmSettings({...settings, historySize: 1});
    service.processMessage('Новый вопрос');
    flushMicrotasks();
    expect(messages()).toEqual([
      jasmine.objectContaining({role: 'system'}),
      {role: 'user', content: 'Новый вопрос'},
    ]);
  }));

  it('uses the supported low-latency request parameters for Luna', fakeAsync(() => {
    service.setLlmSettings({...settings, modelName: 'gpt-6-luna'});
    fetchSpy.and.resolveTo({ok: true, json: () => Promise.resolve({choices: [{message: {content: 'Ответ'}}]})});
    service.processMessage('Расскажи про Луну'); flushMicrotasks();
    const body = JSON.parse(fetchSpy.calls.mostRecent().args[1].body);
    expect(body.model).toBe('gpt-6-luna');
    expect(body.reasoning_effort).toBe('none');
    expect(body.max_completion_tokens).toBe(150);
    expect(body.max_tokens).toBeUndefined();
  }));
  it('falls back on a failed request and blocks subsequent requests until settings are saved', fakeAsync(() => {
    fetchSpy.and.resolveTo(new Response('', {status: 401}));
    service.processMessage('Привет расскажи мне про звезды'); flushMicrotasks();
    expect(responses[responses.length - 1]?.emotion).toBe('happy');
    service.processMessage('Другой вопрос');
    window.dispatchEvent(new Event('online')); service.processMessage('Еще вопрос');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    service.setLlmSettings(settings); service.processMessage('Еще вопрос'); flushMicrotasks();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  }));
  it('retries a connection failure only after an online event', fakeAsync(() => {
    fetchSpy.and.rejectWith(new TypeError('Network unavailable'));
    service.processMessage('Расскажи про Луну'); flushMicrotasks();
    service.processMessage('Расскажи про Марс'); expect(fetchSpy).toHaveBeenCalledTimes(1);
    window.dispatchEvent(new Event('online'));
    service.processMessage('Расскажи про Марс'); flushMicrotasks();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  }));
  it('times out into light mode and does not keep trying the unavailable API', fakeAsync(() => {
    fetchSpy.and.callFake((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    service.processMessage('Привет расскажи про Луну'); tick(12000); flushMicrotasks();
    expect(responses[responses.length - 1]?.emotion).toBe('happy');
    service.processMessage('Расскажи про Марс'); expect(fetchSpy).toHaveBeenCalledTimes(1);
  }));
  it('cancels the pending answer on a confirmed interruption before the next transcript is ready', fakeAsync(() => {
    let finish!: (response: Response) => void;
    fetchSpy.and.returnValue(new Promise<Response>(resolve => finish = resolve));
    service.processMessage('Расскажи про Марс');
    const signal = fetchSpy.calls.mostRecent().args[1].signal;
    service.notifyInterrupted();
    expect(signal.aborted).toBeTrue();
    finish(new Response(JSON.stringify({choices: [{message: {content: 'Запоздалый ответ'}}]})));
    flushMicrotasks();
    expect(responses.map(r => r.emotion)).toEqual(['thinking']);
    expect(service.getHistory().map(m => m.role)).toEqual(['user']);
  }));

  it('discards an older API reply after a newer local answer', fakeAsync(() => {
    let resolve!: (r: Response) => void;
    fetchSpy.and.returnValue(new Promise<Response>(r => resolve = r));
    service.processMessage('Расскажи про Луну');
    service.processMessage('Привет');
    const count = responses.length;
    resolve(new Response(JSON.stringify({choices: [{message: {content: 'Stale'}}]}))); flushMicrotasks();
    expect(responses.length).toBe(count); expect(service.getHistory().some(m => m.content === 'Stale')).toBeFalse();
  }));
});
