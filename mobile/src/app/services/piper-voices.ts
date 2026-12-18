import { Preferences } from '@capacitor/preferences';

export interface PiperVoice {
  id: string;
  name: string;
  revision: string;
  size: number;
  sha: string;
  tokens: {size: number; sha: string};
}

// csukuangfj/vits-piper-<id>-medium on Hugging Face. Some models use
// different token tables even within the same language.
const tokens899 = {size: 899, sha: 'da19d3f9a439574f66c072baafced1d1c79f42d8c5981619ea9274a7ab0dbba5'};
const tokens907 = {size: 907, sha: '2619c1a9de1bcf928162f40c583caf39368cfd6b2340c7bcad51dc634411ec36'};
const tokens921 = {size: 921, sha: '87c8ef66eae5473ed0cc0366b3964c736ca6c5f676c979522ea31234e47430b9'};

export const PIPER_VOICES: Record<'ru' | 'en', PiperVoice[]> = {
  ru: [
    {
      id: 'ru_RU-irina', name: 'Ирина', revision: 'b095bed45c39813266edf14ffa2bade5ebfc929c',
      size: 63201422, sha: 'c88536aaa9d823b20d1225e19759553bff546bc09cbf186d9d40919665be03bc', tokens: tokens899,
    },
    {
      id: 'ru_RU-ruslan', name: 'Руслан', revision: '22c226825c24319e30cbf8a3844a240b9f6b1951',
      size: 63201422, sha: '43d3e034b04abe67c9ceab09a062617260e71804f55779cc68979a7b3e434064', tokens: tokens921,
    },
    {
      id: 'ru_RU-denis', name: 'Денис', revision: '1e2f78fc13100abc60bf56264dc2ee254b4c5f8e',
      size: 63201422, sha: 'f0129d8cbd0fef7df16a101d0cd302b25a8fd8bbda7b11af885b1e9f3e974dcf', tokens: tokens907,
    },
    {
      id: 'ru_RU-dmitri', name: 'Дмитрий', revision: '51cc3e9ea521e33ef3771f11e02b29ecb42a91f1',
      size: 63201422, sha: '9d6319458fe67d443586aa2c2fe99b6f0d8b92ac9496168204442ef93d6b64e6', tokens: tokens907,
    },
  ],
  en: [
    {
      id: 'en_US-amy', name: 'Amy', revision: '79936839cc9409b1a752a45c629fe21639e1c1b2',
      size: 63201425, sha: 'fbaa8e36d8f26fe6f3ebb65cab461e629d8b37a5b7c5fb78fb64317db73e1c25', tokens: tokens921,
    },
    {
      id: 'en_US-ryan', name: 'Ryan', revision: '2784cf0f7510312ed567a5d227bcbec28dcd661e',
      size: 63201425, sha: '8a4063318faeda9bf67f89d25b29cc4bd5fde8832422aa451a5d5d2647553081', tokens: tokens921,
    },
    {
      id: 'en_US-lessac', name: 'Lessac', revision: '83f7470750b36549037551ef7007fa3b4b8697e0',
      size: 63201425, sha: 'ea793a648ce0370665f99fbf891eae3b3a973565c72b08534bb5b2c04e8f2332', tokens: tokens921,
    },
    {
      id: 'en_US-joe', name: 'Joe', revision: 'cda0697165d154bb152754dcdf4ea4ad13650e37',
      size: 63201425, sha: 'c9dc0dd883bd662937e8986af97efb25636c557469bde904dc4fcc9344cd2918', tokens: tokens899,
    },
  ],
};

export function piperLanguage(lang: string): 'ru' | 'en' {
  return lang.toLowerCase().split('-')[0] === 'ru' ? 'ru' : 'en';
}

export function piperVoice(lang: string, id?: string | null): PiperVoice {
  const voices = PIPER_VOICES[piperLanguage(lang)];
  return voices.find(voice => voice.id === id) ?? voices[0];
}

export async function savedPiperVoice(lang: string): Promise<string> {
  const {value} = await Preferences.get({key: 'piperVoice.' + piperLanguage(lang)});
  return piperVoice(lang, value).id;
}
