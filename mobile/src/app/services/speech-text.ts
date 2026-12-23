/** Keep the readable text of common Markdown before language detection and TTS. */
export function speechText(markdown: string): string {
  return markdown
    .replace(/\\([*_`~#>])/g, '$1')
    .replace(/!?\[([^\]\n]*)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '$1')
    .split(/\r?\n/)
    .map(line => {
      let text = line.trim().replace(/^(?:>\s*)+/, '');
      // Fences, horizontal rules and table separators have no spoken content.
      if (/^(?:`{3,}|~{3,})[\w.+#-]*$/.test(text) || /^[-_*=:|\s]{3,}$/.test(text)) return '';
      text = text
        .replace(/^#{1,6}(?:\s+|$)/, '').replace(/\s+#+$/, '')
        .replace(/^[-+*]\s+(?:\[[ xX]\]\s+)?/, '')
        .replace(/^\|\s*|\s*\|$/g, '').replace(/\s*\|\s*/g, ', ')
        .replace(/(\d)\s*\*\s*(?=\d)/g, '$1 × ')
        .replace(/[*`]|~~/g, '')
        .replace(/(^|[^\p{L}\p{N}_])_+|_+(?![\p{L}\p{N}_])/gu, '$1');
      return text.replace(/\s+/g, ' ').trim();
    })
    .filter(Boolean)
    .join('\n');
}
