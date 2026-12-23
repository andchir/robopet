import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IonicModule } from '@ionic/angular';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Preferences } from '@capacitor/preferences';
import { ChatService } from '../services/chat.service';
import { VoiceService } from '../services/voice.service';

import { HomePage } from './home.page';

describe('HomePage', () => {
  let component: HomePage;
  let fixture: ComponentFixture<HomePage>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [HomePage],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      imports: [
        IonicModule.forRoot(),
        TranslocoTestingModule.forRoot({langs: {en: {settings: {title: 'Settings'}, home: {conversation: 'Chat'}}}}),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HomePage);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('restores the API history size on startup and defaults to 30 for invalid settings', async () => {
    const setSettings = spyOn(TestBed.inject(ChatService), 'setLlmSettings').and.callThrough();
    try {
      for (const value of ['45', 'invalid']) {
        await Preferences.set({key: 'llmHistorySize', value});
        await component.ngOnInit();
        expect(setSettings.calls.mostRecent().args[0].historySize).toBe(value === '45' ? 45 : 30);
      }
    } finally {
      await Preferences.remove({key: 'llmHistorySize'});
    }
  });

  it('switches bilingual playback on and off as the active role changes', async () => {
    const chat = TestBed.inject(ChatService);
    const voice = TestBed.inject(VoiceService);
    const bilingual = spyOn(voice, 'speakBilingual').and.resolveTo();
    const normal = spyOn(voice, 'speak').and.resolveTo();
    await component.ngOnInit();
    chat.setLanguage('ru');
    chat.setRole({role: 'englishTeacher', customPrompt: ''});
    chat.processMessage('Привет');
    expect(bilingual).toHaveBeenCalledOnceWith(jasmine.stringContaining('Hello'), jasmine.any(String));
    expect(normal).not.toHaveBeenCalled();
    chat.setRole({role: 'teacher', customPrompt: ''});
    chat.processMessage('Привет');
    expect(normal).toHaveBeenCalledTimes(1);
    expect(bilingual).toHaveBeenCalledTimes(1);
  });

  it('restores the saved role on startup', async () => {
    await Preferences.set({key: 'robotRole', value: 'teacher'});
    try {
      const setRole = spyOn(TestBed.inject(ChatService), 'setRole').and.callThrough();
      await component.ngOnInit();
      expect(setRole).toHaveBeenCalledWith(jasmine.objectContaining({role: 'teacher'}));
    } finally {
      await Preferences.remove({key: 'robotRole'});
    }
  });
});
