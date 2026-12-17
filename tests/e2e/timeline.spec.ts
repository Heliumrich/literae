import { expect, test } from '@playwright/test';
import { MOVEMENTS } from '../../src/lib/timeline/movements';

// Thumbnails and portraits are not needed to drive the timeline.
test.beforeEach(async ({ context }) => {
  await context.route('https://api.literae.ch/assets/**', route => route.abort());
  await context.route('**/art-media/**', route => route.fulfill({ status: 404, body: '' }));
});

test('le catalogue de la frise est prérendu avec des dates ordonnées et des mouvements connus', async ({ request }) => {
  const response = await request.get('/frise.json');
  expect(response.ok()).toBe(true);
  const { works, artists } = await response.json();
  expect(works.length).toBeGreaterThan(100);
  expect(artists.length).toBeGreaterThan(10);
  const ids = new Set(MOVEMENTS.map(item => item.id));
  for (const item of [...works, ...artists]) {
    for (const id of item.movements) expect(ids.has(id), id).toBe(true);
  }
  for (const work of works) if (work.start !== undefined) expect(work.end).toBeGreaterThan(work.start);
  for (const artist of artists) expect(artist.end).toBeGreaterThan(artist.start);
});

test('la frise change de vue, met un mouvement en évidence et garde l’état dans l’adresse', async ({ page }) => {
  await page.goto('/frise');
  const webgl = await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2')));
  test.skip(!webgl, 'WebGL 2 indisponible dans ce navigateur');
  await expect(page.getByRole('tab', { name: /Œuvres/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.timeline-gl')).toBeVisible();

  await page.getByRole('combobox', { name: 'Rechercher dans la frise' }).fill('baroque');
  await page.getByRole('option', { name: /Art baroque/ }).first().click();
  await expect(page).toHaveURL(/mouvement=baroque/);
  await expect(page.locator('.timeline-focus')).toContainText('Art baroque');

  await page.getByRole('tab', { name: /Artistes/ }).click();
  await expect(page).toHaveURL(/vue=artistes/);
  await page.reload();
  await expect(page.getByRole('tab', { name: /Artistes/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.timeline-focus')).toContainText('Art baroque');

  await page.getByRole('button', { name: 'Retirer la mise en évidence' }).click();
  await expect(page).not.toHaveURL(/mouvement=/);
  await page.getByRole('tab', { name: /Mouvements/ }).click();
  await expect(page).toHaveURL(/vue=mouvements/);
});

test('une œuvre choisie au pas à pas s’ouvre dans la visionneuse, avec le lien vers sa notice', async ({ page }) => {
  await page.goto('/frise');
  const webgl = await page.evaluate(() => Boolean(document.createElement('canvas').getContext('webgl2')));
  test.skip(!webgl, 'WebGL 2 indisponible dans ce navigateur');
  // The range label appears once the engine has drawn its first frame.
  await expect(page.locator('.timeline-range')).toBeAttached();
  await expect(page.locator('#lightbox')).toBeHidden();

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(page.locator('#lightbox')).toBeVisible();
  await expect(page.locator('.lightbox-cap-link')).toHaveAttribute('href', /^\/oeuvres\/[^/]+$/);

  await page.keyboard.press('Escape');
  await expect(page.locator('#lightbox')).toBeHidden();
  await expect(page).toHaveURL(/\/frise$/);
});
