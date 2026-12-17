import type { Book, Contents, Location, Rendition } from 'epubjs';
import { EpubNotes } from './notes';
import { bibleContextForSource, readerBibleProfile } from './bible-profile';
import { ReaderToc } from './toc';
import { markTitleLines, modernizeDocument, modernizeText } from './text';
import type Section from 'epubjs/types/section';
import type { BookEdition } from '../books';
import { mountSpeechControls } from '../tts/controls';
import type { SpeechChunk, SpeechState } from '../tts/player';
import { highlightSpeech, parseSpeechPosition, readerSpeechContent, readerSpeechChunks, speechPositionKey, type SpeechPosition, type SpeechSpan } from './speech';
import { PALETTES, SETTINGS_KEY, parseSettings, readerCss, speechBlockSelector } from './preferences';
import { lastEditionKey, legacyProgressForFile, parseProgress, progressKey, type ReadingProgress } from './progress';

type SectionView = { index: number; element: HTMLElement; displayed: boolean; expand(): void; contents?: Contents };
// EPUB.js exposes these at runtime but omits them from its declaration files.
type ContinuousRendition = Rendition & { manager: { container: HTMLElement; scrollTo(x: number, y: number, silent?: boolean): void; fill(): Promise<void>; views: { all(): SectionView[] }; q: Rendition['q'] } };

function readLocal(key: string, previousKey?: string): unknown {
  try { return JSON.parse(localStorage.getItem(key) ?? (previousKey ? localStorage.getItem(previousKey) : null) ?? 'null'); }
  catch { return null; }
}
function writeLocal(key: string, value: unknown): boolean {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

async function initReader(root: HTMLElement) {
  const el = <T extends HTMLElement>(name: string) => root.querySelector<T>(`[data-reader="${name}"]`)!;
  const viewport = el<HTMLDivElement>('viewport');
  const selectEdition = el<HTMLSelectElement>('edition');
  const toc = new ReaderToc(root, href => { void navigate(() => displayChapter(href)); });
  const previous = el<HTMLButtonElement>('previous');
  const next = el<HTMLButtonElement>('next');
  const message = el<HTMLDivElement>('message');
  const error = el<HTMLParagraphElement>('error');
  const progressLabel = el<HTMLParagraphElement>('progress');
  const editions: BookEdition[] = JSON.parse(root.dataset.editions || '[]');
  const editionKey = lastEditionKey(root.dataset.bookId!);
  let settings = parseSettings(readLocal(SETTINGS_KEY));
  let bookmark: ReadingProgress | null = null;
  let book: Book | undefined;
  let notes: EpubNotes | undefined;
  let rendition: ContinuousRendition | undefined;
  let sections: Section[] = [];
  const savedEdition = readLocal(editionKey);
  let selected = editions.find(edition => edition.id === savedEdition || edition.previousReaderId === savedEdition) || editions[0];
  let epoch = 0;
  let controller: AbortController | undefined;
  let openingTask: Promise<void> = Promise.resolve();
  let canSave = false;
  let settingsTimer = 0;
  let settingsEpoch = 0;
  let navigationEpoch = 0;
  let navigationController: AbortController | undefined;
  let storageAvailable = true;
  const prefetched = new Set<number>();
  const speechContent = new WeakMap<Document, ReturnType<typeof readerSpeechContent>>();
  const bibleProfile = readerBibleProfile(root.dataset.bookId || '');
  type AudioPart = SpeechSpan & { section: Section };
  type Listening = { active: ContinuousRendition; started: boolean; part?: AudioPart };
  let audioBookmark: SpeechPosition | null = null;
  let listening: Listening | undefined;
  let returningToText = false;
  let choosingParagraph = false;
  let audioSequence = 0;
  let audioPhase: SpeechState['phase'] = 'idle';
  let clearHighlight: (() => void) | undefined;
  const speech = mountSpeechControls(el('speech'), {
    onStart: resume => {
      if (!canSave || returningToText) return;
      if (resume && audioBookmark) { listen(audioBookmark); return; }
      choosingParagraph = !choosingParagraph;
      refreshSpeechSelection();
      if (choosingParagraph) viewport.scrollIntoView({ block: 'nearest' });
    },
    onReset: () => {
      audioBookmark = null;
      writeLocal(speechPositionKey(selected.id), null);
      choosingParagraph = false;
      speech.setResumeAvailable(false);
      speech.stop();
    },
    onState: speechStateChanged,
  });
  window.addEventListener('pagehide', stopListening);

  function refreshSpeechSelection() {
    const active = audioPhase === 'loading' || audioPhase === 'playing' || audioPhase === 'paused';
    const enabled = active || choosingParagraph;
    speech.setSelectionMode(enabled);
    for (const view of rendition?.manager?.views.all() ?? []) {
      view.contents?.document.documentElement.toggleAttribute('data-speech-seek', enabled);
    }
  }

  function contentFor(doc: Document, href: string) {
    let content = speechContent.get(doc);
    if (!content) {
      content = readerSpeechContent(doc, bibleContextForSource(bibleProfile, href));
      speechContent.set(doc, content);
    }
    return content;
  }

  function clearSpeechHighlight() {
    clearHighlight?.();
    clearHighlight = undefined;
  }

  function stopListening() {
    listening = undefined;
    choosingParagraph = false;
    clearSpeechHighlight();
    speech.stop();
  }

  function speechStateChanged(state: SpeechState) {
    const session = listening, previousPhase = audioPhase;
    audioPhase = state.phase;
    refreshSpeechSelection();
    if (!session) return;
    if (state.phase === 'loading') session.started = true;
    if (state.phase === 'playing' && previousPhase === 'paused' && session.part) {
      void followSpeech(session, session.part, true);
    }
    if ((state.phase === 'idle' || state.phase === 'error') && session.started) {
      listening = undefined;
      clearSpeechHighlight();
      void returnToText(session.active);
    }
  }

  async function returnToText(active: ContinuousRendition) {
    returningToText = true;
    const currentEpoch = epoch;
    const saved = bookmark;
    const section = book?.spine.get(saved?.cfi);
    let rendered: ((section: Section) => void) | undefined;
    try {
      if (!saved || !section || !positionText(active, section, saved.cfi)) {
        const displayed = new Promise<void>(resolve => {
          rendered = renderedSection => { if (renderedSection.index === section?.index) resolve(); };
          active.on('rendered', rendered);
        });
        // The chapter can already be visible while the continuous manager
        // is still filling neighbouring views and waiting to resolve display().
        await Promise.race([restorePosition(saved, active), displayed]);
        await nextFrame();
        if (currentEpoch === epoch && saved && section) positionText(active, section, saved.cfi);
      }
      if (currentEpoch !== epoch || active !== rendition) return;
      // EPUB.js returns a full Location for the continuous manager.
      const location = active.currentLocation() as unknown as Location | undefined;
      if (location?.start && location.start.href === section?.href) saveLocation(location);
    }
    catch (error) { console.error('Reprise de la lecture du texte', error); }
    finally {
      if (rendered) active.off('rendered', rendered);
      if (currentEpoch === epoch && active === rendition) {
        returningToText = false;
        void active.reportLocation();
      }
    }
  }

  function listen(saved: SpeechPosition) {
    const active = rendition;
    const currentBook = book;
    if (!active || !currentBook || !canSave || returningToText) return;
    choosingParagraph = false;
    clearSpeechHighlight();
    const start = sections.findIndex(section => section.href === saved.href);
    if (start < 0) return;
    const readingSections = sections.slice(start);
    const engine = speech.engine;
    const fileId = selected.id;
    const session: Listening = listening = { active, started: false };

    async function* chunks(currentBook: Book): AsyncGenerator<SpeechChunk> {
      for (const section of readingSections) {
        if (listening !== session) return;
        if (/(?:titlepage[^/]*\.xhtml|(?:^|\/)literae-notes\/)/iu.test(section.href)) continue;
        const contents = session.active.manager.views.all().find(view => view.index === section.index && view.displayed)?.contents?.document;
        // Use the detached chapter if EPUB.js has not rendered its iframe yet.
        const doc = contents || (await section.load(currentBook.load.bind(currentBook))).ownerDocument;
        if (listening !== session) return;
        if (!doc) continue;
        const content = contentFor(doc, section.href);
        const offset = saved.href === section.href && saved.offset < content.text.length ? saved.offset : 0;
        for (const { text, start, end, pauseBefore } of readerSpeechChunks(content, offset, engine)) {
          const part = { section, start, end };
          if (!session.part) {
            session.part = part;
            await followSpeech(session, part, true);
            if (listening !== session) return;
          }
          yield { text, pauseBefore, position: { href: section.href, start, end }, onStart: () => {
            if (listening !== session) return;
            const farthest = audioBookmark ? currentBook.spine.get(audioBookmark.href)?.index : undefined;
            if (!audioBookmark || farthest === undefined || section.index > farthest || section.index === farthest && start > audioBookmark.offset) {
              audioBookmark = { href: section.href, offset: start };
              writeLocal(speechPositionKey(fileId), audioBookmark);
              speech.setResumeAvailable(true);
            }
            session.part = part;
            void followSpeech(session, part, false);
          } };
        }
      }
    }
    void speech.play(chunks(currentBook), 'book:' + ++audioSequence);
  }

  function chooseSpeechParagraph(event: MouseEvent, doc: Document, href: string) {
    if ((!listening && !choosingParagraph) || !canSave || event.defaultPrevented
      || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target as Element;
    if (!target.closest || target.closest('a, button, input, select, textarea') || doc.getSelection()?.type === 'Range') return;
    const paragraph = target.closest(speechBlockSelector);
    if (!paragraph) return;
    const content = contentFor(doc, href);
    const first = content.runs.find(run => run.block === paragraph && content.text.slice(run.start, run.end).trim());
    if (first && !speech.replayRecent(href, first.start)) listen({ href, offset: first.start });
  }

  async function followSpeech(session: Listening, part: AudioPart, first: boolean) {
    const { active } = session;
    const findView = () => active.manager.views.all().find(view => view.index === part.section.index && view.displayed && view.contents);
    clearSpeechHighlight();
    try {
      if (!findView()) {
        await active.display(part.section.href);
        await nextFrame();
      }
      if (listening !== session || session.part !== part) return;
      const view = findView();
      const doc = view?.contents?.document, frame = view?.element.querySelector('iframe');
      if (!doc || !frame) return;
      const highlighted = highlightSpeech(contentFor(doc, part.section.href), part);
      if (!highlighted) return;
      clearSpeechHighlight();
      clearHighlight = highlighted.clear;
      const container = active.manager.container;
      const inset = Math.min(56, container.clientHeight * .12);
      const rects = highlighted.range.getClientRects();
      if (rects.length) {
        const frameTop = frame.getBoundingClientRect().top - container.getBoundingClientRect().top;
        const top = frameTop + rects[0].top;
        const bottom = frameTop + rects[rects.length - 1].bottom;
        if (top < 0 || bottom > container.clientHeight && top > inset) {
          container.scrollTop += top - inset;
        }
      }
      if (first) {
        const bounds = viewport.getBoundingClientRect();
        const visibleHeight = window.visualViewport?.height ?? window.innerHeight;
        if (bounds.bottom < 100 || bounds.top > visibleHeight - Math.min(220, bounds.height / 2)) {
          viewport.scrollIntoView({ block: 'center' });
        }
      }
    } catch (error) { console.error('Navigation de la lecture audio', error); }
  }

  const dark = () => document.documentElement.dataset.theme === 'dark';
  function styleDocument(contents: Contents) {
    const doc = contents.document;
    let style = doc.getElementById('literae-reader-style');
    if (!style) {
      style = doc.createElement('style');
      style.id = 'literae-reader-style';
      doc.head.appendChild(style);
    }
    const cover = /(?:^|\/)titlepage\.xhtml(?:[?#]|$)/i.test(doc.URL)
      || !!doc.querySelector('meta[name="calibre:cover"][content="true"], .literae-cover')
      || sections.some(section => section.index === contents.sectionIndex && /(?:^|\/)titlepage\.xhtml$/i.test(section.href));
    // Graphic pages retain their own typography and colours. Their viewport must
    // have a real height before EPUB.js measures absolutely positioned content.
    style.textContent = cover ? `
      html, body { height: ${viewport.clientHeight}px !important; min-height: ${viewport.clientHeight}px !important;
        margin: 0 !important; padding: 0 !important; max-width: none !important; }
      /* EPUB.js adjustImages can measure an empty body and inject max-height:0!important.
         Cover artwork has its own full-height layout, outside column image fitting. */
      html body svg, html body .literae-cover img { max-height: none !important; max-width: 100% !important; }
      html body .literae-cover img { height: 100% !important; object-fit: contain; }
      .literae-cover { height: 100%; position: relative; }
    ` : readerCss(settings, dark(), location.origin);
    modernizeDocument(doc, settings.modernize);
    markTitleLines(doc);
    doc.documentElement.toggleAttribute('data-speech-seek', !!listening || choosingParagraph);
    notes?.refreshInline(doc);
    doc.documentElement.lang ||= 'fr';
  }
  function updatePalette() {
    const palette = PALETTES[settings.palette === 'auto' ? dark() ? 'night' : 'cream' : settings.palette];
    root.style.setProperty('--reader-bg', palette.bg);
    root.style.setProperty('--reader-fg', palette.fg);
  }
  function showSettings() {
    for (const name of ['font', 'size', 'margin', 'palette'] as const) el<HTMLInputElement | HTMLSelectElement>(name).value = String(settings[name]);
    el<HTMLInputElement>('justify').checked = settings.justify;
    el<HTMLInputElement>('hyphenate').checked = settings.hyphenate;
    el<HTMLInputElement>('modernize').checked = settings.modernize;
    el<HTMLInputElement>('indent').checked = settings.indent;
    el<HTMLOutputElement>('size-label').value = `${settings.size} px`;
    el<HTMLOutputElement>('margin-label').value = `${settings.margin} px`;
    updatePalette();
  }
  function fail() {
    error.hidden = false;
    error.querySelector('span')!.textContent = 'Le livre n’a pas pu être chargé. Vérifiez votre connexion puis réessayez.';
    message.textContent = '';
    viewport.setAttribute('aria-busy', 'false');
  }
  /** Keep the neighbouring XHTML parsed; EPUB.js manages nearby rendered frames. */
  function preloadNeighbours(index: number) {
    const currentBook = book;
    if (!currentBook) return;
    const position = sections.findIndex(section => section.index === index);
    const neighbours = sections.slice(Math.max(0, position - 1), position + 2);
    const nearby = new Set(neighbours.map(section => section.index));
    if (position >= 0) notes?.setContext(sections[position].href, neighbours.map(section => section.href));
    for (const section of sections.filter(section => nearby.has(section.index))) {
      if (prefetched.has(section.index)) continue;
      prefetched.add(section.index);
      Promise.resolve(section.load(currentBook.load.bind(currentBook))).catch(() => prefetched.delete(section.index));
    }
    const rendered = new Set(rendition?.manager.views.all().filter(view => view.displayed).map(view => view.index));
    for (const old of prefetched) {
      if (!nearby.has(old) && !rendered.has(old)) {
        sections.find(section => section.index === old)?.unload();
        prefetched.delete(old);
      }
    }
  }
  function saveLocation(location: Location) {
    if (!canSave || !location.start?.cfi || !rendition) return;
    const index = location.start.index;
    const view = rendition.manager.views.all().find(view => view.index === index && view.displayed);
    const bounds = view?.element.getBoundingClientRect();
    const top = rendition.manager.container.getBoundingClientRect().top;
    const fraction = bounds?.height ? Math.max(0, Math.min(.999, (top - bounds.top) / bounds.height)) : 0;
    if (!listening && !returningToText) {
      bookmark = { cfi: location.start.cfi, updated: Date.now() };
      storageAvailable = writeLocal(progressKey(selected.id), bookmark);
    }
    const percent = Math.min(100, Math.round((index + fraction) / Math.max(1, sections.length) * 100));
    progressLabel.textContent = `${percent} %${storageAvailable ? '' : ' · Sauvegarde indisponible'}`;
    previous.disabled = location.atStart;
    next.disabled = location.atEnd;
    toc.setCurrent(location.start.href);
    preloadNeighbours(index);
  }

  async function restorePosition(progress: ReadingProgress | null, active: ContinuousRendition) {
    if (!progress) { await active.display(); return; }
    try {
      const section = book?.spine.get(progress.cfi);
      await active.display(progress.cfi);
      await nextFrame();
      if (section) positionText(active, section, progress.cfi);
    }
    catch { await active.display(); } // A replaced EPUB may invalidate its old CFI.
  }

  function positionText(active: ContinuousRendition, section: Section, cfi: string) {
    if (active !== rendition) return false;
    const view = active.manager.views.all().find(view => view.index === section.index && view.contents);
    const frame = view?.element.querySelector('iframe');
    if (!view?.contents || !frame) return false;
    const rect = view.contents.range(cfi)?.getClientRects()[0];
    const container = active.manager.container;
    const delta = frame.getBoundingClientRect().top + (rect?.top || 0) - container.getBoundingClientRect().top;
    if (Math.abs(delta) > 1) container.scrollTop += delta;
    toc.setCurrent(section.href);
    return true;
  }

  function requestEdition(id: string) {
    canSave = false;
    returningToText = false;
    stopListening();
    speech.setResumeAvailable(false);
    navigationController?.abort();
    const requested = editions.find(edition => edition.id === id);
    if (requested) el<HTMLAnchorElement>('download').href = requested.downloadUrl;
    const currentEpoch = ++epoch;
    controller?.abort();
    window.clearTimeout(settingsTimer);
    settingsEpoch++;
    // EPUB.js starts its rendition asynchronously. Finish that work before destroying
    // it, so rapid switches cannot start a rendition whose book was already released.
    openingTask = openingTask.then(async () => {
      if (currentEpoch === epoch) await openEdition(id, currentEpoch);
    });
    return openingTask;
  }

  async function openEdition(id: string, currentEpoch: number) {
    const requested = editions.find(edition => edition.id === id);
    if (!requested) return;
    controller = new AbortController();
    // A switch releases the old rendition and cancels any in-flight download.
    rendition?.q.stop();
    rendition?.manager?.q.stop();
    notes?.destroy();
    notes = undefined;
    book?.destroy();
    book = undefined;
    rendition = undefined;
    viewport.replaceChildren();
    prefetched.clear();
    selected = requested;
    bookmark = parseProgress(readLocal(progressKey(selected.id), selected.previousReaderId && progressKey(selected.previousReaderId)))
      || legacyProgressForFile(readLocal(`literae-book-progress-v1:${root.dataset.bookId}`), selected.id);
    selectEdition.value = id;
    toc.loading();
    previous.disabled = next.disabled = true;
    el<HTMLAnchorElement>('download').href = selected.downloadUrl;
    error.hidden = true;
    message.textContent = 'Ouverture du livre…';
    viewport.setAttribute('aria-busy', 'true');
    let openingBook: Book | undefined;
    try {
      const [{ default: ePub }, response] = await Promise.all([
        import('epubjs'), fetch(selected.url, { signal: controller.signal, mode: 'cors', credentials: 'omit' }),
      ]);
      if (!response.ok) throw new Error(`EPUB HTTP ${response.status}`);
      const buffer = await response.arrayBuffer();
      if (currentEpoch !== epoch) return;
      openingBook = ePub();
      await openingBook.open(buffer);
      await openingBook.ready;
      if (currentEpoch !== epoch) { openingBook.destroy(); return; }
      book = openingBook;
      notes = new EpubNotes(book, root, open => {
        if (currentEpoch !== epoch) return;
        canSave = !open;
        if (!open && rendition) {
          rendition.resize(viewport.clientWidth, viewport.clientHeight);
        }
      }, text => modernizeText(text, settings.modernize));
      const currentNotes = notes;
      book.spine.hooks.content.register((doc: Document, section: Section) => { currentNotes.register(doc, section.href); });
      sections = [];
      book.spine.each((section: Section) => { if (section.linear) sections.push(section); });
      if (!sections.length) throw new Error('EPUB sans texte');
      const navigation = (await book.loaded.navigation).toc;
      toc.setItems(navigation.length ? navigation : sections.map((section, index) => ({
        id: `section-${index}`, href: section.href, label: `Section ${index + 1}`, subitems: [], parent: undefined,
      })), selected.id);
      const active = book.renderTo(viewport, {
        manager: 'continuous', flow: 'scrolled', spread: 'none', width: viewport.clientWidth, height: viewport.clientHeight,
        resizeOnOrientationChange: false,
        allowScriptedContent: false,
      }) as ContinuousRendition;
      rendition = active;
      active.hooks.content.register((contents: Contents) => {
        if (currentEpoch !== epoch) return;
        styleDocument(contents);
        const source = sections.find(section => section.index === contents.sectionIndex)?.href;
        if (source) {
          notes?.bind(contents, source);
          const doc = contents.document;
          doc.addEventListener('click', event => chooseSpeechParagraph(event, doc, source));
        }
        contents.on('keydown', onKeydown);
      });
      active.on('rendered', (_section: Section, view: { iframe?: HTMLIFrameElement }) => {
        if (currentEpoch === epoch && view.iframe) {
          view.iframe.title = `Texte de ${root.closest('article')?.querySelector('h1')?.textContent || 'l’ouvrage'}`;
        }
      });
      active.on('relocated', (location: Location) => { if (currentEpoch === epoch) saveLocation(location); });
      await restorePosition(bookmark, active);
      if (currentEpoch !== epoch) return;
      // EPUB.js fills before content hooks finish sizing a full-height cover.
      // Re-measure, then fill its neighbour buffer before allowing touch scrolling.
      for (const view of active.manager.views.all()) if (view.contents) view.expand();
      await active.manager.fill();
      if (currentEpoch !== epoch) return;
      audioBookmark = parseSpeechPosition(readLocal(speechPositionKey(selected.id), selected.previousReaderId && speechPositionKey(selected.previousReaderId)));
      if (audioBookmark && !sections.some(section => section.href === audioBookmark?.href)) audioBookmark = null;
      speech.setResumeAvailable(!!audioBookmark);
      canSave = true;
      writeLocal(editionKey, selected.id);
      viewport.setAttribute('aria-busy', 'false');
      message.textContent = '';
      await active.reportLocation();
    } catch (cause) {
      if (currentEpoch !== epoch) { openingBook?.destroy(); return; }
      console.error('Ouverture EPUB impossible', cause);
      fail();
    }
  }

  async function navigate(action: () => Promise<unknown>) {
    if (!rendition || !canSave || returningToText) return;
    const active = rendition, wasListening = !!listening;
    if (wasListening) returningToText = true;
    stopListening();
    error.hidden = true;
    message.textContent = '';
    try { await action(); } catch { fail(); }
    finally {
      if (wasListening && active === rendition) {
        returningToText = false;
        void active.reportLocation();
      }
    }
  }
  /** EPUB.js resolves display before injected typography has finished resizing its frames. */
  async function displayChapter(href: string) {
    const active = rendition!, openingEpoch = epoch, navigation = ++navigationEpoch;
    navigationController?.abort();
    const input = navigationController = new AbortController();
    const cancelled = new Promise<void>(resolve => input.signal.addEventListener('abort', () => resolve(), {once: true}));
    const watchInput = (target: EventTarget) => {
      for (const name of ['wheel', 'touchstart', 'keydown', 'pointerdown']) target.addEventListener(name, () => input.abort(), {signal: input.signal, passive: true});
    };
    watchInput(viewport);
    try {
      await active.display(href);
      const section = book!.spine.get(href);
      const targetView = section && active.manager.views.all().find(view => view.index === section.index && view.contents);
      const targetDoc = targetView?.contents?.document;
      if (!targetDoc || input.signal.aborted) return;
      watchInput(targetDoc);
      // Adjacent views may be discarded while their FontFaceSet is loading;
      // waiting on those detached documents would never finish.
      void targetDoc.body.offsetHeight;
      await Promise.race([targetDoc.fonts.ready, cancelled]);
      if (input.signal.aborted || active !== rendition || openingEpoch !== epoch || navigation !== navigationEpoch) return;
      for (const view of active.manager.views.all()) if (view.contents) view.expand();
      await nextFrame();
      await nextFrame();
      if (input.signal.aborted || active !== rendition || openingEpoch !== epoch || navigation !== navigationEpoch) return;
      const view = active.manager.views.all().find(view => view.index === section.index && view.contents);
      const doc = view?.contents?.document;
      const frame = view?.element.querySelector('iframe');
      if (!doc || !frame) return;
      const id = decodeURIComponent(href.split('#')[1] || '');
      const target = id ? doc.getElementById(id) : null;
      if (id && !target) return;
      const container = active.manager.container;
      const delta = frame.getBoundingClientRect().top + (target?.getBoundingClientRect().top || 0) - container.getBoundingClientRect().top;
      // A silent no-op leaves EPUB.js waiting for a scroll event that never fires,
      // causing it to ignore the next real scroll and miss the next section.
      if (Math.abs(delta) > .5) active.manager.scrollTo(container.scrollLeft, container.scrollTop + delta, false);
      await active.reportLocation();
      root.dispatchEvent(new CustomEvent('reader:chapter-positioned', {detail: {href}, bubbles: true}));
    } finally { input.abort(); if (navigationController === input) navigationController = undefined; }
  }

  function onKeydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    if (event.altKey || event.ctrlKey || event.metaKey || target?.closest('input,select,textarea,button,[contenteditable]')) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      navigationController?.abort();
      void navigate(() => event.key === 'ArrowRight' ? rendition!.next() : rendition!.prev());
    }
  }

  /** Preserve the visible passage when typography or the automatic theme changes. */
  function applySettings() {
    showSettings();
    writeLocal(SETTINGS_KEY, settings);
    window.clearTimeout(settingsTimer);
    const currentEpoch = ++settingsEpoch;
    const saved = listening ? null : bookmark;
    settingsTimer = window.setTimeout(async () => {
      const active = rendition;
      if (!active || viewport.getAttribute('aria-busy') === 'true') return;
      canSave = false;
      try {
        const views = active.manager.views.all().filter(view => view.contents);
        for (const view of views) styleDocument(view.contents!);
        await nextFrame();
        await Promise.all(views.map(view => view.contents!.document.fonts.ready));
        if (currentEpoch !== settingsEpoch || active !== rendition) return;
        active.resize(viewport.clientWidth, viewport.clientHeight);
        if (listening?.part) await followSpeech(listening, listening.part, false);
        else if (saved) await active.display(saved.cfi);
      } catch { /* A section may disappear as the continuous reader trims its frames. */ }
      finally {
        if (currentEpoch === settingsEpoch && active === rendition) {
          canSave = true;
          void active.reportLocation();
        }
      }
    }, 160);
  }

  for (const name of ['font', 'size', 'margin', 'palette', 'justify', 'hyphenate', 'modernize', 'indent'] as const) {
    el<HTMLInputElement | HTMLSelectElement>(name).addEventListener('input', () => {
      settings = parseSettings({ ...settings, [name]: name === 'justify' || name === 'hyphenate' || name === 'modernize' || name === 'indent' ? el<HTMLInputElement>(name).checked
        : name === 'size' || name === 'margin' ? Number(el<HTMLInputElement>(name).value) : el<HTMLSelectElement>(name).value });
      applySettings();
    });
  }
  selectEdition.addEventListener('change', () => { void requestEdition(selectEdition.value); });
  previous.addEventListener('click', () => { navigationController?.abort(); void navigate(() => rendition!.prev()); });
  next.addEventListener('click', () => { navigationController?.abort(); void navigate(() => rendition!.next()); });
  viewport.addEventListener('keydown', onKeydown);
  el('retry').addEventListener('click', () => { void requestEdition(selected.id); });
  const themeObserver = new MutationObserver(() => { if (settings.palette === 'auto') applySettings(); });
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const fullscreen = el<HTMLButtonElement>('fullscreen');
  fullscreen.hidden = !document.fullscreenEnabled;
  fullscreen.addEventListener('click', async () => {
    try { if (document.fullscreenElement === root) await document.exitFullscreen(); else await root.requestFullscreen(); } catch { /* Unavailable in some embedded browsers. */ }
  });
  document.addEventListener('fullscreenchange', () => {
    const label = document.fullscreenElement === root ? 'Quitter le plein écran' : 'Plein écran';
    fullscreen.setAttribute('aria-label', label);
    fullscreen.title = label;
  });
  let measuredWidth = viewport.clientWidth;
  let measuredHeight = viewport.clientHeight;
  const resizeObserver = new ResizeObserver(() => {
    const width = viewport.clientWidth, height = viewport.clientHeight;
    if (width === measuredWidth && height === measuredHeight) return;
    measuredWidth = width;
    measuredHeight = height;
    if (rendition && canSave) {
      for (const view of rendition.manager.views.all()) if (view.contents) styleDocument(view.contents);
      rendition.resize(width, height);
    }
  });
  resizeObserver.observe(viewport);
  document.addEventListener('visibilitychange', () => { if (document.hidden && bookmark && canSave) writeLocal(progressKey(selected.id), bookmark); });
  window.addEventListener('pagehide', () => { if (bookmark) writeLocal(progressKey(selected.id), bookmark); });
  showSettings();
  await requestEdition(selected.id);
}

export function initEpubReaders() {
  document.querySelectorAll<HTMLElement>('.epub-reader').forEach(root => { void initReader(root); });
}
