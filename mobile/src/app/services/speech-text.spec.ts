import { speechText } from './speech-text';

describe('Markdown in spoken replies', () => {
  it('removes nested emphasis and escaped asterisks without losing words', () => {
    expect(speechText('**Привет!** *Скажи* \\*Hello\\* и __good _morning_!__'))
      .toBe('Привет! Скажи Hello и good morning!');
    expect(speechText('***Отлично!*** ~~ошибка~~ `word`')).toBe('Отлично! ошибка word');
  });

  it('keeps link labels and list items, omitting URLs, heading markers and separators', () => {
    expect(speechText('## Урок\n> - [x] [**Слово**](https://example.org/a_(b))\n* ![Кот](cat.jpg)\n---'))
      .toBe('Урок\nСлово\nКот');
    expect(speechText('| English | Русский |\n|:---|---:|\n| Cat | Кот |'))
      .toBe('English, Русский\nCat, Кот');
  });

  it('keeps punctuation, contractions, hyphens, code identifiers and numeric operators', () => {
    expect(speechText("It's well-known. По-русски — «да»! -5°C, 2 * 3 = 6."))
      .toBe("It's well-known. По-русски — «да»! -5°C, 2 × 3 = 6.");
    expect(speechText('```python\nuser_name = 42\n```')).toBe('user_name = 42');
  });
});
