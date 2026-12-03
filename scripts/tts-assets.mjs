import { createReadStream } from 'node:fs';
import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TTS_RUNTIME_FILES, ttsRuntimeUrl } from '../src/lib/tts/assets.mjs';

const nodeModules = fileURLToPath(new URL('../node_modules/', import.meta.url));
const license = '@echogarden/espeak-ng-emscripten/COPYING';
const urls = new Map(Object.entries({ ...TTS_RUNTIME_FILES, 'espeak-COPYING.txt': license })
  .map(([name, source]) => [ttsRuntimeUrl(name), path.join(nodeModules, source)]));
const mime = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.txt': 'text/plain' };

export default function ttsAssets() {
  let client;
  return {
    name: 'literae-tts-assets',
    hooks: {
      'astro:config:done': ({ config }) => { client = fileURLToPath(config.build.client); },
      'astro:server:setup': ({ server }) => {
        server.middlewares.use((req, res, next) => {
          const file = urls.get(req.url?.split('?')[0]);
          if (!file) return next();
          res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
          createReadStream(file).on('error', next).pipe(res);
        });
      },
      'astro:build:done': async () => {
        await mkdir(path.join(client, path.dirname(ttsRuntimeUrl('espeak-ng.js'))), { recursive: true });
        await Promise.all([...urls].map(([url, source]) => copyFile(source, path.join(client, url))));
      },
    },
  };
}
