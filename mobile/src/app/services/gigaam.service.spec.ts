import { NgZone } from '@angular/core';
import { GigaAmService } from './gigaam.service';

describe('GigaAM language-driven model selection', () => {
  let service: GigaAmService;
  let request: jasmine.Spy;
  beforeEach(() => {
    service = new GigaAmService({run: (fn: () => void) => fn()} as NgZone);
    request = spyOn<any>(service, 'request');
  });
  it('resamples a preview to 16 kHz and sends it to the existing GigaAM worker', async () => {
    const input = new AudioBuffer({length: 36000, sampleRate: 48000});
    input.getChannelData(0).fill(0.1);
    request.and.resolveTo('стоп');
    expect(await service.transcribePreview(input, 'ru')).toBe('стоп');
    expect(request).toHaveBeenCalledOnceWith('transcribe', 'ru', jasmine.any(Float32Array));
    const samples = request.calls.mostRecent().args[2];
    expect(samples.length).toBe(12000);
    expect(samples[6000]).toBeCloseTo(0.1);
  });

  it('reuses the English model for lessons and separates phrases only on final transcription', async () => {
    request.and.resolveTo(true);
    await service.checkLanguage('multilingual');
    expect(service.selectedLanguage).toBe('en');
    expect(service.dialogOpen).toBeFalse();
    const samples = new Float32Array(16000);
    spyOn<any>(service, 'decodeToFloat32').and.resolveTo(samples);
    await service.transcribe('audio', 'multilingual');
    await service.transcribePreview(new AudioBuffer({length: 16000, sampleRate: 16000}), 'multilingual');
    expect(request.calls.allArgs()).toEqual([
      ['status', 'en'], ['status', 'en'], ['initialize', 'en'],
      ['transcribe', 'en', samples, true], ['transcribe', 'en', jasmine.any(Float32Array)],
    ]);
  });

  it('opens the download dialog for the selected language without downloading', async () => {
    request.and.resolveTo(false);
    await service.checkLanguage('ru-RU');
    expect(service.selectedLanguage).toBe('ru');
    expect(service.dialogOpen).toBeTrue();
    expect(request).toHaveBeenCalledOnceWith('status', 'ru');
  });
  it('prompts for a missing English model after switching from installed Russian', async () => {
    request.and.callFake(async (_type: string, key: string) => key === 'ru');
    await service.checkLanguage('ru-RU');
    expect(service.dialogOpen).toBeFalse();
    await service.checkLanguage('en-US');
    expect(service.selectedLanguage).toBe('en');
    expect(service.dialogOpen).toBeTrue();
    await service.checkLanguage('ru-RU');
    expect(service.dialogOpen).toBeFalse();
  });
  it('does not show the dialog when the model is installed', async () => {
    request.and.resolveTo(true);
    await service.checkLanguage('en-GB');
    expect(service.dialogOpen).toBeFalse();
  });
  it('does not re-download an installed model after switching languages', async () => {
    request.and.resolveTo(true);
    await service.openModels('ru-RU');
    await service.openModels('en-US');
    await service.openModels('ru-RU');
    await service.download();
    expect(request.calls.allArgs()).toEqual([['status', 'ru'], ['status', 'en'], ['status', 'ru']]);
  });
  it('ignores stale results when languages change quickly', async () => {
    let finish!: (value: boolean) => void;
    request.and.callFake((_type: string, key: string) => key === 'ru'
      ? new Promise<boolean>(resolve => finish = resolve) : Promise.resolve(true));
    const oldCheck = service.checkLanguage('ru');
    await service.checkLanguage('en');
    finish(false); await oldCheck;
    expect(service.selectedLanguage).toBe('en');
    expect(service.dialogOpen).toBeFalse();
  });
});
