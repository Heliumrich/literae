import { bookTitle } from '../bible-ref';
import { findNoteBibleReferences, isBibleReferenceOnly, type NoteBibleReference, type NoteBibleContext } from './bible-references';
import { bibleTargets } from './bible-concordance';
import { catholicBibleBookTitle, biblePassageLocation } from './bible-heading';
import { referenceText, referenceRange, removeNotePrefix } from './reference-dom';
import { BiblePassages, inTarget } from './bible-passages';
import type { BiblePrefetch } from './bible-prefetch';

export class NoteBible {
  private generation = 0;
  private watched = new Set<Element>();
  constructor(private context: NoteBibleContext, private passages: BiblePassages, private prefetch: BiblePrefetch) {}
  setContext(context: NoteBibleContext) { this.context = context; }

  reset() {
    this.generation++;
    for (const element of this.watched) this.prefetch.forget(element);
    this.watched.clear();
  }

  private watch(element: Element, ref: NoteBibleReference, context: NoteBibleContext, chapter = false) {
    this.watched.add(element);
    this.prefetch.watch(element, () => this.passages.preload(ref, context, chapter), chapter);
  }

  private references(body: HTMLElement, context: NoteBibleContext, single?: NoteBibleReference) {
    if (!single) {
      const map = referenceText(body);
      if (context.noteHeadings === 'glaire') {
        const first = findNoteBibleReferences(map.text, context)[0];
        const colon = first && map.text.slice(first.end).match(/^\s*:\s*/);
        if (first && !map.text.slice(0, first.start).trim() && colon)
          removeNotePrefix(body, first.end + colon[0].length);
      } else if (context.noteHeadings === 'crampon') {
        const prefix = map.text.match(/^\s*(?:[IVXLCDM]+[.,]\s*)?\d+(?:[-–]\d+)?\.\s+/);
        if (prefix) removeNotePrefix(body, prefix[0].length);
      }
    }
    const map = referenceText(body), { text, nodes } = map;
    const refs = single ? [{ ...single, start: nodes[0].start, end: nodes[0].start + single.label.length }] : findNoteBibleReferences(text, context);
    const linked = (ref: NoteBibleReference) => nodes.some(n => n.start < ref.end && n.end > ref.start && n.node.parentElement?.closest('a[href]'));
    const automatic = isBibleReferenceOnly(text, refs) && refs.every(ref => referenceRange(map, ref.start, ref.end) && !linked(ref));
    return { map, refs, automatic, linked };
  }

  async preloadNote(body: HTMLElement, context: NoteBibleContext) {
    const { refs, automatic } = this.references(body, context);
    if (automatic) for (const ref of refs.slice(0, 3)) await this.passages.preload(ref, context);
  }

  async enhance(body: HTMLElement, single?: NoteBibleReference, preview = false, scrollBody = body) {
    const context = this.context;
    const { map, refs, automatic, linked } = this.references(body, context, single);
    const generation = this.generation;
    const panels = document.createElement('div');
    panels.className = 'reader-bible-passages';
    const activate: (() => Promise<void>)[] = [];
    // Reverse replacement keeps offsets valid, including several refs in one node.
    for (const [index, ref] of [...refs.entries()].reverse()) {
      const range = referenceRange(map, ref.start, ref.end);
      if (!range) continue;
      // Never nest an interactive reference inside an existing EPUB hyperlink.
      if (linked(ref)) continue;
      const button = document.createElement(ref.book ? 'button' : 'span');
      button.textContent = ref.label;
      range.deleteContents(); range.insertNode(button);
      if (!ref.book) continue;
      (button as HTMLButtonElement).type = 'button';
      button.className = 'reader-bible-reference';
      button.setAttribute('aria-expanded', 'false');
      const panel = document.createElement('section');
      panel.className = 'reader-bible-passage'; panel.hidden = true;
      panel.id = `reader-bible-${generation}-${index}`;
      button.setAttribute('aria-controls', panel.id);
      const heading = document.createElement('h3');
      heading.textContent = catholicBibleBookTitle(ref.book);
      const coordinates = document.createElement('p'); coordinates.className = 'reader-bible-location';
      const edition = document.createElement('p'); edition.className = 'reader-bible-edition'; edition.textContent = '';
      const targets = bibleTargets(ref);
      const content = document.createElement('div');
      const status = document.createElement('p'); status.className = 'reader-bible-status'; status.setAttribute('role', 'status');
      const action = document.createElement('button'); action.type = 'button'; action.className = 'reader-button';
      const jump = document.createElement('button'); jump.type = 'button'; jump.className = 'reader-bible-jump';
      jump.textContent = 'Aller au passage cité'; jump.hidden = true;
      panel.append(heading, coordinates, edition, ...(preview ? [] : [jump]), content, status, ...(preview ? [] : [action]));
      panels.prepend(panel);
      let initial: Promise<void> | undefined, loading = false, wholeChapter = false;
      const scrollToReference = () => {
        const cited = content.querySelector<HTMLElement>('.reader-bible-cited');
        const target = cited || panel, style = getComputedStyle(scrollBody);
        const top = scrollBody.scrollTop + target.getBoundingClientRect().top - scrollBody.getBoundingClientRect().top
          - parseFloat(style.paddingTop);
        // A citation near the chapter's end needs enough trailing room to reach
        // the top. A short chapter may grow the modal up to its CSS max-height.
        const padding = style.boxSizing === 'content-box' ? parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) : 0;
        const height = Math.max(scrollBody.clientHeight, (parseFloat(style.maxHeight) || 0) + padding);
        const missing = top - (scrollBody.scrollHeight - height);
        if (cited && missing > 0) panel.style.paddingBottom = `${parseFloat(getComputedStyle(panel).paddingBottom) + Math.ceil(missing)}px`;
        // Scroll only the modal, leaving the book and its bookmark untouched.
        scrollBody.scrollTop = top;
      };
      const show = async (whole: boolean, switching = false) => {
        if (loading || generation !== this.generation) return;
        if (whole) this.prefetch.forget(panel);
        loading = true;
        panel.setAttribute('aria-busy', 'true');
        action.setAttribute('aria-busy', 'true');
        button.setAttribute('aria-busy', 'true');
        status.classList.add('sr-only');
        status.textContent = whole ? 'Chapitre en cours de chargement…' : 'Verset en cours de chargement…';
        try {
          const passage = await this.passages.load(targets, whole, context);
          if (generation !== this.generation) return;
          const verses = passage.verses;
          wholeChapter = whole;
          panel.style.paddingBottom = '';
          coordinates.textContent = biblePassageLocation(targets, whole);
          edition.textContent = passage.name + (passage.code === 'FIL' && context.translation && context.translation !== 'FIL' ? ' (traduction de secours)' : '');
          if (ref.numbering === 'hebrew') edition.textContent += ` · Correspondance : ${bookTitle(ref.book!)} ${targets.map(t => `${t.chapter}${t.ranges.length ? ':' + t.ranges.map(r => r.first === r.last ? r.first : `${r.first}–${r.last}`).join(', ') : ''}`).join(' ; ')}`;
          const chapterView = whole || !ref.ranges.length;
          content.replaceChildren(...verses.map((verse, index) => {
            const p = document.createElement('p');
            p.dataset.verse = String(verse.verse);
            if (whole && targets.some(target => inTarget(verse, target))) p.className = 'reader-bible-cited';
            if (chapterView) {
              const number = document.createElement('sup'); number.textContent = targets.length > 1 ? `${verse.chapter}:${verse.verse}` : String(verse.verse);
              p.append(number, document.createTextNode(' ' + verse.text));
            } else {
              p.textContent = (index === 0 ? '«\u00a0' : '') + verse.text + (index === verses.length - 1 ? '\u00a0»' : '');
            }
            return p;
          }));
          status.textContent = '';
          jump.hidden = !automatic || !whole || !ref.ranges.length;
          action.textContent = whole ? 'Revenir au passage cité' : targets.length > 1 ? 'Lire les chapitres entiers' : 'Lire le chapitre entier';
          action.onclick = () => { void show(!whole, true); };
          if (switching) scrollBody.scrollTop = 0;
        } catch {
          if (generation !== this.generation) return;
          status.classList.remove('sr-only');
          status.textContent = 'Ce passage n’est pas disponible. Vérifiez votre connexion ou la référence de l’édition.';
          action.textContent = 'Réessayer'; action.onclick = () => { void show(whole, switching); };
        } finally {
          if (generation === this.generation) {
            loading = false;
            panel.setAttribute('aria-busy', 'false');
            action.removeAttribute('aria-busy');
            button.removeAttribute('aria-busy');
            action.hidden = !ref.ranges.length && status.classList.contains('sr-only');
            if (!preview && ref.ranges.length && !wholeChapter && !status.textContent) this.watch(panel, ref, context, true);
          }
        }
      };
      jump.onclick = scrollToReference;
      const open = () => initial ??= show(false).then(() => {
        if (generation !== this.generation) return;
        panel.hidden = false;
        button.setAttribute('aria-expanded', 'true');
      });
      button.onclick = async () => {
        await open();
        if (generation === this.generation) scrollToReference();
      };
      if (!automatic) this.watch(button, ref, context);
      activate.unshift(open);
    }
    if (panels.childElementCount) {
      if (automatic) {
        panels.classList.add('reader-bible-passages-only');
        body.replaceChildren(panels);
      } else body.append(panels);
    }
    if (automatic) await Promise.all(activate.map(open => open()));
  }
}
