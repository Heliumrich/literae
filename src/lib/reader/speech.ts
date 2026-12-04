import { splitReverbSpeech, splitSpeech } from '../tts/text';

const excluded = 'nav, aside, script, style, svg, audio, video, [hidden], [aria-hidden="true"], [role="doc-footnote"], [role="doc-endnote"], [role="doc-noteref"], a[href*="literae-notes/"], .literae-cover';
const blockSelector = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, dt, dd, div, section';

export function* readerSpeechText(doc: Document, fromY?: number, engine: 'kitten' | 'reverb' = 'kitten') {
  if (!doc.body || doc.querySelector('meta[name="calibre:cover"][content="true"], .literae-cover')) return;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  let block: Element | null = null;
  const parts: string[] = [];
  let pending = '';
  let started = fromY === undefined;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const element = node.parentElement;
    if (!element || element.closest(excluded)
      || element.closest('[epub\\:type~="noteref"], [epub\\:type~="footnote"], [epub\\:type~="endnotes"]')) continue;
    const current = element.closest(blockSelector) || doc.body;
    if (current !== block) {
      if (pending.trim()) parts.push(pending.trim());
      pending = '';
      block = current;
      // Compare against the visible offset in the current EPUB frame.
      started ||= current.getBoundingClientRect().bottom > fromY!;
    }
    if (started) pending += node.textContent || '';
  }
  if (pending.trim()) parts.push(pending.trim());
  const split = engine === 'reverb' ? splitReverbSpeech : splitSpeech;
  yield* split(parts.join(' '));
}
