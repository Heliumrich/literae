import { expect, test } from '@playwright/test';

test('précharge à la visibilité et conserve l’extrait jusqu’au chapitre', async ({ page }) => {
  const excerpt = Promise.withResolvers<void>();
  const chapter = Promise.withResolvers<void>();
  const requests: string[] = [];
  await page.route('**/api/bible/verses?**', async route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get('book') === 'LUK' && params.get('chapter') === '7') {
      const kind = params.has('verse') ? 'excerpt' : 'chapter';
      requests.push(kind);
      await (kind === 'excerpt' ? excerpt.promise : chapter.promise);
    }
    await route.continue();
  });

  try {
    await page.goto('/oeuvres/ng-paolo-veronese-the-conversion-of-mary-magdalene');
    const reference = page.getByRole('button', { name: 'Luc 7:36-50', exact: true });
    const dialog = page.getByRole('dialog');
    await expect(reference).not.toBeInViewport();
    await page.waitForTimeout(550);
    expect(requests).toEqual([]);

    await reference.scrollIntoViewIfNeeded();
    await expect.poll(() => requests).toEqual(['excerpt']);
    await reference.click();
    await expect(reference).toHaveAttribute('aria-busy', 'true');
    await expect(dialog).toBeHidden();
    excerpt.resolve();
    await expect(dialog.getByRole('heading', { name: 'Luc 7:36-50', exact: true })).toBeVisible();
    const verses = dialog.locator('[data-verse]');
    await expect(verses).toHaveCount(15);
    const text = await verses.allTextContents();

    await expect.poll(() => requests).toEqual(['excerpt', 'chapter']);
    const whole = dialog.getByRole('button', { name: 'Lire le chapitre entier', exact: true });
    await whole.click();
    await expect(whole).toHaveAttribute('aria-busy', 'true');
    expect(await verses.allTextContents()).toEqual(text);
    chapter.resolve();
    await expect(dialog.locator('.reader-bible-cited')).toHaveCount(15);
    await dialog.getByRole('button', { name: 'Revenir au passage cité' }).click();
    await expect(dialog.locator('[data-verse] sup')).toHaveCount(0);
    expect(await verses.allTextContents()).toEqual(text);
    expect(requests).toEqual(['excerpt', 'chapter']);
  } finally {
    excerpt.resolve();
    chapter.resolve();
  }
});
