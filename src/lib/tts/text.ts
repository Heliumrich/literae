const MAX_CHARS = 240;
const MIN_CHARS = 85;
const REVERB_MIN_CHARS = 100;
const REVERB_TARGET_CHARS = 240;
const REVERB_MAX_CHARS = 400;

function normalizeSpeechText(text: string) {
  return text.replaceAll('ſ', 's').replaceAll('\u00ad', '').replace(/\s+/gu, ' ').trim();
}

/** Prepare the audio input after splitting so EPUB positions still use the source text. */
export function prepareSpeechInput(text: string) {
  const roman = /^(?=[IVXLCDM])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})$/u;
  const standaloneNumber = text.match(/^\s*([IVXLCDM]+)[.!?:]?\s*$/u)?.[1];
  if (/\p{Lu}/u.test(text) && text === text.toLocaleUpperCase('fr') && !roman.test(standaloneNumber ?? '')) {
    text = text.toLocaleLowerCase('fr')
      .replace(/\p{L}/u, letter => letter.toLocaleUpperCase('fr'))
      // Keep Roman numbering recognizable to the French verbalizer.
      .replace(/((?<!\p{L})(?:chapitre|livre|partie|tome|section|article|chant|psaume|lettre|acte|scène)\s+)([ivxlcdm]+)(?!\p{L})/giu,
        (_, label: string, number: string) => label + (roman.test(number.toUpperCase()) ? number.toUpperCase() : number));
  }
  return text
    .replace(/(?<![\p{L}\p{M}\p{N}_])Jésus(?: *[-‐‑–] *| +)Christ(?![\p{L}\p{M}\p{N}_])/giu, 'Jésus-Cri')
    .replace(/(?<![\p{L}\p{M}\p{N}_])fils(?![\p{L}\p{M}\p{N}_])/giu,
      word => word[0] === 'F' ? 'Fisse' : 'fisse');
}

function sentenceBreaks(text: string, maxChars: number) {
  const window = text.slice(0, maxChars + 1);
  const abbreviation = /(?:^|[^\p{L}])(?:[A-Z]|Mmes?|Mlles?|MM|Sr|Ste?s?|S[sS]?|chap|art|cf|vol|pp?|etc)$/u;
  // Sentence segmentation can miss a full stop followed by a lowercase word
  // or by a closing guillemet separated by a French space.
  return [...window.matchAll(/[.!?]+(?: *["'”’»\])]+)*(?= |$)/gu)].flatMap(match => {
    const end = match.index + match[0].length;
    if (text[end] !== ' ' || end > maxChars) return [];
    if (match[0].startsWith('.') && !match[0].startsWith('..') && abbreviation.test(window.slice(Math.max(0, match.index - 12), match.index))) return [];
    return [end];
  });
}

function breakLongSentence(sentence: string, maxChars: number) {
  const pieces: string[] = [];
  while (sentence.length > maxChars) {
    const prefix = sentence.slice(0, maxChars + 1);
    const minimum = Math.min(MIN_CHARS, Math.floor(maxChars / 2));
    const clauseEnd = punctuationBreaks(prefix, /[:;](?= )/gu).findLast(end => end >= minimum);
    const comma = punctuationBreaks(prefix, /,(?= )/gu).findLast(end => end >= minimum);
    const wordBreak = prefix.lastIndexOf(' ');
    const boundary = clauseEnd ?? comma ?? (wordBreak > 0 ? wordBreak : maxChars);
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
  let start = 0;
  for (const end of [...sentenceBreaks(text, text.length), text.length]) {
    for (const piece of breakLongSentence(text.slice(start, end).trim(), maxChars)) {
      if (pending && (pending.length + piece.length + 1 > maxChars || (!separateVerses && pending.length >= MIN_CHARS))) {
        yield pending;
        pending = '';
      }
      pending = pending ? pending + ' ' + piece : piece;
    }
    start = end;
  }
  if (pending) yield pending;
}

/** Preserve full sentences where possible and prefer a break near the target. */
export function* splitReverbSpeech(text: string, maxChars = REVERB_MAX_CHARS) {
  let remaining = normalizeSpeechText(text);
  while (remaining.length > maxChars) {
    const window = remaining.slice(0, maxChars + 1);
    const sentenceEnds = sentenceBreaks(remaining, maxChars);
    const clauseEnds = punctuationBreaks(window, /[;:]["'”’»\])]*(?= )/gu);
    const commaEnds = punctuationBreaks(window, /,["'”’»\])]*(?= )/gu);
    const wordEnds = [...window.matchAll(/ /gu)].map(match => match.index);
    const boundary = closestReverbBreak(sentenceEnds, maxChars)
      ?? closestReverbBreak(clauseEnds, maxChars)
      ?? closestReverbBreak(commaEnds, maxChars)
      ?? closestReverbBreak(wordEnds, maxChars)
      ?? maxChars;
    yield remaining.slice(0, boundary).trimEnd();
    remaining = remaining.slice(boundary).trimStart();
  }
  if (remaining) yield remaining;
}

function punctuationBreaks(text: string, pattern: RegExp) {
  return [...text.matchAll(pattern)].map(match => match.index + match[0].length);
}

function closestReverbBreak(positions: number[], maxChars: number) {
  const target = Math.min(REVERB_TARGET_CHARS, maxChars);
  return positions.reduce<number | undefined>((closest, position) => {
    if (position < REVERB_MIN_CHARS || position > maxChars) return closest;
    if (closest === undefined || Math.abs(position - target) < Math.abs(closest - target)) return position;
    return closest;
  }, undefined);
}
