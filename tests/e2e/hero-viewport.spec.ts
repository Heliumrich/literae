import { devices, expect, test, type Page } from '@playwright/test';

const heroes = [
  { path: '/', section: '.hero', artwork: '.hero-art' },
  { path: '/art', section: '.art-hero', artwork: '.art-hero-image' },
];

function measureHero(page: Page, { section, artwork }: typeof heroes[number]) {
  return page.locator(section).evaluate((hero, artwork) => ({
    end: hero.getBoundingClientRect().bottom + window.scrollY,
    artworkHeight: hero.querySelector(artwork)!.getBoundingClientRect().height,
    titleSize: getComputedStyle(hero.querySelector('h1')!).fontSize,
  }), artwork);
}

for (const hero of heroes) {
  test(`${hero.path} garde la même hauteur quand la barre du navigateur mobile se rétracte`, async ({ page, context }) => {
    await page.setViewportSize({ width: 393, height: 750 });
    await page.goto(hero.path, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.fonts.ready);
    const before = await measureHero(page, hero);
    expect(before.end).toBeCloseTo(750, 0);
    await page.evaluate(() => window.scrollTo(0, 900));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before.end);

    // Simulate 63 extra visible pixels with the small viewport held at 750 px.
    const session = await context.newCDPSession(page);
    await page.setViewportSize({ width: 393, height: 813 });
    await session.send('Emulation.setSmallViewportHeightDifferenceOverride', { difference: 63 });
    await expect.poll(() => page.evaluate(() => visualViewport!.height)).toBe(813);
    await expect.poll(() => measureHero(page, hero)).toEqual(before);
  });
}

test.describe('bandeaux sur ordinateur', () => {
  const { userAgent, isMobile, hasTouch, deviceScaleFactor } = devices['Desktop Chrome'];
  test.use({ userAgent, isMobile, hasTouch, deviceScaleFactor });

  for (const hero of heroes) {
    test(`${hero.path} redimensionne le bandeau avec la fenêtre`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(hero.path, { waitUntil: 'domcontentloaded' });
      expect((await measureHero(page, hero)).end).toBeCloseTo(900, 0);

      await page.setViewportSize({ width: 1280, height: 720 });
      await expect.poll(async () => (await measureHero(page, hero)).end).toBeCloseTo(720, 0);
    });
  }
});
