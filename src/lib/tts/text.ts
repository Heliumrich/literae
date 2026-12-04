const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('fr', { granularity: 'sentence' }) : undefined;
const MAX_CHARS = 240;
const MIN_CHARS = 85;

function breakLongSentence(sentence: string, maxChars: number) {
  const pieces: string[] = [];
  while (sentence.length > maxChars) {
    const prefix = sentence.slice(0, maxChars + 1);
    const softBreak = [...prefix.matchAll(/[,:;]\s/gu)].at(-1);
    const clauseEnd = softBreak && softBreak.index >= Math.min(MIN_CHARS - 1, Math.floor(maxChars / 2))
      ? softBreak.index + 1 : 0;
    const wordBreak = prefix.lastIndexOf(' ');
    const boundary = clauseEnd || (wordBreak > 0 ? wordBreak : maxChars);
    pieces.push(sentence.slice(0, boundary).trim());
    sentence = sentence.slice(boundary).trim();
  }
  if (sentence) pieces.push(sentence);
  return pieces;
}

/** Prefer sentence ends. For long sentences prefer a clause boundary, then a word break. */
export function* splitSpeech(text: string, separateVerses = false, maxChars = MAX_CHARS) {
  text = text.replaceAll('ſ', 's').replaceAll('\u00ad', '').replace(/\s+/gu, ' ').trim();
  let pending = '';
  const sentences = segmenter ? Array.from(segmenter.segment(text), item => item.segment)
    : text.split(/(?<=[.!?…])\s+/u);
  for (const segment of sentences) {
    for (const piece of breakLongSentence(segment.trim(), maxChars)) {
      if (pending && (pending.length + piece.length + 1 > maxChars || (!separateVerses && pending.length >= MIN_CHARS))) {
        yield pending;
        pending = '';
      }
      pending = pending ? pending + ' ' + piece : piece;
    }
  }
  if (pending) yield pending;
}
