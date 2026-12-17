import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { TTS_ASSET_PATH, TTS_CACHE } from '../src/lib/tts/assets.mjs';

/** `_astro` files a page references, followed through the imports of its scripts. */
async function reachable(client, page) {
  const seen = new Set();
  let html;
  try { html = await readFile(path.join(client, page), 'utf8'); } catch { return seen; }
  const queue = [...html.matchAll(/\/_astro\/([\w.~-]+\.(?:js|css))/g)].map(match => match[1]);
  while (queue.length) {
    const name = queue.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    if (!name.endsWith('.js')) continue;
    const code = await readFile(path.join(client, '_astro', name), 'utf8');
    for (const match of code.matchAll(/["'`](?:\.\/|\/?_astro\/)([\w.~-]+\.(?:js|css))["'`]/g)) queue.push(match[1]);
  }
  return seen;
}

/** `_astro` paths reached from `page` and not from `keep`. */
async function exclusiveChunks(client, page, keep) {
  const [only, kept] = await Promise.all([reachable(client, page), reachable(client, keep)]);
  return new Set([...only].filter(name => !kept.has(name)).map(name => `_astro/${name}`));
}

export default function comparatorPwa() {
  let client;
  return {
    name: 'literae-comparator-pwa',
    hooks: {
      'astro:config:done': ({ config }) => { client = fileURLToPath(config.build.client); },
      'astro:build:done': async ({ logger }) => {
        const paths = [];
        async function walk(relative) {
          for (const entry of await readdir(path.join(client, relative), { withFileTypes: true })) {
            const name = path.posix.join(relative, entry.name);
            if (entry.isDirectory()) await walk(name);
            else if (!name.endsWith('.map')) paths.push(name);
          }
        }
        await walk('_astro');
        // The timeline island (three.js and its chunks) has no use offline in the comparator.
        const timelineOnly = await exclusiveChunks(client, 'frise/index.html', 'scriptorium/comparateur/index.html');
        paths.splice(0, paths.length, ...paths.filter(name => !timelineOnly.has(name)));
        await walk('fonts');
        await walk('textures');
        for (const entry of await readdir(path.join(client, 'scriptorium'))) {
          if (/^(?:bible|speech)-worker-.*\.js$/.test(entry)) paths.push('scriptorium/' + entry);
        }
        paths.push('favicon.svg', 'scriptorium/manifest.webmanifest', 'scriptorium/icon-192.png', 'scriptorium/icon-512.png', 'scriptorium/apple-touch-icon.png');
        paths.sort();
        const hash = createHash('sha256');
        const page = await readFile(path.join(client, 'scriptorium/comparateur/index.html'));
        hash.update(page);
        for (const name of paths) hash.update(name).update(await readFile(path.join(client, name)));
        const template = await readFile(new URL('../src/lib/offline/sw.js', import.meta.url), 'utf8');
        hash.update(template);
        const assets = ['/scriptorium/comparateur', ...paths.map(name => '/' + name)];
        hash.update(TTS_ASSET_PATH).update(TTS_CACHE);
        const worker = template.replace('__CACHE_VERSION__', hash.digest('hex').slice(0, 20)).replace('__PRECACHE__', JSON.stringify(assets))
          .replace('__TTS_CACHE__', JSON.stringify(TTS_CACHE)).replace('__TTS_PATH__', JSON.stringify(TTS_ASSET_PATH));
        await writeFile(path.join(client, 'scriptorium/sw.js'), worker);
        logger.info(`Comparateur hors ligne : ${assets.length} ressources (Bible téléchargée séparément).`);
      },
    },
  };
}
