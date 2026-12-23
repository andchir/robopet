import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';

export type SttMode = 'gigaam' | 'native' | 'capacitor';

export function defaultSttMode(): SttMode {
  return Capacitor.getPlatform() === 'android' ? 'capacitor' : 'native';
}

export async function loadSttMode(): Promise<SttMode> {
  const {value} = await Preferences.get({key: 'sttMode'});
  if (value === 'native' || value === 'capacitor') return value;
  // Older versions saved GigaAM even when the role hid the engine selector.
  if (value === 'gigaam' && (await Preferences.get({key: 'offlineSttSelected'})).value === 'true') {
    return 'gigaam';
  }
  return defaultSttMode();
}

export async function saveSttMode(mode: SttMode): Promise<void> {
  await Preferences.set({key: 'offlineSttSelected', value: String(mode === 'gigaam')});
  await Preferences.set({key: 'sttMode', value: mode});
}
