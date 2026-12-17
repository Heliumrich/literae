import { isTitleLine, TITLE_PARAGRAPH_CLASS } from './preferences.ts';
/** Display-only substitution: one character stays one character, preserving CFI offsets. */
export const modernizeText = (text: string, enabled: boolean): string =>
  enabled ? text.replaceAll('ſ', 's') : text;
const originals = new WeakMap<Text, string>();

/**
 * Marks the paragraphs of a chapter that read as titles (see `isTitleLine`), so the optional
 * paragraph indent leaves them alone. The EPUB files themselves are not changed.
 */
export function markTitleLines(doc: Document) {
  if (!doc.body || doc.body.dataset.literaeTitleLines) return;
  doc.body.dataset.literaeTitleLines = '1';
  let afterTitle = false;
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode() as Element | null; node; node = walker.nextNode() as Element | null) {
    const tag = node.localName;
    if (/^h[1-6]$/.test(tag)) {
      afterTitle = true;
      continue;
    }
    if (tag !== 'p') {
      // Anchors and empty wrappers between a heading and its subtitle do not break the link.
      if (node.textContent?.trim() && !node.closest('h1, h2, h3, h4, h5, h6, p')
        && !node.querySelector('h1, h2, h3, h4, h5, h6, p')) afterTitle = false;
      continue;
    }
    const text = node.textContent ?? '';
    const children = [...node.childNodes].filter(child => child.nodeType !== 3 || child.textContent!.trim());
    const emphasized = children.length === 1 && children[0].nodeType === 1
      && /^(em|i|b|strong|cite|small)$/.test((children[0] as Element).localName);
    const title = isTitleLine(text, { afterTitle, emphasized });
    node.classList.toggle(TITLE_PARAGRAPH_CLASS, title);
    // A run of short lines under a heading (a date, then a subtitle) stays with it.
    afterTitle = title && afterTitle;
  }
}

/** Keep the source text so switching the option off is lossless, including after reflow. */
export function modernizeDocument(doc: Document, enabled: boolean) {
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  for (
    let node = walker.nextNode() as Text | null;
    node;
    node = walker.nextNode() as Text | null
  ) {
    if (node.parentElement?.closest('script, style')) continue;
    if (!originals.has(node) && node.data.includes('ſ'))
      originals.set(node, node.data);
    const original = originals.get(node);
    if (original !== undefined) node.data = modernizeText(original, enabled);
  }
}
