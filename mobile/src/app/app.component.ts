import { PiperService } from './services/piper.service';
import { SupertonicService } from './services/supertonic.service';
import { normalizeSttMode, recognitionForRole } from './services/chat.service';
import { loadRoleSettings } from './services/chat-roles';
import { GigaAmService } from './services/gigaam.service';
import { Component, OnInit } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { SplashScreen } from '@capacitor/splash-screen';
import { TranslocoService } from '@jsverse/transloco';

@Component({
  selector: 'app-root',
  templateUrl: 'app.component.html',
  styleUrls: ['app.component.scss'],
  standalone: false,
})
export class AppComponent implements OnInit {
  private launchPending = Capacitor.isNativePlatform();

  constructor(private transloco: TranslocoService, public gigaam: GigaAmService, private supertonic: SupertonicService,
              private piper: PiperService) {}

  get offlineTts() { return this.piper.dialogOpen ? this.piper : this.supertonic; }

  hideLaunchScreen(): void {
    if (!this.launchPending) return;
    this.launchPending = false;
    void SplashScreen.hide().catch(error => console.warn('Could not hide splash screen', error));
  }

  async ngOnInit(): Promise<void> {
    const { value: deviceId } = await Preferences.get({ key: 'deviceId' });
    if (!deviceId) {
      await Preferences.set({ key: 'deviceId', value: crypto.randomUUID() });
    }

    const { value: ttsLang } = await Preferences.get({ key: 'ttsLang' });
    const language = ttsLang ?? 'en-US';
    this.transloco.setActiveLang(language.split('-')[0].toLowerCase());
    const { value: mode } = await Preferences.get({ key: 'sttMode' });
    const {role} = await loadRoleSettings();
    const recognition = recognitionForRole(role, normalizeSttMode(mode), language);
    if (recognition.mode === 'gigaam') await this.gigaam.checkLanguage(recognition.language);
  }
}
