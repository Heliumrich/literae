import { test, expect, type Page } from '@playwright/test';
import type { CatalogItem } from '../../src/lib/catalog-client';

const media = process.env.ART_MEDIA_TEST_PROXY;
const descriptor = '<Image xmlns="http://schemas.microsoft.com/deepzoom/2008" TileSize="512" Overlap="1" Format="webp"><Size Width="6144" Height="8192"/></Image>';
const tile = '<svg xmlns="http://www.w3.org/2000/svg" width="514" height="514"><rect width="100%" height="100%" fill="#876"/><path d="M0 0L514 514" stroke="black"/></svg>';

test.beforeEach(async ({ context }) => {
  await context.route('**/art-media/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (media) return route.fulfill({ response: await route.fetch({ url: new URL(path, media).href }) });
    if (path.endsWith('.dzi')) return route.fulfill({ contentType: 'application/xml', body: descriptor });
    return route.fulfill({ contentType: 'image/svg+xml', body: tile });
  });
});

test.afterEach(async ({ context }) => {
  await context.unrouteAll({ behavior: 'ignoreErrors' });
});

const zoom = (page: Page) => page.getByRole('button', { name: 'Zoomer', exact: true });
const level = async (page: Page) => parseInt(await page.locator('.lightbox-zoom-level').innerText(), 10);
async function ready(page: Page) {
  await expect(page.locator('#lightbox')).toHaveAttribute('aria-busy', 'false');
  await expect(page.locator('.lightbox-viewer')).toHaveCSS('opacity', '1');
}

test('la fiche demande les niveaux de tuiles à la demande et conserve sa surface', async ({ page, request }) => {
  const { items }: { items: CatalogItem[] } = await (await request.get('/oeuvres.json')).json();
  const item = items.find(item => item.slug === 'adoration-of-the-magi-1624') ?? items[0];
  expect(item?.dzi).toMatch(/^\/art-media\//);
  const tiles: string[] = [];
  const directus: string[] = [];
  page.on('request', req => {
    if (req.url().includes('/image_files/')) tiles.push(req.url());
    if (req.url().includes('api.literae.ch/assets/')) directus.push(req.url());
  });
  await page.goto(item.href);
  await expect(page.locator('.lightbox-viewer')).toHaveCount(0);
  expect(tiles).toHaveLength(0);
  const trigger = page.locator('[data-lightbox-mode="detail"]');
  await trigger.click();
  await ready(page);
  await expect(page.locator('.lightbox-viewer canvas').first()).toBeVisible();
  const before = await level(page);
  const maxTile = () => Math.max(...tiles.map(url => Number(url.match(/image_files\/(\d+)\//)?.[1])));
  const initialLevel = maxTile();
  for (let count = 0; count < 6; count++) await zoom(page).click();
  await expect.poll(() => level(page)).toBeGreaterThan(before);
  await expect.poll(maxTile).toBeGreaterThan(initialLevel);
  expect(tiles.length).toBeLessThan(150);
  expect(directus).toHaveLength(0);
  await expect(page.locator('.lightbox-cap')).toBeHidden();
  await expect(page.locator('.lightbox-stage')).toHaveCSS('height', await page.evaluate(() => innerHeight + 'px'));
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(page.locator('.lightbox-viewer canvas')).toHaveCount(0);
});

test.describe('écran à 125 %', () => {
  test.use({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1.25, isMobile: false, hasTouch: false });

  test('à 100 %, les tuiles se déplacent par pixels physiques', async ({ page, context, request }) => {
    await context.route('**/*.dzi', route => route.fulfill({
      contentType: 'application/xml', body: descriptor.replace('6144', '6145'),
    }));
    await page.addInitScript(() => {
      const drawImage = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (image: CanvasImageSource, ...args: number[]) {
        if (args.length === 8 && this.canvas.closest('.lightbox-viewer')) {
          const [, , sourceWidth, sourceHeight, x, y, width, height] = args;
          if (sourceWidth === 514 && sourceHeight === 514 &&
              Math.abs(width - sourceWidth) < 1e-6 && Math.abs(height - sourceHeight) < 1e-6) {
            const origin = this.getTransform().transformPoint(new DOMPoint(x, y));
            this.canvas.dataset.tileOrigin = JSON.stringify([origin.x, origin.y]);
          }
        }
        Reflect.apply(drawImage, this, [image, ...args]);
      };
    });
    const { items }: { items: CatalogItem[] } = await (await request.get('/oeuvres.json')).json();
    await page.goto(items[0].href);
    await page.locator('[data-lightbox-mode="detail"]').click();
    await ready(page);
    await zoom(page).click({ clickCount: 15 });
    await expect.poll(() => level(page)).toBe(100);
    const canvas = page.locator('.lightbox-viewer canvas').first();
    await expect(canvas).toHaveAttribute('width', '1600');
    const origin = () => canvas.evaluate((element: HTMLCanvasElement) => {
      const coords: number[] = JSON.parse(element.dataset.tileOrigin ?? '[]');
      if (coords.length !== 2 || coords.some(value => Math.abs(value - Math.round(value)) > 1e-6)) return null;
      return coords.map(Math.round);
    });
    await expect.poll(origin).not.toBeNull();
    const before = await origin();
    await page.mouse.move(640, 450);
    await page.mouse.down();
    await page.mouse.move(697, 493, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => {
      const after = await origin();
      return after !== null && JSON.stringify(after) !== JSON.stringify(before);
    }).toBe(true);
  });
});

test('la galerie précharge l’aperçu suivant et peut changer d’œuvre', async ({ page, request }) => {
  const { items }: { items: CatalogItem[] } = await (await request.get('/oeuvres.json')).json();
  expect(items.length).toBeGreaterThan(1);
  const requested: string[] = [];
  page.on('request', req => requested.push(new URL(req.url()).pathname));
  await page.goto('/oeuvres');
  await expect(page.locator('#catalog-status')).toContainText('résultats');
  await page.locator('#catalog-grid [data-lightbox]').first().click();
  await ready(page);
  await expect.poll(() => requested.includes(items[1].preview!)).toBe(true);
  expect(requested).not.toContain(items[1].dzi);
  await page.getByRole('button', { name: 'Œuvre suivante' }).click();
  await ready(page);
  await expect(page.locator('.lightbox-cap-link')).toHaveText(items[1].title);
  expect(requested).toContain(items[1].dzi);
  await expect(page.getByRole('link', { name: 'Télécharger avec Dezoomify' })).toHaveAttribute('href', /dezoomify/);
});

test('un seul retour ferme la visionneuse après plusieurs œuvres, à URL identique', async ({ page }) => {
  await page.goto('/art');
  await page.goto('/oeuvres');
  const catalogUrl = page.url();
  const trigger = page.locator('#catalog-grid [data-lightbox]').first();
  const dialog = page.getByRole('dialog', { name: 'Visionneuse d’art' });
  const title = dialog.locator('.lightbox-cap-link');
  await trigger.click();
  const firstTitle = await title.textContent();
  const next = dialog.getByRole('button', { name: 'Œuvre suivante' });
  await next.click();
  await next.click();
  await expect(title).not.toHaveText(firstTitle!);
  const lastTitle = await title.textContent();
  await expect(page).toHaveURL(catalogUrl);

  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(catalogUrl);
  await expect(trigger).toBeFocused();

  await page.goForward();
  await expect(title).toHaveText(lastTitle!);
  await dialog.getByRole('button', { name: 'Fermer' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(catalogUrl);
  await page.goBack();
  await expect(page).toHaveURL(/\/art$/);
});

test('le pincement tactile et Épique fonctionnent depuis la collection de Doré', async ({ page, context }) => {
  await page.goto('/personnalites/gustave-dore');
  const trigger = page.locator('[data-lightbox]').first();
  await trigger.click();
  await ready(page);
  const stage = page.locator('.lightbox-stage');
  await page.getByRole('button', { name: 'Épique' }).click();
  await expect(stage).toHaveClass(/is-epic/);
  const bounds = (await stage.boundingBox())!;
  const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
  const client = await context.newCDPSession(page);
  const before = await level(page);
  const fingers = (distance: number) => [{ x: x - distance, y, id: 1 }, { x: x + distance, y, id: 2 }];
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(35) });
  for (const distance of [45, 60, 80, 100]) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(distance) });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => level(page)).toBeGreaterThan(before);
});

test('le glissement tactile déplace les tuiles par pixels physiques à 67 %', async ({ page, context, request }) => {
  await context.route('**/*.dzi', route => route.fulfill({ contentType: 'application/xml', body: descriptor }));
  await page.addInitScript(() => {
    const drawImage = CanvasRenderingContext2D.prototype.drawImage;
    const positions = new WeakMap<CanvasImageSource, { x: number; y: number; width: number; height: number }>();
    // The canvas transform can round coordinates to single precision.
    const pixelTolerance = 1e-3;
    CanvasRenderingContext2D.prototype.drawImage = function (image: CanvasImageSource, ...args: number[]) {
      if (args.length === 8 && this.canvas.dataset.measurePan) {
        const [, , , , x, y, width, height] = args;
        const origin = this.getTransform().transformPoint(new DOMPoint(x, y));
        const previous = positions.get(image);
        if (previous && width === previous.width && height === previous.height) {
          const delta = [origin.x - previous.x, origin.y - previous.y];
          if (delta.some(value => Math.abs(value) > pixelTolerance)) {
            const aligned = delta.every(value => Math.abs(value - Math.round(value)) < pixelTolerance);
            if (this.canvas.dataset.pan !== 'fractional') this.canvas.dataset.pan = aligned ? 'whole' : 'fractional';
          }
        }
        positions.set(image, { x: origin.x, y: origin.y, width, height });
      }
      Reflect.apply(drawImage, this, [image, ...args]);
    };
  });
  const { items }: { items: CatalogItem[] } = await (await request.get('/oeuvres.json')).json();
  await page.goto(items[0].href);
  await page.locator('[data-lightbox-mode="detail"]').click();
  await ready(page);
  await zoom(page).click({ clickCount: 15 });
  await expect.poll(() => level(page)).toBe(100);
  await page.getByRole('button', { name: 'Dézoomer' }).click();
  await expect.poll(() => level(page)).toBe(67);

  const canvas = page.locator('.lightbox-viewer canvas').first();
  await canvas.evaluate(element => { (element as HTMLCanvasElement).dataset.measurePan = 'true'; });
  const bounds = (await canvas.boundingBox())!;
  const x = Math.round(bounds.x + bounds.width / 2), y = Math.round(bounds.y + bounds.height / 2);
  const client = await context.newCDPSession(page);
  await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (const dx of [7, 14, 23, 34, 47, 62]) {
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + dx, y }] });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(canvas).toHaveAttribute('data-pan', 'whole');
});
