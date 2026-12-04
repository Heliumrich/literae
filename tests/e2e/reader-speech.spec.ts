import { chromium, devices, expect, test, type Page } from '@playwright/test';
import { chooseChapter } from './reader-helpers';
import { readFile } from 'node:fs/promises';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const original = '/scriptorium/bibliotheque/kempis-imitation-jesus-christ';
const renamed = '/scriptorium/bibliotheque/imitation-nouveau-slug';
const toolbar = (page: Page) => page.locator('.reader-speech > .speech-settings > summary');
const chapter = (page: Page) => page.locator('[data-reader="toc-current"]');
const paragraph = (page: Page) => page.frameLocator('.epub-container iframe').first().locator('p').first();

async function highlightedPassage(page: Page) {
  return page.locator('.epub-container').evaluate(container => {
    const view = container.getBoundingClientRect();
    for (const frame of container.querySelectorAll('iframe')) {
      const win = frame.contentWindow as (Window & typeof globalThis) | null;
      const mark = win?.CSS.highlights?.get('literae-speaking');
      const range = mark && [...mark][0] as Range | undefined;
      if (!range) continue;
      const line = range.getClientRects()[0];
      const top = frame.getBoundingClientRect().top + line.top - view.top;
      return { text: range.toString(), visible: top >= -2 && top < view.height - 16 };
    }
    return null;
  });
}

test('la lecture audio suit le texte et les deux signets survivent au redémarrage et au changement de slug', async ({ baseURL }, testInfo) => {
  const files = unzipSync(await readFile('tests/fixtures/reader-a.epub'));
  const longParagraph = 'Il faut poursuivre la lecture avec attention. '.repeat(24);
  files['premier.xhtml'] = strToU8(strFromU8(files['premier.xhtml']).replace('passage 0.',
    'passage 0 (Ps, <em>CXLIV</em>, 3)<a href="#note" role="doc-noteref">[42]</a>.')
    .replace('<p>Édition A, passage 1.', '<p data-tts-verse-prefix="42.">42. Édition A, passage 1.')
    .replace('<p>Édition A, passage 2.', '<h2>JÉSUS-CHRIST ET SON FILS</h2><p>IV.</p><div class="alinea">' + longParagraph
      + '</div><p><span data-tts-ignore="">43.</span>Édition A, passage 2.'));
  const epub = Buffer.from(zipSync({ ...files, mimetype: [files.mimetype, { level: 0 }] }));
  async function reopen(path: string) {
    const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
      ...devices['Pixel 7'],
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
      baseURL,
      serviceWorkers: 'block',
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'gpu', { value: {
        requestAdapter: async () => ({ info: { isFallbackAdapter: false } }),
      } });
      let lastEnd: number | undefined;
      let previous = 0;
      const audioGaps: { gap: number; sample: number; previous: number }[] = [];
      Object.assign(window, { audioGaps });
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (when = 0, offset?: number, duration?: number) {
        const sample = Math.round((this.buffer?.getChannelData(0)[0] ?? 0) * 10);
        if (lastEnd !== undefined) audioGaps.push({ gap: when - lastEnd, sample, previous });
        previous = sample;
        lastEnd = when + (this.buffer?.duration ?? 0) / this.playbackRate.value;
        start.call(this, when, offset, duration);
      };
    });
    await context.route('**/*', route => route.request().url().startsWith(baseURL + '/')
      ? route.continue() : route.abort());
    await context.route('https://api.literae.ch/assets/**', async route => {
      if (route.request().resourceType() !== 'fetch') return route.continue();
      await route.fulfill({
        body: epub,
        contentType: 'application/epub+zip',
        headers: { 'Access-Control-Allow-Origin': '*' },
      });
    });
    await context.route('**' + renamed, async route => {
      await route.fulfill({ response: await route.fetch({ url: baseURL + original }) });
    });
    await context.route('**/speech-worker-reverb-*.js', route => route.fulfill({
      contentType: 'text/javascript',
      body: `onmessage = ({ data: { id, text, joinWithoutPause } }) => {
        if (!joinWithoutPause || /^(?:42|43)\./.test(text)) {
          postMessage({ id, error: 'Le texte TTS contient un numéro de verset ou impose une pause interne' });
          return;
        }
        if (text.startsWith('Édition A, passage 0')) {
          if (/CXLIV|\\[42\\]|[()]/.test(text)) {
            postMessage({ id, error: 'Un renvoi a été envoyé à la synthèse' });
            return;
          }
          postMessage({ id, log: 'Synthèse test du passage initial' });
        }
        const sample = text === 'Jésus-Cri et son fisse' ? .2 : text === 'IV.' ? .3 : text.startsWith('Il faut poursuivre') ? .4 : .1;
        postMessage({ id, samples: new Float32Array(18000).fill(sample) });
      };`,
    }));
    try {
      const page = context.pages()[0];
      await page.goto(path, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('[data-reader="viewport"]')).toHaveAttribute('aria-busy', 'false', { timeout: 20000 });
      await expect(page.locator('[data-reader="error"]')).toBeHidden();
      return { context, page };
    } catch (error) {
      await context.close();
      throw error;
    }
  }

  async function bookmarks(page: Page) {
    const file = await page.locator('[data-reader="edition"]').inputValue();
    return page.evaluate(id => ({
      reading: JSON.parse(localStorage.getItem('literae-epub-progress-v2:' + id) || 'null'),
      audio: JSON.parse(localStorage.getItem('literae-epub-speech-v1:' + id) || 'null'),
    }), file);
  }

  const first = await reopen(original);
  const page = first.page;
  let saved: Awaited<ReturnType<typeof bookmarks>>;
  let spoken: Awaited<ReturnType<typeof highlightedPassage>>;
  try {
    await chooseChapter(page, 'Livre premier');
    await expect.poll(async () => (await bookmarks(page)).reading?.cfi).toMatch(/^epubcfi\(/);
    const start = (await bookmarks(page)).reading.cfi;
    await toolbar(page).tap();
    await expect(page.getByRole('combobox', { name: 'Mode', exact: true })).toHaveValue('reverb');
    await page.getByRole('button', { name: 'Écouter en choisissant un paragraphe' }).tap();
    await expect(paragraph(page)).toHaveCSS('cursor', 'pointer');
    await expect(page.frameLocator('.epub-container iframe').first().locator('h2').first()).toHaveText('JÉSUS-CHRIST ET SON FILS');
    await expect(page.frameLocator('.epub-container iframe').first().locator('.reader-inline-bible').first()).toBeVisible();
    const workers: string[] = [];
    page.on('worker', worker => workers.push(worker.url()));
    await paragraph(page).tap();
    const firstText = /^Édition A, passage 0/;
    const passage = async () => (await highlightedPassage(page))?.text || '';
    await expect.poll(passage).toMatch(firstText);
    await expect.poll(passage).toMatch(/^Édition A, passage [1-9]|^Une lecture/);
    await paragraph(page).tap();
    const journal = page.locator('[data-speech="journal"]');
    await expect(journal).toHaveValue(/Relecture audio depuis le cache/);
    await expect.poll(passage).toMatch(firstText);
    await expect.poll(passage).toMatch(/^Édition A, passage [1-9]|^Une lecture/);
    expect(workers.filter(url => url.includes('speech-worker-reverb-'))).toHaveLength(1);
    expect((await journal.inputValue()).match(/Synthèse test du passage initial/g)).toHaveLength(1);
    const gaps = () => page.evaluate(() => (window as Window & { audioGaps?: { gap: number; sample: number; previous: number }[] }).audioGaps ?? []);
    await expect.poll(async () => {
      const intervals = await gaps();
      return {
        paragraph: intervals.some(({ gap, sample }) => sample === 1 && Math.abs(gap - .28) < .04),
        heading: intervals.some(({ gap, sample }) => sample === 2 && Math.abs(gap - .6) < .04),
        numbering: intervals.some(({ gap, sample }) => sample === 3 && Math.abs(gap - .6) < .04),
        continuation: intervals.some(({ gap, sample, previous }) => sample === 4 && previous === 4 && gap >= -.001 && gap < .08),
      };
    }, { timeout: 12000 }).toEqual({ paragraph: true, heading: true, numbering: true, continuation: true });
    const scroll = page.locator('.epub-container');
    await expect.poll(() => scroll.evaluate(element => element.scrollTop), { timeout: 10000 }).toBeGreaterThan(600);
    await toolbar(page).tap();
    await page.getByRole('button', { name: 'Pause', exact: true }).tap();
    await expect.poll(async () => (await highlightedPassage(page))?.visible).toBe(true);
    spoken = await highlightedPassage(page);
    const audio = (await bookmarks(page)).audio;
    expect(audio.href).toBe('premier.xhtml');
    expect(audio.offset).toBeGreaterThan(0);
    expect((await bookmarks(page)).reading.cfi).toBe(start);

    await page.getByRole('button', { name: 'Arrêter', exact: true }).tap();
    await expect.poll(() => scroll.evaluate(element => element.scrollTop)).toBeLessThan(100);
    await expect.poll(() => highlightedPassage(page)).toBeNull();
    await chooseChapter(page, 'Livre deuxième');
    await expect.poll(async () => (await bookmarks(page)).reading?.cfi).not.toBe(start);
    saved = await bookmarks(page);
    expect(saved.audio).toEqual(audio);
  } finally {
    await first.context.close();
  }

  const second = await reopen(renamed);
  const restored = second.page;
  try {
    await expect(restored).toHaveURL(new RegExp(renamed + '$'));
    await expect(chapter(restored)).toHaveText('Livre deuxième');
    expect((await bookmarks(restored)).audio).toEqual(saved.audio);
    const textPosition = (await bookmarks(restored)).reading.cfi;
    await toolbar(restored).tap();
    await restored.getByRole('button', { name: 'Continuer l’écoute', exact: true }).tap();
    await expect.poll(() => highlightedPassage(restored), { intervals: [25, 50, 75] }).toEqual(spoken);
    await expect(chapter(restored)).toHaveText('Livre premier');
    expect((await bookmarks(restored)).reading.cfi).toBe(textPosition);
    await toolbar(restored).tap();
    await restored.getByRole('button', { name: 'Pause', exact: true }).tap();
    const record = (await bookmarks(restored)).audio;
    await restored.getByRole('button', { name: 'Fermer les réglages audio' }).tap();
    await restored.locator('.epub-container').evaluate(container => { container.scrollTop = 0; });
    await paragraph(restored).tap();
    await expect.poll(async () => (await highlightedPassage(restored))?.text).toMatch(/^Édition A, passage 0/);
    expect((await bookmarks(restored)).audio).toEqual(record);
    await toolbar(restored).tap();
    await restored.getByRole('button', { name: 'Réinitialiser l’avancée audio', exact: true }).tap();
    await expect(chapter(restored)).toHaveText('Livre deuxième', { timeout: 20000 });
    await expect.poll(() => restored.locator('.epub-container').evaluate(container => {
      const frame = [...container.querySelectorAll('iframe')].find(frame =>
        frame.contentDocument?.documentElement.dataset.readerSource?.endsWith('deuxieme.xhtml'));
      if (!frame) return false;
      const top = frame.getBoundingClientRect().top - container.getBoundingClientRect().top;
      return top >= -100 && top < 100;
    })).toBe(true);
    await expect.poll(() => highlightedPassage(restored)).toBeNull();
    expect((await bookmarks(restored)).audio).toBeNull();
    await expect(restored.getByRole('button', { name: 'Continuer l’écoute', exact: true })).toBeHidden();
    await restored.getByRole('button', { name: 'Écouter en choisissant un paragraphe' }).tap();
    await expect(restored.locator('.reader-speech')).toHaveAttribute('data-speech-enabled', 'true');
  } finally {
    await second.context.close();
  }
});
