import { test, expect, type Page } from '@playwright/test';
import { orderArtworks } from '../../src/lib/artworks';
import type { CatalogItem } from '../../src/lib/catalog-client';
import { matchesQuery, PAGE_SIZE } from '../../src/lib/catalog';

const LOCAL = 'http://127.0.0.1:4322';
const IMAGE = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="800"><rect width="640" height="800" fill="#807151"/></svg>';
const SELECTION = [
  'fra-angelico-annonciation-prado',
  'the-vision-of-the-blessed-hermann-joseph',
  'veronese-noces-cana',
  'claude-vignon-saint-ambroise',
  'destruction-of-leviathan',
];

// Avoid external Directus assets in catalogue layout tests.
test.beforeEach(async ({ context }) => {
  await context.route('https://api.literae.ch/assets/**', route => route.fulfill({ contentType: 'image/svg+xml', body: IMAGE }));
});

const cardLinks = (page: Page) => page.locator('#catalog-grid .catalog-card-copy').evaluateAll(links => links.map(link => link.getAttribute('href')));
test('les deux tris sont présents dans le HTML sans JavaScript et ont la même canonique', async ({ browser, request }) => {
  const { items }: { items: CatalogItem[] } = await (await request.get('/oeuvres.json')).json();
  const context = await browser.newContext({ javaScriptEnabled: false });
  await context.route('https://api.literae.ch/**', route => route.abort());
  const page = await context.newPage();
  for (const [path, order] of [['/oeuvres', 'selection'], ['/oeuvres/selection', 'selection'], ['/oeuvres/nouveautes', 'nouveautes']] as const) {
    await page.goto(LOCAL + path);
    expect(await cardLinks(page)).toEqual(orderArtworks(items, order).slice(0, PAGE_SIZE).map(item => item.href));
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://art.literae.ch/oeuvres');
  }
  const sitemap = await (await request.get('/sitemap-art.xml')).text();
  expect(sitemap).toContain('<loc>https://art.literae.ch/oeuvres</loc>');
  expect(sitemap).not.toMatch(/\/oeuvres\/(selection|nouveautes)</);
  await context.close();
});

test('recherche, étiquettes et combinaison sont conservées en changeant de tri et après F5', async ({ page, request }) => {
  const { items }: { items: CatalogItem[] } = await (await request.get('/oeuvres.json')).json();
  const candidate = items.find(item => item.tags.length && item.artist)!;
  const tag = candidate.tags[0];
  const query = candidate.artist!;
  const filtered = items.filter(item => item.tags.includes(tag) && matchesQuery(item.haystack, query));
  const params = new URLSearchParams({ q: query, tags: tag, mode: 'or', p: '2' });
  await page.goto('/oeuvres/selection?' + params);
  await expect(page.locator('html')).not.toHaveAttribute('data-art-catalog-pending');
  await expect(page.locator('#catalog-search')).toHaveValue(query);
  for (const order of ['nouveautes', 'selection'] as const) {
    const link = page.locator(`[data-artwork-order="${order}"]`);
    const url = new URL((await link.getAttribute('href'))!, LOCAL);
    expect(url.searchParams.get('tags')).toBe(tag);
    expect(url.searchParams.get('q')).toBe(query);
    expect(url.searchParams.get('mode')).toBe('or');
    expect(url.searchParams.has('p')).toBe(false);
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/oeuvres/${order}\\?`));
    await expect.poll(() => cardLinks(page)).toEqual(orderArtworks(filtered, order).slice(0, PAGE_SIZE).map(item => item.href));
    await page.reload();
    await expect.poll(() => cardLinks(page)).toEqual(orderArtworks(filtered, order).slice(0, PAGE_SIZE).map(item => item.href));
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://art.literae.ch/oeuvres');
    await page.locator('#tag-toggle').click();
    await expect(page.locator('.tag-filter:checked')).toHaveValue(tag);
    await expect(page.locator('.mode-btn[data-mode="or"]')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
  }
});

test('la barre de recherche, le tri et le filtre restent utilisables jusqu’à 320 px', async ({ page }) => {
  await page.goto('/oeuvres');
  for (const width of [1920, 1280, 844, 680, 601, 600, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const layout = await page.locator('.catalog-toolbar').evaluate(root => {
      const rect = (selector: string) => root.querySelector(selector)!.getBoundingClientRect().toJSON();
      return { search: rect('.catalog-search'), order: rect('.catalog-order'), filter: rect('#tag-toggle'), overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth };
    });
    expect(layout.overflow).toBe(false);
    expect(layout.search.width).toBeGreaterThan(160);
    expect(layout.order.right).toBeLessThanOrEqual(layout.filter.left);
    if (width > 600) expect(Math.abs(layout.search.bottom - layout.order.bottom)).toBeLessThan(2);
    else expect(layout.search.bottom).toBeLessThan(layout.order.top);
    await expect(page.locator('#tag-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#tag-panel')).toBeHidden();
  }
  await page.locator('#tag-toggle').click();
  await expect(page.locator('#tag-panel')).toBeVisible();
});

test('33 pages tiennent dans une pagination compacte avec accès direct', async ({ page }) => {
  const items = Array.from({ length: PAGE_SIZE * 33 }, (_, i) => ({
    slug: `test-${i}`, href: `/oeuvres/test-${i}`, title: `Essai ${i}`,
    sort: i, thumb: null, tags: [], haystack: `essai ${i}${i < PAGE_SIZE * 3 ? ' petite serie' : ''}`,
  }));
  await page.route('**/oeuvres.json', route => route.fulfill({ json: { items } }));
  await page.goto('/oeuvres/selection?q=essai&p=5');
  const pager = page.getByRole('navigation', { name: 'Pagination', exact: true });
  const numbers = pager.locator('.catalog-page-links');
  await expect(numbers).toHaveText('1…34567…33');
  await expect(pager.locator('[aria-current=page]')).toHaveText('5');
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const buttons = await numbers.getByRole('button').evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().toJSON()));
    expect(buttons.every(rect => rect.top === buttons[0].top && rect.left >= 0 && rect.right <= width)).toBe(true);
  }
  const jump = pager.getByRole('spinbutton', { name: 'Aller à la page' });
  await jump.fill('34');
  await jump.press('Enter');
  await expect(pager.locator('[aria-current=page]')).toHaveText('5');
  await jump.fill('33');
  await jump.press('Enter');
  await expect(page).toHaveURL(/\?q=essai&p=33$/);
  await expect(numbers).toHaveText('1…313233');
  await expect(pager.locator('[aria-current=page]')).toHaveText('33');
  await expect(page.locator('#catalog-grid')).toBeFocused();
  await pager.getByRole('button', { name: 'Page 1', exact: true }).click();
  await expect(numbers).toHaveText('123…33');
  await page.locator('#catalog-search').fill('petite serie');
  await expect(numbers).toHaveText('123');
  await expect(jump).toHaveCount(0);
  await page.locator('#catalog-search').fill('Essai');
  await expect(numbers).toHaveText('123…33');
  await expect(jump).toBeVisible();
  await page.locator('#catalog-search').fill('Essai 1320');
  await expect(pager).toBeEmpty();
});

test('les rangs manuels restent prioritaires après filtrage, indépendamment des dates', async ({ page, request }) => {
  const { items }: { items: CatalogItem[] } = await (await request.get('/oeuvres.json')).json();
  const fixtures = items.slice(0, 3).map((item, index) => ({
    ...item, sort: [2, 0, null][index], haystack: 'essai', tags: ['Essai'],
    date_created: `2026-11-0${index + 1}T10:00:00Z`,
  }));
  await page.route('**/oeuvres.json', route => route.fulfill({ json: { items: fixtures } }));
  await page.goto('/oeuvres/selection?q=essai&tags=Essai');
  await expect.poll(() => cardLinks(page)).toEqual([fixtures[1].href, fixtures[0].href, fixtures[2].href]);
  await page.locator('[data-artwork-order="nouveautes"]').click();
  await expect.poll(() => cardLinks(page)).toEqual([fixtures[2].href, fixtures[1].href, fixtures[0].href]);
  await page.locator('[data-artwork-order="selection"]').click();
  await expect.poll(() => cardLinks(page)).toEqual([fixtures[1].href, fixtures[0].href, fixtures[2].href]);
});

test('le seuil occupe le viewport et précède la sélection puis les derniers ajouts', async ({ page }) => {
  for (const [width, height] of [[1920, 1080], [1280, 800], [768, 1024], [390, 844], [320, 740], [844, 390], [667, 375], [568, 320]]) {
    await page.setViewportSize({ width, height });
    await page.goto('/art');
    await page.evaluate(() => document.fonts.ready);
    const layout = await page.evaluate(() => ({
      bottom: document.querySelector('.art-hero')!.getBoundingClientRect().bottom,
      viewport: innerHeight,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
      sections: [...document.querySelectorAll('main > section')].map(section => section.className),
    }));
    expect(layout.overflow).toBe(false);
    expect(Math.abs(layout.bottom - layout.viewport), `${width} × ${height}: ${JSON.stringify(layout)}`).toBeLessThanOrEqual(2);
    expect(layout.sections.slice(0, 3).map(name => name.split(' ')[0])).toEqual(['art-hero', 'art-preview', 'art-latest']);
    await expect(page.locator('.art-latest .editorial-link')).toHaveAttribute('href', '/oeuvres/nouveautes');
  }
});

test('les mêmes œuvres tuilées sont sélectionnées sur les deux accueils', async ({ page, request }) => {
  const { items }: { items: CatalogItem[] } = await (await request.get('/oeuvres.json')).json();
  const expected = SELECTION.filter(slug => items.some(item => item.slug === slug));
  test.skip(!expected.length, 'Aucune œuvre de la sélection éditoriale n’est liée à une pyramide.');
  for (const path of ['/', '/art']) {
    await page.goto(path);
    expect(await page.locator('.art-preview .art-card h3 a').evaluateAll(links => links.map(link => new URL((link as HTMLAnchorElement).href).pathname.split('/').pop()))).toEqual(expected);
    await expect(page.locator('.art-preview .editorial-link')).toHaveText('Voir notre sélection →');
    await expect(page.locator('.art-preview .editorial-link')).toHaveAttribute('href', 'https://art.literae.ch/oeuvres/selection');
  }
});
