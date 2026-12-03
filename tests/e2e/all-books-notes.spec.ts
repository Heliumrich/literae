import { test, expect, devices, type Page, type Frame } from '@playwright/test';
import { writeFile } from 'node:fs/promises';
import matrix from '../fixtures/notes-catalog.json' with { type: 'json' };
import { chooseChapterHref, servePreparedEpubs } from './reader-helpers';
const MAIN = 'https://literae.ch',
  LOCAL = 'http://127.0.0.1:4322';
type Load = {
  path: string;
  source: string;
  reason: string;
  state: string;
  context: string[];
};
type Open = { path: string; id: string; cached: boolean; elapsedMs: number };

test.use({
  baseURL: MAIN,
  ignoreHTTPSErrors: !!process.env.HTTPS_PROXY,
  ...(process.env.HTTPS_PROXY
    ? {
        proxy: {
          server: process.env.HTTPS_PROXY,
          bypass: '127.0.0.1,localhost',
        },
      }
    : {}),
});
async function selectSection(page: Page, href: string) {
  const links = await page
    .locator('[data-reader="toc-link"]')
    .evaluateAll((links) =>
      links.map((link) => (link as HTMLElement).dataset.href!),
    );
  const exact = links.find((target) => target.split('#')[0] === href);
  if (exact) {
    await chooseChapterHref(page, exact, { waitForPosition: false });
    return;
  }
  // Some large chapters span multiple XHTMLs but have a single TOC entry.
  // Use the reader’s next-page shortcut to advance through the continuous text.
  const previous =
    links.filter((target) => target.split('#')[0] < href).at(-1) ||
    links.find((target) => target.split('#')[0] === 'titlepage.xhtml');
  expect(previous, `Partie précédant ${href}`).toBeTruthy();
  await chooseChapterHref(page, previous!);
  await expect
    .poll(
      async () => {
        const found = await page.locator('.epub-container').evaluate((container, href) => {
          const frame = [...container.querySelectorAll('iframe')].find(
            (frame) =>
              frame.contentDocument?.documentElement?.dataset.readerSource?.endsWith(
                '/' + href,
              ),
          );
          if (frame) {
            container.scrollTop +=
              frame.getBoundingClientRect().top -
              container.getBoundingClientRect().top;
            return true;
          }
          return false;
        }, href);
        if (!found) await page.locator('[data-reader="viewport"]').press('ArrowRight');
        return found;
      },
      { timeout: 15000, intervals: [200, 500], message: `Atteindre la section ${href}` },
    )
    .toBe(true);
}
async function frameWith(page: Page, selector: string): Promise<Frame> {
  let found: Frame | undefined;
  await expect
    .poll(async () => {
      for (const frame of page.frames().slice(1))
        try {
          if (await frame.locator(selector).count()) {
            found = frame;
            return true;
          }
        } catch {}
      return false;
    }, { timeout: 15000, message: `Afficher ${selector} dans la liseuse` })
    .toBe(true);
  return found!;
}
for (const device of ['Desktop Chrome', 'Pixel 7']) {
  test.describe(`Notes de tous les ouvrages : ${device}`, () => {
    const profile = devices[device];
    test.use({
      viewport: profile.viewport,
      isMobile: profile.isMobile,
      hasTouch: profile.hasTouch,
      userAgent: profile.userAgent,
      deviceScaleFactor: profile.deviceScaleFactor,
    });
    test.beforeEach(async ({ context }) => {
      await context.route(MAIN + '/**', async (route) => {
        const url = new URL(route.request().url());
        await route.fulfill({
          response: await route.fetch({
            url: LOCAL + url.pathname + url.search,
          }),
        });
      });
      await servePreparedEpubs(context, MAIN);
      await context.addInitScript(() => {
        const events = {
          loads: [] as unknown[],
          contexts: [] as unknown[],
          opens: [] as unknown[],
          bookmark: null as string | null,
        };
        (window as any).__notesAudit = events;
        for (const [name, key] of [
          ['notes-load', 'loads'],
          ['notes-context', 'contexts'],
          ['note-opened', 'opens'],
        ] as const)
          document.addEventListener(`reader:${name}`, (event) =>
            events[key].push((event as CustomEvent).detail),
          );
        document.addEventListener(
          'beforetoggle',
          (event) => {
            if (
              (event.target as HTMLElement)?.matches?.(
                '[data-reader="note-dialog"]',
              ) &&
              (event as ToggleEvent).newState === 'open'
            ) {
              const id = (
                document.querySelector(
                  '[data-reader="edition"]',
                ) as HTMLSelectElement
              ).value;
              events.bookmark = JSON.parse(
                localStorage.getItem(`literae-epub-progress-v2:${id}`) || '{}',
              ).cfi;
            }
          },
          true,
        );
      });
    });
    test.afterEach(async ({ page, context }, info) => {
      // Let outstanding asset routes finish before Playwright disposes fetch responses.
      await context.unrouteAll({ behavior: info.status === info.expectedStatus ? 'wait' : 'ignoreErrors' });
      if (info.status === info.expectedStatus) return;
      const audit = await page
        .evaluate(() => ({
          audit: (window as any).__notesAudit,
          frames: [
            ...document.querySelectorAll<HTMLIFrameElement>('iframe'),
          ].map((frame) => ({
            source:
              frame.contentDocument?.documentElement?.dataset.readerSource,
            rect: frame.getBoundingClientRect().toJSON(),
          })),
        }))
        .catch(() => null);
      await info.attach('failed-notes-audit', {
        body: JSON.stringify(audit, null, 2),
        contentType: 'application/json',
      });
      await writeFile(
        info.outputPath('failed-notes-audit.json'),
        JSON.stringify(audit, null, 2),
      );
    });
    for (const book of matrix)
      test(book.title, async ({ page, request }, testInfo) => {
        test.setTimeout(180000);
        const catalogue = (
          await (
            await request.get(LOCAL + '/scriptorium/bibliotheque.json')
          ).json()
        ).items;
        const item = catalogue.find(
          (item: { id: string }) => item.id === book.bookId,
        );
        const errors: string[] = [],
          httpNotes: string[] = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('request', (request) => {
          if (
            /^https?:/.test(request.url()) &&
            request.url().includes('/literae-notes/')
          )
            httpNotes.push(request.url());
        });
        await page.goto(item.href);
        await expect(page.locator('[data-reader="viewport"]')).toHaveAttribute(
          'aria-busy',
          'false',
        );
        await expect(page.locator('[data-reader="error"]')).toBeHidden();
        const editionId = await page.locator('[data-reader="edition"]').inputValue();
        const editions = JSON.parse(
          (await page.locator('.epub-reader').getAttribute('data-editions')) ||
            '[]',
        );
        const selected = editions.find(
          (e: { id: string }) => e.id === editionId,
        );
        expect(selected, `Édition ouverte pour ${book.title}`).toBeDefined();
        expect(selected.downloadUrl).not.toBe(selected.url);
        await expect(page.locator('[data-reader="download"]')).toHaveAttribute(
          'href',
          selected.downloadUrl,
        );
        expect(
          await page
            .locator('[data-reader="toc-link"]')
            .evaluateAll((links) =>
              links.some((link) =>
                (link as HTMLElement).dataset.href?.includes('literae-notes/'),
              ),
            ),
        ).toBe(false);
        const fullscreenSample = book.samples.findLast(sample => sample.reference);
        for (const sample of book.samples) {
          await selectSection(page, sample.href);
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth > innerWidth,
            ),
          ).toBe(false);
          const sectionFrame = await frameWith(
            page,
            `html[data-reader-source="/${sample.source}"]`,
          );
          expect(
            await sectionFrame
              .locator('p,li')
              .evaluateAll((elements) =>
                elements.some((element) =>
                  /[ \t\r\n\u202f]+[:;?!]/.test(element.textContent || ''),
                ),
              ),
          ).toBe(false);
          if (!sample.reference) continue;
          const ref = sample.reference;
          await expect
            .poll(() =>
              page.evaluate(
                (path) =>
                  (window as any).__notesAudit.contexts.some((context: any) =>
                    context.ready.includes('/' + path),
                  ),
                ref.path,
              ),
            )
            .toBe(true);
          const selector = `a.literae-noteref[href="${ref.href}"]`;
          let frame = await frameWith(page, selector);
          await frame.evaluate(() => document.fonts.ready);
          const styles = await frame
            .locator(selector)
            .first()
            .evaluate((element) => {
              const style = getComputedStyle(element);
              return {
                size: parseFloat(style.fontSize),
                align: style.verticalAlign,
                parent: parseFloat(
                  getComputedStyle(element.parentElement!).fontSize,
                ),
              };
            });
          expect(styles.align).toBe('super');
          expect(styles.size).toBeLessThan(styles.parent * 0.85);
          expect(await frame.locator('[epub\\:type="footnote"]').count()).toBe(
            0,
          );
          expect(
            await frame
              .locator('p,li')
              .evaluateAll((elements) =>
                elements.some((element) =>
                  /[ \t\r\n\u202f]+[:;?!]/.test(element.textContent || ''),
                ),
              ),
          ).toBe(false);
          const previous = await page.evaluate(
            () => (window as any).__notesAudit.opens.length,
          );
          await expect
            .poll(async () => {
              for (const candidate of page.frames().slice(1))
                try {
                  const link = candidate.locator(selector).first();
                  if (await link.count()) {
                    await link.click();
                    frame = candidate;
                    return await page.getByRole('dialog').isVisible();
                  }
                } catch {}
              return false;
            })
            .toBe(true);
          await expect(
            page.locator('[data-reader="note-body"]'),
          ).not.toContainText('Chargement de la note');
          await expect(
            page.locator('[data-reader="note-body"]'),
          ).not.toContainText('ne peut pas être chargée');
          expect(
            (await page
              .locator('[data-reader="note-body"]')
              .textContent())!.trim().length,
          ).toBeGreaterThan(0);
          expect(
            await page.locator('[data-reader="note-body"]').evaluate((body) => {
              // Check the EPUB note, not the independently loaded SQLite text.
              const note = body.cloneNode(true) as HTMLElement;
              note.querySelector('.reader-bible-passages')?.remove();
              return note.textContent;
            }),
          ).not.toMatch(/[ \t\r\n\u202f]+[:;?!]/);
          const opened: Open = await page.evaluate(
            (index) => (window as any).__notesAudit.opens[index],
            previous,
          );
          expect(opened.path).toBe('/' + ref.path);
          expect(opened.cached).toBe(true);
          expect(opened.elapsedMs).toBeLessThan(250);
          await page.getByRole('button', { name: 'Fermer la note' }).click();
          expect(
            await page.evaluate(
              (id) =>
                JSON.parse(
                  localStorage.getItem(`literae-epub-progress-v2:${id}`) ||
                    '{}',
                ).cfi,
              editionId,
            ),
          ).toBe(
            await page.evaluate(() => (window as any).__notesAudit.bookmark),
          );
          if (sample === fullscreenSample) {
            const fullscreen = page.locator('[data-reader="fullscreen"]');
            await fullscreen.click();
            await expect(fullscreen).toHaveAttribute('aria-label', 'Quitter le plein écran');
            await expect
              .poll(async () => {
                for (const f of page.frames().slice(1))
                  try {
                    const link = f.locator(selector).first();
                    if (await link.count()) {
                      // Scroll the outer container to the note inside its iframe after fullscreen reflow.
                      await link.evaluate(element => {
                        const frame = element.ownerDocument.defaultView?.frameElement;
                        const container = frame?.closest('.epub-container');
                        if (!frame || !container) return;
                        const offset = frame.getBoundingClientRect().top + element.getBoundingClientRect().top
                          - container.getBoundingClientRect().top;
                        if (offset < 0 || offset >= container.clientHeight) {
                          container.scrollTop += offset - container.clientHeight / 3;
                        }
                      }, undefined, { timeout: 1500 });
                      await link.click({ timeout: 1500 });
                      return await page.getByRole('dialog').isVisible();
                    }
                  } catch {}
                return false;
              }, { timeout: 15000 })
              .toBe(true);
            await expect(page.getByRole('dialog')).toBeVisible();
            await page.keyboard.press('Escape');
            await expect(page.getByRole('dialog')).toBeHidden();
            await page.evaluate(async () => {
              if (document.fullscreenElement) await document.exitFullscreen();
            });
          }
        }
        const audit = await page.evaluate(() => (window as any).__notesAudit);
        for (const load of audit.loads as Load[])
          if (load.state === 'start' && load.reason !== 'click') {
            expect(load.context.length).toBeLessThanOrEqual(3);
            expect(load.context).toContain(load.source);
          }
        for (const context of audit.contexts)
          expect(context.cached.length).toBeLessThanOrEqual(
            Math.max(6, context.paths.length),
          );
        expect(httpNotes).toEqual([]);
        expect(errors).toEqual([]);
        const report = {
          title: book.title,
          device,
          samples: book.samples.length,
          preloads: audit.loads.filter((e: Load) => e.state === 'ready').length,
          opens: audit.opens,
        };
        await testInfo.attach('notes-performance.json', {
          body: JSON.stringify(report, null, 2),
          contentType: 'application/json',
        });
        await writeFile(
          testInfo.outputPath('notes-performance.json'),
          JSON.stringify(report, null, 2),
        );
      });
  });
}
