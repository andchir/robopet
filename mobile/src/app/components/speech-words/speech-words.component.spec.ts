import { CommonModule } from '@angular/common';
import { Pipe } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SpeechStreamService } from '../../services/speech-stream.service';
import { SpeechWordsComponent } from './speech-words.component';

@Pipe({name: 'transloco', standalone: false})
class TranslationStub { transform(key: string) { return key; } }

describe('Speech transcript display', () => {
  it('replaces interim words, removes retracted words and shows a whole final immediately', async () => {
    await TestBed.configureTestingModule({
      imports: [CommonModule], declarations: [SpeechWordsComponent, TranslationStub],
    }).compileComponents();
    const fixture = TestBed.createComponent(SpeechWordsComponent);
    fixture.detectChanges();
    const stream = TestBed.inject(SpeechStreamService);
    const stage = fixture.nativeElement as HTMLElement;
    const displayed = () => [
      ...Array.from(stage.querySelectorAll('.transcript-word')),
      ...Array.from(stage.querySelectorAll('.spotlight')),
    ].map(el => el.textContent?.trim()).join(' ');

    stream.feedCumulative('доброе ут');
    expect(displayed()).toBe('доброе ут');
    stream.feedCumulative('доброе утро');
    expect(displayed()).toBe('доброе утро');
    stream.feedCumulative('доброго утра как как дела');
    stream.feedCumulative('доброго утра как дела');
    expect(displayed()).toBe('доброго утра как дела');
    stream.startSession();
    const text = 'Расскажи мне пожалуйста как добраться до Санкт-Петербурга';
    stream.feedCumulative(text);
    expect(displayed()).toBe(text);
    fixture.destroy();
  });
});
