import { splitReverbSpeech, splitSpeech } from '../tts/text';
import type { NoteBibleContext } from './bible-references';
import { inlineBibleReferences } from './inline-bible';
import { speechBlockSelector } from './preferences';

const excluded = 'nav, aside, script, style, svg, audio, video, [hidden], [aria-hidden="true"], [role="doc-footnote"], [role="doc-endnote"], [role="doc-noteref"], a[href*="literae-notes/"], .literae-cover, [epub\\:type~="noteref"], [epub\\:type~="footnote"], [epub\\:type~="endnotes"]';
const highlightName = 'literae-speaking';

export type SpeechPosition = { href: string; offset: number };
export const speechPositionKey = (fileId: string) => 'literae-epub-speech-v1:' + fileId;
export function parseSpeechPosition(value: unknown): SpeechPosition | null {
  if (!value || typeof value !== 'object') return null;
  const { href, offset } = value as SpeechPosition;
  return typeof href === 'string' && !!href && Number.isSafeInteger(offset) && offset >= 0 ? { href, offset } : null;
}

export type SpeechSpan = { start: number; end: number };
type TextRun = { node: Text; offset: number; start: number; end: number; block: Element };

/** The same offsets address the detached chapter and its rendered iframe. */
export function readerSpeechContent(doc: Document, context: NoteBibleContext) {
  let text = '';
  const runs: TextRun[] = [];
  if (!doc.body || doc.querySelector('meta[name="calibre:cover"][content="true"], .literae-cover')) return { text, runs };
  const { map, references } = inlineBibleReferences(doc, context);
  const origins = new Map(map.nodes.map(({ node, start }) => [node, start]));
  const silent = references.map(({ start, end }) => {
    // Suppress the enclosing parentheses of a standalone citation too.
    const left = map.text.slice(0, start).match(/\([^\S\n]*$/u);
    const right = map.text.slice(end).match(/^[^\S\n]*\)/u);
    return left && right ? { start: start - left[0].length, end: end + right[0].length } : { start, end };
  });
  let citation = 0;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let block: Element | undefined;
  let space = false;
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const element = node.parentElement;
    if (!element || element.closest(excluded)) continue;
    const current = element.closest(speechBlockSelector) || doc.body;
    const silentElement = element.closest('[data-tts-ignore], .verse-number');
    for (const match of node.data.matchAll(/[^\s\u00ad]+|\s+/gu)) {
      if (/^\s/u.test(match[0])) { space = true; continue; }
      if (text && (space || current !== block)) text += ' ';
      const start = text.length;
      let word = match[0].replaceAll('ſ', 's');
      const prefix = current !== block && current.getAttribute('data-tts-verse-prefix');
      if (silentElement || prefix === word) word = ' '.repeat(word.length);
      const origin = origins.get(node);
      if (origin !== undefined) {
        const source = origin + match.index;
        // Keep the original coordinates so existing audio bookmarks still resolve.
        while (silent[citation]?.end <= source) citation++;
        for (let i = citation; silent[i]?.start < source + word.length; i++) {
          const from = Math.max(0, silent[i].start - source);
          const to = Math.min(word.length, silent[i].end - source);
          word = word.slice(0, from) + ' '.repeat(to - from) + word.slice(to);
        }
      }
      text += word;
      runs.push({ node, offset: match.index, start, end: text.length, block: current });
      block = current;
      space = false;
    }
  }
  return { text, runs };
}

type SpeechContent = ReturnType<typeof readerSpeechContent>;

export function* readerSpeechChunks(content: SpeechContent, offset: number, engine: 'kitten' | 'reverb') {
  const split = engine === 'reverb' ? splitReverbSpeech : splitSpeech;
  const { runs } = content;
  let previousListItem: Element | null = null;
  for (let first = runIndex(runs, offset); first < runs.length;) {
    const { block } = runs[first];
    let after = first + 1;
    while (after < runs.length && runs[after].block === block) after++;
    let end = Math.max(offset, runs[first].start);
    const blockEnd = runs[after - 1].end;
    const blockText = content.text.slice(runs[first].start, blockEnd).trim();
    first = after;
    if (!/[\p{L}\p{N}]/u.test(blockText)) continue;
    const listItem = block.closest('ol > li');
    const heading = block.matches('h1, h2, h3, h4, h5, h6, [role="heading"], [epub\\:type~="title"]');
    const numbered = /^(?:\d{1,4}|[IVXLCDM]{1,8})(?:[.)°–—-](?:\s|$)|$)/u.test(blockText);
    let pauseBefore = heading || numbered || listItem && listItem !== previousListItem ? .6 : .28;
    for (const text of split(content.text.slice(end, blockEnd))) {
      while (content.text[end] === ' ') end++;
      const start = end;
      // The splitter may insert spaces between sentences. Count only the
      // conserved characters to keep the chapter's saved offsets intact.
      for (let i = 0; i < text.length; i++) {
        if (text[i] === ' ') continue;
        while (content.text[end] === ' ') end++;
        end++;
      }
      yield { text, start, end, pauseBefore };
      pauseBefore = 0;
    }
    previousListItem = listItem;
  }
}

function runIndex(runs: TextRun[], offset: number) {
  let low = 0, high = runs.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (runs[mid].end <= offset) low = mid + 1;
    else high = mid;
  }
  return low;
}

/** Paint the passage without changing the EPUB text or its location markers. */
export function highlightSpeech(content: SpeechContent, span: SpeechSpan) {
  const first = runIndex(content.runs, span.start);
  const last = runIndex(content.runs, span.end - 1);
  const start = content.runs[first], end = content.runs[last];
  if (!start || !end) return;
  const doc = start.node.ownerDocument;
  const range = doc.createRange();
  range.setStart(start.node, start.offset + span.start - start.start);
  range.setEnd(end.node, end.offset + span.end - end.start);
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  if (win?.CSS?.highlights && win.Highlight) {
    win.CSS.highlights.set(highlightName, new win.Highlight(range));
    return { range, clear: () => { win.CSS.highlights.delete(highlightName); } };
  }
  const blocks = new Set(content.runs.slice(first, last + 1).map(run => run.block));
  for (const block of blocks) block.classList.add(highlightName);
  return { range, clear: () => { for (const block of blocks) block.classList.remove(highlightName); } };
}
