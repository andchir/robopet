import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { loadSttMode, saveSttMode } from './speech-settings';

describe('Speech recognition preferences', () => {
  async function clear() {
    await Preferences.remove({key: 'sttMode'});
    await Preferences.remove({key: 'offlineSttSelected'});
  }
  beforeEach(clear);
  afterEach(clear);

  it('replaces the old automatic GigaAM selection and keeps explicit choices', async () => {
    const platform = spyOn(Capacitor, 'getPlatform').and.returnValue('android');
    expect(await loadSttMode()).toBe('capacitor');
    await Preferences.set({key: 'sttMode', value: 'gigaam'});
    expect(await loadSttMode()).toBe('capacitor');
    platform.and.returnValue('web');
    expect(await loadSttMode()).toBe('native');
    for (const mode of ['gigaam', 'capacitor', 'native'] as const) {
      await saveSttMode(mode);
      expect(await loadSttMode()).toBe(mode);
    }
  });
});
