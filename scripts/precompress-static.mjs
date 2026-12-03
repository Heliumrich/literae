import { createReadStream, createWriteStream } from 'node:fs';
import { readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { constants, createBrotliCompress } from 'node:zlib';

const compressible = new Set(['.css', '.db', '.html', '.js', '.json', '.mjs', '.svg', '.txt', '.wasm', '.webmanifest', '.xml']);

async function* staticFiles(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* staticFiles(file);
    else if (entry.isFile() && compressible.has(path.extname(entry.name))) yield file;
  }
}

export default function precompressStatic() {
  let client;
  return {
    name: 'literae-precompress-static',
    hooks: {
      'astro:config:done': ({ config }) => { client = fileURLToPath(config.build.client); },
      'astro:build:done': async ({ logger }) => {
        let count = 0;
        let savedBytes = 0;
        for await (const file of staticFiles(client)) {
          const { size } = await stat(file);
          if (size < 256) continue;
          const ext = path.extname(file);
          // Keep rebuilds affordable on a single core even with thousands of pages.
          const quality = ext === '.html' || ext === '.db' ? 6 : 11;
          const target = `${file}.br`;
          const temporary = `${target}.tmp`;
          try {
            await pipeline(createReadStream(file), createBrotliCompress({
              params: { [constants.BROTLI_PARAM_QUALITY]: quality, [constants.BROTLI_PARAM_SIZE_HINT]: size },
            }), createWriteStream(temporary));
            const compressed = (await stat(temporary)).size;
            if (compressed < size) {
              await rename(temporary, target);
              count++;
              savedBytes += size - compressed;
            }
          } finally {
            await rm(temporary, { force: true });
          }
        }
        logger.info(`Brotli : ${count} variantes statiques, ${(savedBytes / 1024 / 1024).toFixed(1)} Mio de transfert économisés si toutes sont téléchargées.`);
      },
    },
  };
}
