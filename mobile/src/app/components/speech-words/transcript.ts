export interface SpeechWord {
  id: number;
  text: string;
  rotation: number;
  hue: number;
}

/** Preserve unchanged DOM nodes, including words from previous diagnostic takes. */
export function reviseTranscript(previous: SpeechWord[], words: string[], create: (text: string) => SpeechWord, offset = 0) {
  if (previous.length === offset + words.length && words.every((word, i) => previous[offset + i].text === word)) {
    return null;
  }
  const updated = previous.slice(0, offset);
  words.forEach((text, i) => {
    const old = previous[offset + i];
    updated.push(old?.text === text ? old : create(text));
  });
  return updated;
}
