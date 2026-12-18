import { NgZone } from '@angular/core';
import { piperVoice } from './piper-voices';
import { PiperService } from './piper.service';
import { SupertonicService } from './supertonic.service';

describe('Offline TTS downloads', () => {
  const zone = {run: (fn: () => void) => fn()} as NgZone;

  it('only offers the missing voice, and reuses installed voices after switching', async () => {
    const service = new PiperService(zone);
    const irina = piperVoice('ru');
    const amy = piperVoice('en');
    const request = spyOn<any>(service, 'request').and.callFake(
      async (type: string, {model}: {model: typeof amy}) => type === 'download' || model === irina,
    );
    await service.openModels(irina, true);
    expect(service.dialogOpen).toBeFalse();
    await service.openModels(amy, true);
    expect(service.dialogOpen).toBeTrue();
    expect(service.installed).toBeFalse();
    await service.download();
    await service.download();
    await service.openModels(irina);
    await service.download();
    expect(service.installed).toBeTrue();
    expect(request.calls.allArgs().filter(([type]) => type === 'download')).toEqual([['download', {model: amy}]]);
  });

  it('prompts for the correct model on preview without automatically using the network', async () => {
    const service = new PiperService(zone);
    const request = spyOn<any>(service, 'request').and.resolveTo(false);
    expect(await service.synthesize('Привет', 'ru-RU', 'en_US-amy')).toBeNull();
    expect(service.dialogOpen).toBeTrue();
    expect(request).toHaveBeenCalledOnceWith('status', {model: piperVoice('ru')});
  });

  it('reuses one Supertonic package across languages and presets', async () => {
    const service = new SupertonicService(zone);
    const request = spyOn<any>(service, 'request').and.resolveTo(true);
    await service.openModels();
    await service.download();
    await service.synthesize('Привет', 'ru-RU', 'M1');
    await service.synthesize('Hello', 'en-US', 'F3');
    expect(request.calls.allArgs().map(([type]) => type)).toEqual([
      'status', 'status', 'synthesize', 'status', 'synthesize',
    ]);
  });
});
