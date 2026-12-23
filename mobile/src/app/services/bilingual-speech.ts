export interface SpeechSegment {
  text: string;
  lang: string;
}

/** Split only at script changes so punctuation and pauses within a phrase survive. */
export function splitBilingualSpeech(text: string, fallbackLang: string): SpeechSegment[] {
  const segments: SpeechSegment[] = [];
  // Keep opening quotes, brackets and leading numbers in examples like «2 cats».
  const words = /(?:[«“„"'‘(\[]+(?:\d+\s+)?)?(?:\p{Script=Latin}+|\p{Script=Cyrillic}+)/gu;
  let start = 0;
  let lang: string | undefined;
  let match: RegExpExecArray | null;
  while ((match = words.exec(text))) {
    const next = /\p{Script=Cyrillic}/u.test(match[0]) ? 'ru-RU' : 'en-US';
    if (lang && lang !== next) {
      segments.push({text: text.slice(start, match.index).trim(), lang});
      start = match.index;
    }
    lang = next;
  }
  const last = text.slice(start).trim();
  if (last) segments.push({text: last, lang: lang ?? fallbackLang});
  return segments;
}
