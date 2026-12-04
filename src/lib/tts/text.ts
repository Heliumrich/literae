const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('fr', { granularity: 'sentence' }) : undefined;
const MAX_CHARS = 240;
const MIN_CHARS = 85;
const REVERB_MIN_CHARS = 100;
const REVERB_TARGET_CHARS = 240;
const REVERB_MAX_CHARS = 400;

function normalizeSpeechText(text: string) {
  return text.replaceAll('ſ', 's').replaceAll('\u00ad', '').replace(/\s+/gu, ' ').trim();
}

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
  text = normalizeSpeechText(text);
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

/** Preserve full sentences where possible and prefer a break near the target. */
export function* splitReverbSpeech(text: string) {
  let remaining = normalizeSpeechText(text);
  while (remaining.length > REVERB_MAX_CHARS) {
    const window = remaining.slice(0, REVERB_MAX_CHARS + 1);
    const sentences = segmenter
      ? Array.from(segmenter.segment(window), ({ segment, index }) => ({ segment, index }))
      : [...window.matchAll(/.*?[.!?]+["'”’»\])]*(?=\s|$)/gu)].map(match => ({ segment: match[0], index: match.index }));
    const sentenceEnds = sentences
      .filter(({ segment }) => /[.!?]["'”’»\])]*$/u.test(segment.trimEnd()))
      .map(({ segment, index }) => index + segment.trimEnd().length)
      .filter(position => remaining[position] === ' ');
    const clauseEnds = [...window.matchAll(/[,;:]["'”’»\])]*(?=\s)/gu)].map(match => match.index + match[0].length);
    const wordEnds = [...window.matchAll(/ /gu)].map(match => match.index);
    const boundary = closestReverbBreak(sentenceEnds)
      ?? closestReverbBreak(clauseEnds)
      ?? closestReverbBreak(wordEnds)
      ?? REVERB_MAX_CHARS;
    yield remaining.slice(0, boundary).trimEnd();
    remaining = remaining.slice(boundary).trimStart();
  }
  if (remaining) yield remaining;
}

function closestReverbBreak(positions: number[]) {
  return positions.reduce<number | undefined>((closest, position) => {
    if (position < REVERB_MIN_CHARS || position > REVERB_MAX_CHARS) return closest;
    if (closest === undefined || Math.abs(position - REVERB_TARGET_CHARS) < Math.abs(closest - REVERB_TARGET_CHARS)) return position;
    return closest;
  }, undefined);
}
