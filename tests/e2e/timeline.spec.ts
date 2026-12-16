import { devices, expect, test } from '@playwright/test';

test.beforeEach(async ({ context }) => {
  const image = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"><rect width="120" height="80" fill="gray"/></svg>';
  await context.route(/\/art-media\/|api\.literae\.ch\/assets\//, route =>
    route.fulfill({ contentType: 'image/svg+xml', body: image }));
});

test('les deux accès ouvrent la frise et seul son îlot est chargé', async ({ page }) => {
  const requests: string[] = [];
  page.on('request', request => { if (request.url().endsWith('/frise.json')) requests.push(request.url()); });
  await page.goto('/art');
  await expect(page.locator('a[href="/frise"]')).toHaveCount(2);
  await expect(page.locator('astro-island')).toHaveCount(0);
  expect(requests).toHaveLength(0);
  await page.locator('.art-actions a[href="/frise"]').click();
  await expect(page.locator('.stack')).toBeVisible();
  await expect(page.locator('astro-island')).toHaveCount(1);
  expect(requests).toHaveLength(1);
  for (const width of [320, 360, 390, 780, 912, 1280, 1920]) {
    await page.setViewportSize({ width, height: 820 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await page.locator('.layer').count()).toBeLessThan(150);
  }
});

test('zoom, défilement, changement de mode et période restent cohérents', async ({ page }) => {
  await page.goto('/frise');
  const years = page.locator('.navigation strong');
  await expect(years).toBeVisible();
  const all = await years.innerText();
  await page.getByRole('button', { name: 'Zoomer', exact: true }).tap();
  await expect(years).not.toHaveText(all);
  const before = await years.innerText();
  await page.getByRole('button', { name: 'Avancer dans le temps' }).tap();
  await expect(years).not.toHaveText(before);
  await page.getByRole('button', { name: 'Reculer dans le temps' }).tap();
  await expect(years).toHaveText(before);
  await page.getByLabel('Cadrer une période historique').selectOption({ label: 'Baroque · 1600–1750' });
  await expect(years).toContainText('1600 – 1749');
  await page.getByLabel('Mouvement artistique').selectOption('Art baroque');
  await expect(page.locator('aside .movement')).toContainText('Art baroque');
  await page.getByRole('button', { name: 'Artistes', exact: true }).tap();
  await expect(page.locator('aside .editorial-link')).toHaveAttribute('href', /^\/personnalites\//);
  await expect(page.locator('aside [data-lightbox]')).toHaveCount(0);
  await expect(page.locator('aside .movement')).toContainText('Art baroque');
  await page.getByRole('button', { name: 'Par périodes' }).tap();
  await expect(page.locator('.stack')).toHaveCount(0);
  await expect(page.locator('.sample.person').first()).toBeVisible();
  await page.locator('.interval:enabled').first().tap();
  await page.getByRole('button', { name: 'Frise linéaire' }).tap();
  await page.locator('.reset').tap();
  await expect(years).toHaveText(all);
  await expect(page.getByLabel('Mouvement artistique')).toHaveValue('');
});

test('une pile dense reste accessible par glissement et par fiche sans charger toutes les images', async ({ page, context }) => {
  const works = Array.from({ length: 240 }, (_, i) => ({
    title: 'Gravure ' + i, date: '1866 (publication)', year: 1866, artist: 'Gustave Doré',
    slug: 'gravure-' + i, image: '/art-media/' + i + '/thumb.webp', movements: ['Art romantique'],
  }));
  await page.route('**/frise.json', route => route.fulfill({ json: { works, artists: [] } }));
  await page.goto('/frise');
  await page.getByLabel('Mouvement artistique').selectOption('Art romantique');
  const stack = page.locator('.stack');
  await expect(stack).toBeVisible();
  const box = (await stack.boundingBox())!;
  const cdp = await context.newCDPSession(page);
  const x = box.x + box.width / 2, y = box.y + box.height * .8;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let i = 1; i < 7; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 20 * i }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => stack.evaluate(node => node.scrollTop)).toBeGreaterThan(20);
  await stack.evaluate(node => node.scrollTop = node.scrollHeight);
  await expect(page.getByRole('button', { name: /Gravure 239 ·/ })).toBeInViewport();
  await page.getByRole('button', { name: /Gravure 239 ·/ }).tap();
  await expect(page.locator('aside h2')).toHaveText('Gravure 239');
  await page.getByRole('button', { name: 'Œuvre précédente' }).tap();
  await expect(page.locator('aside h2')).toHaveText('Gravure 238');
  await expect(page.locator('.layer.active')).toBeInViewport();
  expect(await stack.locator('img').count()).toBeLessThan(15);
});

test('le pincement zoome et le glissement horizontal déplace la période', async ({ page, context }) => {
  await page.goto('/frise');
  const years = page.locator('.navigation strong');
  const all = await years.innerText();
  const box = (await page.locator('.stack').boundingBox())!;
  const cdp = await context.newCDPSession(page);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', ...offsets: number[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: offsets.map((offset, id) => ({ id, x: x + offset, y })) });
  await touch('touchStart', -35, 35);
  for (const d of [45, 55, 65, 75, 85]) await touch('touchMove', -d, d);
  await touch('touchEnd');
  await expect(years).not.toHaveText(all);
  const zoomed = await years.innerText();
  await touch('touchStart', 85);
  for (const offset of [65, 45, 25, 5, -15]) await touch('touchMove', offset);
  await touch('touchEnd');
  await expect(years).not.toHaveText(zoomed);
  await expect(page.locator('.layer.active')).toBeVisible();
});

test.describe('Navigation à la souris', () => {
  test.use({ isMobile: false, hasTouch: false, deviceScaleFactor: 1, userAgent: devices['Desktop Chrome'].userAgent });

  test('le survol redresse la feuille et la fiche ouvre la bonne visionneuse', async ({ page }) => {
    await page.setViewportSize({ width: 1320, height: 960 });
    await page.goto('/frise');
    const card = page.locator('.layer:not(.active)').first();
    await expect(card).toBeVisible();
    const target = await card.getAttribute('aria-label');
    await card.hover();
    await expect(page.locator('.layer.active')).toHaveAttribute('aria-label', target!);
    const title = await page.locator('aside h2').innerText();
    expect(target).toContain(title);
    const link = page.locator('aside .editorial-link');
    await expect(link).toHaveAttribute('href', /^\/oeuvres\//);
    const href = await link.getAttribute('href');
    await page.getByRole('button', { name: 'Agrandir l’œuvre' }).click();
    await expect(page.locator('#lightbox')).toBeVisible();
    await expect(page.locator('.lightbox-cap-link')).toHaveAttribute('href', href!);
    await page.goBack();
    await expect(page.locator('#lightbox')).toBeHidden();
    await expect(page.locator('.stack')).toBeVisible();
  });

  test('la molette explore la pile verticalement et zoome sur la graduation visée', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 950 });
    await page.goto('/frise');
    const stack = page.locator('.stack');
    const years = page.locator('.navigation strong');
    const original = await years.innerText();
    await stack.hover();
    await page.mouse.wheel(0, 500);
    await expect.poll(() => stack.evaluate(node => node.scrollTop)).toBeGreaterThan(200);
    await expect(years).toHaveText(original);
    await page.locator('.scale').hover();
    await page.mouse.wheel(0, -130);
    await expect(years).not.toHaveText(original);
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, -200);
    const zoom = page.getByRole('button', { name: 'Zoomer', exact: true });
    await expect(zoom).toBeDisabled();
    await page.mouse.wheel(0, 130);
    await expect(zoom).toBeEnabled();
  });
});
