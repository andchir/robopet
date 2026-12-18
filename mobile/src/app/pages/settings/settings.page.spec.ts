import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { Preferences } from '@capacitor/preferences';
import { IonicModule, ToastController } from '@ionic/angular';
import { TranslocoService, TranslocoTestingModule } from '@jsverse/transloco';
import { ChatService } from '../../services/chat.service';
import { loadRoleSettings } from '../../services/chat-roles';
import { GigaAmService } from '../../services/gigaam.service';
import { SettingsPage } from './settings.page';

describe('Role selector', () => {
  afterEach(async () => {
    await Preferences.remove({key: 'robotRole'});
    await Preferences.remove({key: 'customRolePrompt'});
  });

  it('shows all roles and saves only a nonempty custom prompt', async () => {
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
    const fixture = TestBed.createComponent(SettingsPage);
    const page = fixture.componentInstance;
    const setRole = spyOn(TestBed.inject(ChatService), 'setRole').and.callThrough();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const selector = root.querySelector<HTMLIonSelectElement>('ion-select[interface="popover"]')!;
    const save = root.querySelector<HTMLIonButtonElement>('ion-button[color="success"]')!;
    expect(selector.querySelectorAll('ion-select-option').length).toBe(8);
    expect(selector.textContent).toContain('Family psychologist');
    TestBed.inject(TranslocoService).setActiveLang('ru');
    fixture.detectChanges();
    expect(selector.textContent).toContain('Семейный психолог');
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
