import { expect, type BrowserContext, type Page, type Locator } from '@playwright/test';
import { readFile } from 'node:fs/promises';

export async function servePreparedEpubs(context: BrowserContext, origin: string) {
  const directory = process.env.LITERAE_PREPARED_EPUB_DIR;
  if (!directory) return;
  await context.route('https://api.literae.ch/assets/**', async route => {
    const id = new URL(route.request().url()).pathname.split('/')[2];
    const body = await readFile(`${directory}/${id}.epub`).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (!body) return route.continue();
    await route.fulfill({
      body,
      contentType: 'application/epub+zip',
      headers: { 'Access-Control-Allow-Origin': origin },
    });
  });
}

export async function openToc(page: Page) {
  const disclosure = page.locator('[data-reader="toc"]');
  if (
    !(await disclosure.evaluate(
      (element) => (element as HTMLDetailsElement).open,
    ))
  )
    await page.locator('[data-reader="toc-toggle"]').click();
}
async function clickChapter(page: Page, chapter: Locator) {
  const href = await chapter.getAttribute('data-href');
  // A first display may still be resolving fonts. Scroll tests must wait for the
  // same completion as a reader, otherwise their synthetic scroll races reflow.
  await page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('.epub-reader')!;
    delete root.dataset.testChapterPositioned;
    root.addEventListener(
      'reader:chapter-positioned',
      (event) => {
        root.dataset.testChapterPositioned = (event as CustomEvent).detail.href;
      },
      { once: true },
    );
  });
  await chapter.click();
  await expect(page.locator('.epub-reader')).toHaveAttribute(
    'data-test-chapter-positioned',
    href!,
    { timeout: 20000 },
  );
}
export async function chooseChapter(page: Page, label: string) {
  await openToc(page);
  await clickChapter(
    page,
    page
      .locator('[data-reader="toc-link"]')
      .filter({ hasText: new RegExp(`^${label}$`) }),
  );
}
export async function expectCurrentChapter(page: Page, href: string) {
  await expect(page.locator('[data-reader="toc"]')).toHaveAttribute(
    'data-current-href',
    href,
  );
}

export async function chooseChapterHref(page: Page, href: string, { waitForPosition = true } = {}) {
  await openToc(page);
  const chapter = page
    .locator(`[data-reader="toc-link"][data-href="${href}"]`)
    .last();
  const parents = await chapter.evaluate((element) => {
    const ids: string[] = [];
    for (
      let parent = element.parentElement;
      parent;
      parent = parent.parentElement
    ) {
      if (parent.tagName === 'UL' && parent.hidden) ids.unshift(parent.id);
    }
    return ids;
  });
  for (const id of parents)
    await page
      .locator(`[data-reader="toc-expand"][aria-controls="${id}"]`)
      .click();
  if (waitForPosition) await clickChapter(page, chapter);
  else await chapter.click();
}
