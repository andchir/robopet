import { splitBilingualSpeech } from './bilingual-speech';

describe('English lesson speech', () => {
  it('keeps quotes, contractions and punctuation with the spoken phrase', () => {
    expect(splitBilingualSpeech('Повтори: «I’m 12. How are you?» А теперь без подсказки.', 'en-US')).toEqual([
      {text: 'Повтори:', lang: 'ru-RU'},
      {text: '«I’m 12. How are you?»', lang: 'en-US'},
      {text: 'А теперь без подсказки.', lang: 'ru-RU'},
    ]);
  });

  it('detects individual words and replies entirely in the other language', () => {
    expect(splitBilingualSpeech('Прочитай «2 cats».', 'ru-RU')).toEqual([
      {text: 'Прочитай', lang: 'ru-RU'}, {text: '«2 cats».', lang: 'en-US'},
    ]);
    expect(splitBilingualSpeech('Say “ёж” again.', 'ru-RU')).toEqual([
      {text: 'Say', lang: 'en-US'}, {text: '“ёж”', lang: 'ru-RU'}, {text: 'again.', lang: 'en-US'},
    ]);
    expect(splitBilingualSpeech("Let's go!", 'ru-RU')).toEqual([{text: "Let's go!", lang: 'en-US'}]);
    expect(splitBilingualSpeech('Хорошо!', 'en-US')).toEqual([{text: 'Хорошо!', lang: 'ru-RU'}]);
    expect(splitBilingualSpeech('42', 'ru-RU')).toEqual([{text: '42', lang: 'ru-RU'}]);
  });
});
