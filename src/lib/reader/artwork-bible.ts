import { artworkBibleContext, findArtworkBibleReferences } from './artwork-bible-references';
import { NoteBible } from './note-bible';
import { NotePreview } from './note-preview';
import { referenceRange, referenceText } from './reference-dom';

export function initArtworkBible(notice: HTMLElement, dialog: HTMLDialogElement) {
  const map = referenceText(notice);
  const references = findArtworkBibleReferences(map.text).filter(ref => !map.nodes.some(node =>
    node.start < ref.end && node.end > ref.start && node.node.parentElement?.closest('a, button, code, pre')));
  if (!references.length) return;

  const bible = new NoteBible(artworkBibleContext);
  const previewBible = new NoteBible(artworkBibleContext);
  const preview = new NotePreview(notice, () => previewBible.reset(), 'Aperçu du passage biblique', 'Chargement du passage…');
  const title = dialog.querySelector<HTMLElement>('[data-reader="note-title"]')!;
  const body = dialog.querySelector<HTMLElement>('[data-reader="note-body"]')!;
  let origin: HTMLButtonElement | null = null;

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
    const range = referenceRange(map, ref.start, ref.end);
    if (!range) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'reader-bible-reference';
    button.textContent = ref.label;
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', dialog.id);
    button.onclick = () => {
      preview.close();
      bible.reset();
      origin = button;
      title.textContent = ref.label;
      body.textContent = ref.label;
      dialog.showModal();
      bible.enhance(body, ref);
      body.scrollTop = 0;
    };
    button.onpointerenter = event => {
      if (dialog.open) return;
      preview.enter(event, button, target => {
        target.textContent = ref.label;
        // For a chapter span the preview shows the first chapter.
        previewBible.enhance(target, { ...ref, chapterEnd: undefined }, true);
      });
    };
    button.onpointerleave = () => preview.leave();
    range.deleteContents();
    range.insertNode(button);
  }
}
