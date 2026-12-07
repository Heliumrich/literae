import { artworkBibleContext, findArtworkBibleReferences } from './artwork-bible-references';
import { NoteBible } from './note-bible';
import { BiblePassages } from './bible-passages';
import { BiblePrefetch } from './bible-prefetch';
import { NotePreview } from './note-preview';
import { referenceRange, referenceText } from './reference-dom';

export function initArtworkBible(notice: HTMLElement, dialog: HTMLDialogElement) {
  const map = referenceText(notice);
  const isProtected = (start: number, end: number) => map.nodes.some(node =>
    node.start < end && node.end > start && node.node.parentElement?.closest('a, button, code, pre'));
  const references = findArtworkBibleReferences(map.text).filter(ref => !isProtected(ref.start, ref.end));
  if (!references.length) return;

  const passages = new BiblePassages();
  const prefetch = new BiblePrefetch();
  const bible = new NoteBible(artworkBibleContext, passages, prefetch);
  const previewBible = new NoteBible(artworkBibleContext, passages, prefetch);
  const preview = new NotePreview(notice, () => previewBible.reset(), 'Aperçu du passage biblique');
  const title = dialog.querySelector<HTMLElement>('[data-reader="note-title"]')!;
  const body = dialog.querySelector<HTMLElement>('[data-reader="note-body"]')!;
  let origin: HTMLButtonElement | null = null;
  let opening = 0;

  dialog.querySelector('button')!.onclick = () => dialog.close();
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)
      dialog.close();
  };
  dialog.onclose = () => {
    bible.reset();
    origin?.focus({ preventScroll: true });
  };

  for (const ref of references.reverse()) {
    let prefix = map.text.slice(0, ref.start).match(/(?:[(\[]|«[\u00a0\u202f])$/u)?.[0] || '';
    let suffix = map.text.slice(ref.end).match(/^[)\]]*(?:[.,…]+|[\u00a0\u202f][?!:;»]+)?/u)?.[0] || '';
    if (prefix && isProtected(ref.start - prefix.length, ref.start)) prefix = '';
    if (suffix && isProtected(ref.end, ref.end + suffix.length)) suffix = '';
    const range = referenceRange(map, ref.start - prefix.length, ref.end + suffix.length);
    if (!range) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'reader-bible-reference';
    button.textContent = ref.label;
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', dialog.id);
    button.onclick = async () => {
      if (button.hasAttribute('aria-busy')) return;
      const sequence = ++opening;
      preview.close();
      bible.reset();
      button.setAttribute('aria-busy', 'true');
      title.textContent = ref.label;
      const draft = document.createElement('div');
      draft.textContent = ref.label;
      try { await bible.enhance(draft, ref, false, body); }
      finally { button.removeAttribute('aria-busy'); }
      if (opening !== sequence || !button.isConnected) return;
      origin = button;
      body.replaceChildren(...draft.childNodes);
      dialog.showModal();
      body.scrollTop = 0;
    };
    button.onpointerenter = event => {
      if (dialog.open) return;
      preview.enter(event, button, target => {
        target.textContent = ref.label;
        // For a chapter span the preview shows the first chapter.
        return previewBible.enhance(target, { ...ref, chapterEnd: undefined }, true);
      });
    };
    button.onpointerleave = () => preview.leave();
    const citation = document.createElement('span');
    citation.className = 'artwork-bible-citation';
    citation.append(prefix, button, suffix);
    range.deleteContents();
    range.insertNode(citation);
    prefetch.watch(button, () => passages.preload(ref, artworkBibleContext));
  }
}
