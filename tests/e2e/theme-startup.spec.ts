import { expect, test } from '@playwright/test';

test('le thème enregistré colore le fond dès la réouverture de l’onglet', async ({ page, context }) => {
  await context.route('https://api.literae.ch/**', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Activer le thème sombre', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.close();

  // Only the initial HTML is available on the reopened page.
  await context.route('**/_astro/**', route => route.abort());
  const reopened = await context.newPage();
  await reopened.goto('/scriptorium/bibliotheque');
  await expect(reopened.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(reopened.locator('html')).toHaveCSS('background-color', 'rgb(18, 16, 14)');
  await expect(reopened.locator('html')).toHaveCSS('color-scheme', 'dark');
  await expect(reopened.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#12100e');
});
