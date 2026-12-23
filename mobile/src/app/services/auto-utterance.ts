import { AutoSpeechCallbacks, SpeechStreamService } from './speech-stream.service';
import { VoiceService } from './voice.service';

interface Word {
  key: string;
  start: number;
  end: number;
}

const commands = new Set(['стоп', 'подожди', 'погоди', 'хватит', 'остановись', 'тихо', 'stop', 'wait', 'pause']);
const hesitation = /^(?:([аэоуым])\1+|эм+|хм+|h+m+|u+h+|u+m+|a+h+|erm+)$/u;

function tokenize(text: string): Word[] {
  const pattern = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;
  const words: Word[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const key = match[0].toLowerCase().replace(/ё/g, 'е').replace(/['’]/g, '');
    words.push({key, start: match.index, end: pattern.lastIndex});
  }
  return words;
}

function resembles(word: string, spoken: string, unfinished: boolean): boolean {
  if (word === spoken) return true;
  if (unfinished && spoken.startsWith(word)) return true;
  if (commands.has(word)) return false;
  // Allow a single recognition error in a longer word, including its ending.
  if (Math.min(word.length, spoken.length) < 5 || Math.abs(word.length - spoken.length) > 1) return false;
  let i = 0;
  while (i < word.length && word[i] === spoken[i]) i++;
  if (word.length === spoken.length) return word.slice(i + 1) === spoken.slice(i + 1);
  if (word.length > spoken.length) return word.slice(i + 1) === spoken.slice(i);
  return word.slice(i) === spoken.slice(i + 1);
}

/** Match a run at either edge, allowing the microphone to miss a spoken word. */
function echoLength(words: Word[], spoken: string[], partial: boolean, backwards: boolean): number {
  const step = backwards ? -1 : 1;
  let longest = 0;
  for (let start = 0; start < spoken.length; start++) {
    let pos = start;
    let count = 0;
    while (count < words.length && spoken[pos] !== undefined) {
      const index = backwards ? words.length - count - 1 : count;
      const key = words[index].key;
      const unfinished = partial && index === words.length - 1;
      if (!resembles(key, spoken[pos], unfinished)) {
        if (!count || !spoken[pos + step] || !resembles(key, spoken[pos + step], unfinished)) break;
        pos += step;
      }
      pos += step;
      count++;
    }
    longest = Math.max(longest, count);
    if (longest === words.length) break;
  }
  return longest;
}

/** One microphone turn. Speech onset records the echo reference only. */
export class AutoUtterance implements AutoSpeechCallbacks {
  private readonly echoes = new Map<string, string[]>();
  private interrupted = false;
  private preview = false;
  private previousCandidate = '';

  constructor(
    private voice: VoiceService,
    private stream: SpeechStreamService,
    private interrupt: () => void,
    private active: () => boolean,
  ) {}

  onSpeechStart(): void {
    if (this.active()) this.rememberPlayback();
  }

  private rememberPlayback(): void {
    // The final may arrive after playback ends, or after the thinking
    // phrase has already been replaced by the actual answer.
    const text = this.voice.recentPlayback?.text;
    if (text && !this.echoes.has(text)) this.echoes.set(text, tokenize(text).map(w => w.key));
  }

  onPartial(text: string, confirmed = false): void {
    if (!this.active()) return;
    const result = this.userSpeech(text, !confirmed);
    const previous = this.previousCandidate;
    this.previousCandidate = result?.candidate ?? '';
    if (!result) return;

    // The last interim token can still be half a word. Wait for a word
    // boundary, a repeated hypothesis or the final, except for clear commands.
    if (result.complete || result.candidate === previous || commands.has(result.candidate)) {
      this.interruptOnce();
    }
    if (this.echoes.size && !this.interrupted) return;
    this.preview = true;
    this.stream.feedCumulative(result.text);
  }

  finish(text: string): string {
    if (!this.active()) return '';
    const result = this.userSpeech(text, false);
    if (!result) {
      if (this.preview) this.stream.startSession();
      return '';
    }
    this.interruptOnce();
    this.stream.feedCumulative(result.text);
    return result.text;
  }

  private userSpeech(raw: string, partial: boolean) {
    this.rememberPlayback();
    const text = raw.replace(/\[[^\]]*\]/gu, ' ').trim();
    const words = tokenize(text);
    if (!words.length) return null;

    let first = 0;
    let last = words.length;
    const replies = [...this.echoes.values()];
    for (const spoken of replies) {
      const prefix = echoLength(words, spoken, partial, false);
      if (prefix === words.length) return null;
      const suffix = echoLength(words, spoken, partial, true);
      // A single shared word like "как" can also start a genuine question.
      if (prefix >= 2 || (prefix === 1 && commands.has(words[1].key))) first = Math.max(first, prefix);
      if (suffix >= 2 || (suffix === 1 && commands.has(words[words.length - 2].key))) {
        last = Math.min(last, words.length - suffix);
      }
    }
    if (first >= last) return null;

    for (let i = first; i < last; i++) {
      const key = words[i].key;
      if (key.length < 2 || !/\p{L}/u.test(key) || hesitation.test(key)) continue;
      // A skipped or repeated word can break a contiguous echo match.
      // Require evidence of at least one word outside the playback.
      const unfinished = partial && i === words.length - 1;
      if (replies.some(reply => reply.some(w => resembles(key, w, unfinished)))) continue;
      const start = first ? words[first].start : 0;
      const end = last < words.length ? words[last - 1].end : text.length;
      return {text: text.slice(start, end), candidate: key, complete: !unfinished};
    }
    return null;
  }

  private interruptOnce(): void {
    if (this.interrupted) return;
    this.interrupted = true;
    this.interrupt();
  }
}
