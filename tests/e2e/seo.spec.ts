import { expect, test } from '@playwright/test';

test('les robots excluent les descripteurs et annoncent les deux sitemaps', async ({ request }) => {
  const response = await request.get('/robots.txt');
  expect(response.ok()).toBe(true);
  const robots = await response.text();
  expect(robots).toContain('Disallow: /art-media/*.dzi$');
  expect(robots).toContain('Disallow: /art-media/*.dzi?');
  expect(robots).toContain('Sitemap: https://literae.ch/sitemap.xml');
  expect(robots).toContain('Sitemap: https://art.literae.ch/sitemap-art.xml');
});

test('les sitemaps, les routes et les métadonnées du HTML livré concordent', async ({ request, page }) => {
  const shelves = [
    ['/sitemap.xml', 'https://literae.ch', [
      '/', '/scriptorium', '/scriptorium/comparateur', '/scriptorium/bibliotheque',
      '/scriptorium/bibliotheque/chrysostome-commentaire-epitre-philippiens',
      '/scriptorium/bibliotheque/page/2', '/prieres/ave-maria', '/musique', '/a-propos',
    ]],
    ['/sitemap-art.xml', 'https://art.literae.ch', [
      '/', '/oeuvres', '/oeuvres/veronese-noces-cana', '/personnalites/raphael',
      '/personnalites/gustave-dore/page/2', '/personnalites/Gustave%20Brion',
    ]],
  ] as const;
  const descriptions = new Set<string>();
  for (const [sitemap, origin, paths] of shelves) {
    const index = await request.get(sitemap);
    expect(index.ok()).toBe(true);
    const urls = await page.evaluate(xml => Array.from(new DOMParser().parseFromString(xml, 'text/xml')
      .querySelectorAll('loc'), loc => loc.textContent!), await index.text());
    expect(urls.length).toBeGreaterThan(paths.length);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.every(url => new URL(url).origin === origin && !/[?#]|\.dzi$/.test(url))).toBe(true);

    for (const path of paths) {
      const url = origin + path;
      expect(urls).toContain(url);
      // The gallery vhost serves the Astro /art route at its public root.
      const route = path === '/' && sitemap === '/sitemap-art.xml' ? '/art' : path;
      const response = await request.get(route, { maxRedirects: 0 });
      expect(response.status(), route).toBe(200);
      const meta = await page.evaluate(markup => {
        const doc = new DOMParser().parseFromString(markup, 'text/html');
        const content = (selector: string) => doc.head.querySelector(selector)?.getAttribute('content');
        return {
          title: doc.title,
          canonical: [...doc.head.querySelectorAll('link[rel="canonical"]')].map(link => link.getAttribute('href')),
          description: content('meta[name="description"]') || '',
          socialDescription: content('meta[property="og:description"]'),
          socialUrl: content('meta[property="og:url"]'),
          twitterDescription: content('meta[name="twitter:description"]'),
          links: [...doc.querySelectorAll('a[href]')].map(a => a.getAttribute('href')),
        };
      }, await response.text());
      expect(meta.canonical).toEqual([url]);
      expect(meta.socialUrl).toBe(url);
      expect(meta.title).toBeTruthy();
      expect(meta.description.length).toBeGreaterThan(60);
      expect(meta.description.length).toBeLessThanOrEqual(160);
      expect(meta.description).not.toMatch(/<[^>]+>|\bWIP\b|\n/i);
      expect(descriptions.has(meta.description)).toBe(false);
      descriptions.add(meta.description);
      expect(meta.socialDescription).toBe(meta.description);
      expect(meta.twitterDescription).toBe(meta.description);
      expect(meta.links.some(link => /\/personalites(?:\/|$)/.test(link || ''))).toBe(false);
      if (path === '/' && sitemap === '/sitemap.xml') expect(meta.links).toContain('https://art.literae.ch/');
      if (path === '/oeuvres/veronese-noces-cana') expect(meta.links).toContain('/oeuvres');
    }
  }
});

test('les livres ont des adresses distinctes sans suffixe UUID', async ({ request }) => {
  const { items } = await (await request.get('/scriptorium/bibliotheque.json')).json();
  const links: string[] = items.map((item: { href: string }) => item.href);
  expect(links.length).toBeGreaterThan(1);
  expect(new Set(links).size).toBe(links.length);
  expect(links.every(href => !/-[\da-f]{8}$/.test(href))).toBe(true);
  const old = await request.get('/scriptorium/bibliotheque/commentaire-sur-l-epitre-aux-philippiens-03d15abc', { maxRedirects: 0 });
  expect(old.status()).toBe(404);
});

test('les tris et les anciennes adresses renvoient aux catalogues et fiches canoniques', async ({ page, request }) => {
  await page.goto('/oeuvres/nouveautes');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://art.literae.ch/oeuvres');
  await page.goto('/scriptorium/bibliotheque/nouveautes/page/2');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', 'https://literae.ch/scriptorium/bibliotheque/page/2');
  for (const [oldPath, target] of [['/comparateur', '/scriptorium/comparateur'], ['/personalites/raphael', '/personnalites/raphael']]) {
    const response = await request.get(oldPath, { maxRedirects: 0 });
    expect(response.status()).toBe(301);
    expect(response.headers().location).toBe(target);
  }
});
