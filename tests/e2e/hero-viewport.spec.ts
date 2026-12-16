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

const imageProfiles = [
  { name: 'Pixel 9', viewport: devices['Pixel 9'].viewport, scale: devices['Pixel 9'].deviceScaleFactor, mobile: true },
  { name: '1080p à 100 %', viewport: { width: 1920, height: 1080 }, scale: 1 },
  { name: '1080p à 150 %', viewport: { width: 1280, height: 720 }, scale: 1.5 },
  { name: '2160p à 125 %', viewport: { width: 3072, height: 1728 }, scale: 1.25 },
  { name: '2160p à 150 %', viewport: { width: 2560, height: 1440 }, scale: 1.5 },
];

for (const profile of imageProfiles) {
  test(`les bandeaux choisissent une variante adaptée sur ${profile.name}`, async ({ browser, baseURL }, info) => {
    const context = await browser.newContext({
      baseURL, viewport: profile.viewport, deviceScaleFactor: profile.scale,
      // Do not inherit the default Pixel 7 screen during the image preload scan.
      ...(profile.mobile ? devices['Pixel 9'] : { screen: profile.viewport, isMobile: false, hasTouch: false }),
    });
    try {
      const page = await context.newPage();
      const images = [];
      for (const { path, artwork } of heroes) {
        await page.goto(path);
        const image = await page.locator(artwork + ' img').evaluate(async (element: HTMLImageElement) => {
          await element.decode();
          return {
            displayed: element.getBoundingClientRect().width,
            selected: Number(new URL(element.currentSrc).pathname.match(/-(\d+)\.webp$/)?.[1]),
            candidates: element.srcset.split(',').map(candidate => Number(candidate.trim().match(/ (\d+)w$/)?.[1])),
            bytes: (performance.getEntriesByName(element.currentSrc)[0] as PerformanceResourceTiming | undefined)?.encodedBodySize,
          };
        });
        const target = image.displayed * profile.scale;
        const adequate = image.candidates.find(width => width + 2 >= target) || image.candidates.at(-1);
        expect(image.selected, path).toBe(adequate);
        images.push(image);
      }
      expect(images[0].displayed).toBeCloseTo(images[1].displayed, 0);
      if (profile.mobile) expect(images[0].displayed).toBeCloseTo(profile.viewport.width, 0);
      expect(images[0].selected).toBe(images[1].selected);
      await info.attach('variantes-des-bandeaux', { body: JSON.stringify(images), contentType: 'application/json' });
    } finally {
      await context.close();
    }
  });
}
