const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('fr', { granularity: 'sentence' }) : undefined;
const MAX_CHARS = 240;
const MIN_CHARS = 85;

function breakLongSentence(sentence: string) {
  const pieces: string[] = [];
  while (sentence.length > MAX_CHARS) {
    const prefix = sentence.slice(0, MAX_CHARS + 1);
    const softBreak = prefix.match(/^.{84,}[,:;]\s/u)?.[0].length;
    const wordBreak = prefix.lastIndexOf(' ');
    const boundary = Math.min(MAX_CHARS, softBreak || (wordBreak > 0 ? wordBreak : MAX_CHARS));
    pieces.push(sentence.slice(0, boundary).trim());
    sentence = sentence.slice(boundary).trim();
  }
  if (sentence) pieces.push(sentence);
  return pieces;
}

/** Prefer sentence ends. For long sentences prefer a clause boundary, then a word break. */
export function* splitSpeech(text: string, separateVerses = false) {
  text = text.replaceAll('ſ', 's').replaceAll('\u00ad', '').replace(/\s+/gu, ' ').trim();
  let pending = '';
  const sentences = segmenter ? Array.from(segmenter.segment(text), item => item.segment)
    : text.split(/(?<=[.!?…])\s+/u);
  for (const segment of sentences) {
    for (const piece of breakLongSentence(segment.trim())) {
      if (pending && (pending.length + piece.length + 1 > MAX_CHARS || (!separateVerses && pending.length >= MIN_CHARS))) {
        yield pending;
        pending = '';
      }
      pending = pending ? pending + ' ' + piece : piece;
    }
  }
  if (pending) yield pending;
}
