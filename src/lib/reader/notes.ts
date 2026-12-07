import type { Book, Contents } from 'epubjs';
import { NotePreview } from './note-preview';
import { NoteBible } from './note-bible';
import { BiblePassages } from './bible-passages';
import { BiblePrefetch } from './bible-prefetch';
import { readerBibleProfile, bibleContextForSource } from './bible-profile';
import { inlineBibleLinks } from './inline-bible';
import type { NoteBibleReference, NoteBibleContext } from './bible-references';
const EPUB = 'http://www.idpf.org/2007/ops';
const BASE = 'https://epub.invalid';
const notePath = (path: string) => path.includes('/literae-notes/');

type CachedNote = { promise: Promise<Document>; ready: boolean };

/** Prepared notes for any book; only the active section and its neighbours preload. */
export class EpubNotes {
  private cache = new Map<string, CachedNote>();
  private links = new Map<string, string[]>();
  private context: string[] = [];
  private current = '';
  private pinned = new Set<string>();
  private dialog: HTMLDialogElement;
  private body: HTMLElement;
  private title: HTMLElement;
  private origin: HTMLAnchorElement | null = null;
  private sequence = 0;
  private passages = new BiblePassages();
  private prefetch = new BiblePrefetch();
  private bible: NoteBible;
  private profile: NoteBibleContext;
  private previewBible = new NoteBible({}, this.passages, this.prefetch);
  private preview: NotePreview;
  private inline = new WeakMap<Document, ReturnType<typeof inlineBibleLinks>>();
  constructor(private book: Book, private root: HTMLElement, private onToggle: (open: boolean) => void, private displayText: (text: string) => string = text => text) {
    this.preview = new NotePreview(root, () => this.previewBible.reset());
    this.profile = readerBibleProfile(root.dataset.bookId || '');
    this.bible = new NoteBible(this.profile, this.passages, this.prefetch);
    this.dialog = root.querySelector<HTMLDialogElement>('[data-reader="note-dialog"]')!;
    this.body = this.dialog.querySelector('[data-reader="note-body"]')!;
    this.title = this.dialog.querySelector('[data-reader="note-title"]')!;
    this.dialog.querySelector('button')!.onclick = () => this.dialog.close();
    this.dialog.onclick = event => { if (event.target === this.dialog) {
      const r = this.dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) this.dialog.close();
    } };
    this.dialog.onclose = () => { this.sequence++; this.bible.reset(); this.onToggle(false); this.origin?.focus({ preventScroll: true }); };
  }
  private resolve(href: string, source: string) {
    const url = new URL(href, BASE + this.book.resolve(source));
    if (url.origin !== BASE) throw new Error('Lien extérieur à l’EPUB');
    return { path: decodeURIComponent(url.pathname), id: decodeURIComponent(url.hash.slice(1)) };
  }
  private emit(name: string, detail: Record<string, unknown>) {
    this.root.dispatchEvent(new CustomEvent(`reader:${name}`, { detail, bubbles: true }));
  }
  private canonical(source: string) { return this.resolve('', source).path; }
  private document(path: string, source = '', reason = 'click'): Promise<Document> {
    let entry = this.cache.get(path);
    if (!entry) {
      const start = performance.now();
      entry = { promise: this.book.load(path).then(doc => doc as Document), ready: false };
      this.cache.set(path, entry);
      this.emit('notes-load', { path, source, reason, state: 'start', context: [...this.context] });
      const current = entry;
      entry.promise.then(() => {
        current.ready = true;
        if (this.cache.get(path) !== current) return;
        this.emit('notes-load', { path, source, reason, state: 'ready', elapsedMs: performance.now() - start });
        this.reportContext();
      }).catch(() => {
        if (this.cache.get(path) === current) this.cache.delete(path);
        this.emit('notes-load', { path, source, reason, state: 'error' });
      });
    } else {
      this.cache.delete(path);
      this.cache.set(path, entry);
    }
    // Keep the requested neighbourhood warm, plus a few recent note documents.
    const limit = Math.max(6, this.pinned.size);
    for (const key of this.cache.keys()) {
      if (this.cache.size <= limit) break;
      if (key !== path && !this.pinned.has(key)) this.cache.delete(key);
    }
    return entry.promise;
  }
  private reportContext() {
    this.emit('notes-context', {
      current: this.current, sources: this.context, paths: [...this.pinned],
      ready: [...this.pinned].filter(path => this.cache.get(path)?.ready), cached: [...this.cache.keys()],
    });
  }
  private refresh() {
    this.pinned = new Set(this.context.flatMap(source => this.links.get(source) || []));
    for (const source of this.context) {
      for (const path of this.links.get(source) || []) {
        void this.document(path, source, source === this.current ? 'current' : 'adjacent').catch(() => {});
      }
    }
    this.reportContext();
  }
  /** Recording a far-away rendered section never preloads its notes. */
  register(doc: Document, source: string) {
    const key = this.canonical(source);
    const paths = [...doc.querySelectorAll('link[rel~="literae-notes"]')].flatMap(link => {
      try { return [this.resolve(link.getAttribute('href') || '', source).path]; } catch { return []; }
    });
    this.links.set(key, [...new Set(paths)]);
    if (this.context.includes(key)) this.refresh();
  }
  setContext(current: string, nearby: string[]) {
    const sources = nearby.map(source => this.canonical(source));
    const key = this.canonical(current);
    if (key === this.current && sources.join('|') === this.context.join('|')) return;
    this.current = key;
    this.context = sources;
    this.refresh();
  }
  bind(contents: Contents, source: string) {
    contents.document.documentElement.dataset.readerSource = this.canonical(source);
    this.register(contents.document, source);
    const context = bibleContextForSource(this.profile, source);
    const links = inlineBibleLinks(contents.document, context, (ref, origin) => {
      this.origin = origin;
      void this.openReference(ref, context, origin);
    }, (event, ref, origin) => {
      if (this.dialog.open) return;
      this.preview.enter(event, origin, body => {
        this.previewBible.setContext(context);
        body.textContent = ref.label;
        return this.previewBible.enhance(body, ref, true);
      });
    }, () => this.preview.leave(), (ref, link) => {
      this.prefetch.watch(link, () => this.passages.preload(ref, context));
    });
    this.inline.set(contents.document, links);
    contents.on('resize', links.refresh);
    for (const anchor of contents.document.querySelectorAll('a[href*="literae-notes/"]')) {
      const href = anchor.getAttribute('href')!;
      this.prefetch.watch(anchor, async () => {
        const target = this.resolve(href, source);
        const cached = this.cache.get(target.path);
        if (!cached || !target.id) return;
        const doc = await cached.promise;
        const draft = document.createElement('div');
        this.copyNote(doc, target.id, target.path, draft);
        await this.bible.preloadNote(draft, bibleContextForSource(this.profile, target.path));
      });
    }
    const hover = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const anchor = (event.target as Element)?.closest?.('a[href*="literae-notes/"]') as HTMLAnchorElement | null;
      if (!anchor || this.dialog.open) return;
      let target;
      try { target = this.resolve(anchor.getAttribute('href')!, source); } catch { return; }
      if (!target.id) return;
      this.preview.enter(event, anchor, async (body, current) => {
        try {
          const doc = await this.document(target.path, source, 'hover');
          if (!current()) return;
          this.copyNote(doc, target.id, target.path, body);
          this.previewBible.setContext(bibleContextForSource(this.profile, target.path));
          await this.previewBible.enhance(body, undefined, true);
        } catch { if (current()) body.textContent = 'Ouvrez la note pour réessayer.'; }
      });
    };
    contents.document.addEventListener('pointerover', hover);
    contents.document.addEventListener('pointermove', hover);
    contents.document.addEventListener('pointerout', event => {
      if ((event.target as Element)?.closest?.('a[href*="literae-notes/"]')) this.preview.leave();
    });
    contents.document.addEventListener('pointerdown', () => this.preview.close());
    contents.document.addEventListener('keydown', event => { if (event.key === 'Escape') this.preview.close(); });
    contents.document.addEventListener('scroll', () => this.preview.close(), true);
    contents.document.addEventListener('click', event => {
      const anchor = (event.target as Element)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href')!;
      const semantic = anchor.getAttributeNS(EPUB, 'type')?.split(/\s+/).includes('noteref')
        || anchor.getAttribute('role') === 'doc-noteref';
      if (!semantic && !href.includes('literae-notes/')) return;
      let target;
      try { target = this.resolve(href, source); } catch { return; }
      if (!target.id) return;
      // Capture before EPUB.js' anchor onclick handler can navigate the rendition.
      event.preventDefault(); event.stopImmediatePropagation();
      this.origin = anchor;
      void this.open(target.path, target.id, anchor.textContent || '', anchor);
    }, true);
  }
  refreshInline(doc: Document) { this.inline.get(doc)?.refresh(); }
  private async openReference(ref: NoteBibleReference, context: NoteBibleContext, anchor: HTMLElement) {
    if (anchor.hasAttribute('aria-busy')) return;
    this.preview.close();
    const sequence = ++this.sequence;
    this.bible.reset();
    this.bible.setContext(context);
    const draft = document.createElement('div'); draft.textContent = ref.label;
    anchor.setAttribute('aria-busy', 'true');
    try { await this.bible.enhance(draft, ref, false, this.body); }
    finally { anchor.removeAttribute('aria-busy'); }
    if (sequence !== this.sequence || !anchor.ownerDocument.defaultView?.frameElement?.isConnected) return;
    this.present(draft, ref.label);
    this.emit('reference-opened', { reference: ref.label });
  }
  private present(draft: HTMLElement, title: string) {
    this.title.textContent = title;
    this.body.replaceChildren(...draft.childNodes);
    if (!this.dialog.open) { this.onToggle(true); this.dialog.showModal(); }
    this.body.scrollTop = 0;
  }
  private async open(path: string, id: string, label: string, anchor: HTMLElement) {
    if (anchor.hasAttribute('aria-busy')) return;
    this.preview.close();
    const sequence = ++this.sequence;
    this.bible.reset();
    this.bible.setContext(bibleContextForSource(this.profile, path));
    const start = performance.now();
    const cached = this.cache.get(path)?.ready === true;
    const title = `Note ${label.replace(/[\[\]]/g, '').trim()}`;
    const draft = document.createElement('div');
    anchor.setAttribute('aria-busy', 'true');
    try {
      const doc = await this.document(path);
      if (sequence !== this.sequence) return;
      this.copyNote(doc, id, path, draft);
      const elapsedMs = performance.now() - start;
      await this.bible.enhance(draft, undefined, false, this.body);
      if (sequence !== this.sequence) return;
      this.present(draft, title);
      this.emit('note-opened', { path, id, cached, elapsedMs });
    } catch {
      if (sequence === this.sequence) {
        draft.textContent = 'Cette note ne peut pas être chargée. Fermez puis réessayez.';
        this.present(draft, title);
      }
    } finally {
      anchor.removeAttribute('aria-busy');
    }
  }
  private copyNote(doc: Document, id: string, path: string, body: HTMLElement) {
    const anchor = doc.getElementById(id);
    const target = anchor?.closest('aside') || anchor;
    if (!target) throw new Error('Note absente');
    body.replaceChildren();
    // Copy text and a small set of formatting elements, without executable EPUB HTML.
    const allowed = new Set(['p','span','em','strong','b','i','u','sup','sub','br','ul','ol','li','blockquote','table','thead','tbody','tr','th','td','caption','abbr','small','a','section','aside','div']);
    const copy = (node: Node, parent: Node) => {
      if (node.nodeType === 3) { parent.appendChild(document.createTextNode(this.displayText(node.textContent || ''))); return; }
      if (node.nodeType !== 1) return;
      const el = node as Element, tag = el.localName.toLowerCase();
      if (['script','style','iframe','object','embed','form'].includes(tag) || el.classList.contains('mw-cite-backlink')) return;
      const out = allowed.has(tag) ? document.createElement(tag) : document.createElement('span');
      if (tag === 'a' && (el.getAttribute('role') === 'doc-backlink' || el.classList.contains('footnote-back') || el.classList.contains('backref') || (el.getAttribute('href') || '').includes('#cite_ref'))) return;
      if (tag === 'a') {
        const href = el.getAttribute('href') || '';
        try {
          const target = this.resolve(href, path);
          if (notePath(target.path) && target.id) {
            out.setAttribute('href', '#');
            out.addEventListener('click', event => { event.preventDefault(); void this.open(target.path, target.id, el.textContent || '', out); });
          }
        } catch {
          if (/^https?:\/\//i.test(href)) { out.setAttribute('href', href); out.setAttribute('target','_blank'); out.setAttribute('rel','noopener noreferrer'); }
        }
      }
      parent.appendChild(out);
      for (const child of el.childNodes) copy(child, out);
    };
    for (const child of target.childNodes) copy(child, body);
    for (const paragraph of body.querySelectorAll('p')) if (!paragraph.textContent?.trim() && !paragraph.children.length) paragraph.remove();
  }
  destroy() { this.preview.destroy(); this.previewBible.reset(); this.sequence++; if (this.dialog.open) this.dialog.close(); this.bible.reset(); this.prefetch.destroy(); this.passages.destroy(); this.origin = null; this.cache.clear(); this.links.clear(); this.context = []; this.pinned.clear(); }
}
