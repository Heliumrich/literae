import { createReadStream } from 'node:fs';
import { copyFile, link, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TTS_RUNTIME_FILES, ttsRuntimeUrl } from '../src/lib/tts/assets.mjs';
import { TTS_MODEL_SOURCES } from '../src/lib/tts/model-assets.mjs';
import { modelFile, syncTtsModels } from './tts-models.mjs';

const nodeModules = fileURLToPath(new URL('../node_modules/', import.meta.url));
const license = '@echogarden/espeak-ng-emscripten/COPYING';
const urls = new Map(Object.entries({ ...TTS_RUNTIME_FILES, 'espeak-COPYING.txt': license })
  .map(([name, source]) => [ttsRuntimeUrl(name), path.join(nodeModules, source)]));
const models = new Map(Object.keys(TTS_MODEL_SOURCES).map(url => [url, modelFile(url)]));
const mime = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.txt': 'text/plain', '.json': 'application/json' };

export default function ttsAssets() {
  let client;
  return {
    name: 'literae-tts-assets',
    hooks: {
      'astro:config:done': ({ config }) => { client = fileURLToPath(config.build.client); },
      'astro:server:setup': ({ server }) => {
        server.middlewares.use((req, res, next) => {
          const url = req.url?.split('?')[0];
          const file = urls.get(url) ?? models.get(url);
          if (!file) return next();
          res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
          createReadStream(file).on('error', next).pipe(res);
        });
      },
      'astro:build:done': async ({ logger }) => {
        await syncTtsModels(message => logger.info(message));
        await mkdir(path.join(client, path.dirname(ttsRuntimeUrl('espeak-ng.js'))), { recursive: true });
        await Promise.all([...urls].map(([url, source]) => copyFile(source, path.join(client, url))));
        for (const [url, source] of models) {
          const output = path.join(client, url);
          await mkdir(path.dirname(output), { recursive: true });
          try { await link(source, output); }
          catch (error) {
            if (error.code !== 'EXDEV') throw error;
            await copyFile(source, output);
          }
        }
      },
    },
  };
}
