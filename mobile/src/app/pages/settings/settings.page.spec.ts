import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { Preferences } from '@capacitor/preferences';
import { IonicModule, ToastController } from '@ionic/angular';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { ChatService } from '../../services/chat.service';
import { CHAT_ROLES, loadRoleSettings } from '../../services/chat-roles';
import { GigaAmService } from '../../services/gigaam.service';
import { SettingsPage } from './settings.page';

describe('Settings page', () => {
  afterEach(async () => {
    await Preferences.remove({key: 'sttMode'});
    await Preferences.remove({key: 'offlineSttSelected'});
    await Preferences.remove({key: 'robotRole'});
    await Preferences.remove({key: 'customRolePrompt'});
    await Preferences.remove({key: 'llmHistorySize'});
  });

  beforeEach(async () => {
    const en = await (await fetch('/assets/i18n/en.json')).json();
    const ru = await (await fetch('/assets/i18n/ru.json')).json();
    await TestBed.configureTestingModule({
      declarations: [SettingsPage],
      imports: [IonicModule.forRoot(), FormsModule, TranslocoTestingModule.forRoot({
        langs: {en, ru}, preloadLangs: true, translocoConfig: {availableLangs: ['en', 'ru'], defaultLang: 'en', reRenderOnLangChange: true},
      })],
      providers: [
        {provide: GigaAmService, useValue: {checkLanguage: async () => {}}},
        {provide: ToastController, useValue: {create: async () => ({present: async () => {}})}},
      ],
    }).compileComponents();
  });

  it('validates, saves and restores the API history size', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;
    const setSettings = spyOn(TestBed.inject(ChatService), 'setLlmSettings').and.callThrough();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const input = root.querySelector<HTMLIonInputElement>('.api-settings ion-input[type=number]')!;
    const save = root.querySelector<HTMLIonButtonElement>('ion-button[color="success"]')!;
    expect(Number(input.value)).toBe(30);
    for (const value of ['', '0', '-2', '1.5', '12']) {
      input.value = value;
      input.dispatchEvent(new CustomEvent('ionInput', {detail: {value}}));
      fixture.detectChanges();
      expect(save.disabled).toBe(value !== '12');
      await page.save();
    }
    expect(setSettings).toHaveBeenCalledOnceWith(jasmine.objectContaining({historySize: 12}));
    expect((await Preferences.get({key: 'llmHistorySize'})).value).toBe('12');
    page.llmHistorySize = 30;
    await page.ngOnInit();
    expect(page.llmHistorySize).toBe(12);
  });

  it('offers the same recognizers in lessons and never replaces an online choice with GigaAM', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;
    const check = spyOn(page.gigaam, 'checkLanguage').and.resolveTo(true);
    fixture.detectChanges();
    await fixture.whenStable();
    page.roleSettings.role = 'englishTeacher';
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const selector = root.querySelector('ion-select-option[value="native"]')!.closest('ion-select')!;
    const choices = Array.from(selector.querySelectorAll('ion-select-option'), option => option.value);
    expect(choices).toEqual(['capacitor', 'native', 'gigaam']);
    for (const mode of ['native', 'capacitor'] as const) {
      selector.value = mode;
      selector.dispatchEvent(new CustomEvent('ionChange', {detail: {value: mode}}));
      fixture.detectChanges();
      await page.save();
      expect(TestBed.inject(ChatService).getSttMode()).toBe(mode);
      await page.ngOnInit();
      expect(page.sttMode).toBe(mode);
      expect(check).not.toHaveBeenCalled();
    }
    page.sttMode = 'gigaam';
    await page.save();
    expect(check).toHaveBeenCalledOnceWith('multilingual');
    await page.ngOnInit();
    expect(page.sttMode).toBe('gigaam');
  });

  it('shows all roles and saves only a nonempty custom prompt', async () => {
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;
    const setRole = spyOn(TestBed.inject(ChatService), 'setRole').and.callThrough();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const selector = root.querySelector<HTMLIonSelectElement>('ion-select[interface="popover"]')!;
    const save = root.querySelector<HTMLIonButtonElement>('ion-button[color="success"]')!;
    expect(selector.querySelectorAll('ion-select-option').length).toBe(CHAT_ROLES.length);
    expect(selector.textContent).toContain('Family psychologist');
    expect(selector.textContent).toContain('English teacher');
    TestBed.inject(TranslocoService).setActiveLang('ru');
    fixture.detectChanges();
    expect(selector.textContent).toContain('Семейный психолог');
    expect(selector.textContent).toContain('Учитель английского языка');
    expect(root.querySelector('ion-textarea')).toBeNull();

    selector.value = 'custom';
    selector.dispatchEvent(new CustomEvent('ionChange', {detail: {value: 'custom'}}));
    fixture.detectChanges();
    const input = root.querySelector('ion-textarea')!;
    expect(input).toBeTruthy();
    for (const value of ['   ', 'Speak like a captain.']) {
      input.value = value;
      input.dispatchEvent(new CustomEvent('ionInput', {detail: {value}}));
      fixture.detectChanges();
      expect(save.disabled).toBe(!value.trim());
      await page.save();
    }
    const expected = {role: 'custom', customPrompt: 'Speak like a captain.'} as const;
    expect(setRole).toHaveBeenCalledOnceWith(expected);
    expect(await loadRoleSettings()).toEqual(expected);
  });
});
