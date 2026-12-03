import { createReadStream, createWriteStream } from 'node:fs';
import { readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { constants, createBrotliCompress, createGzip } from 'node:zlib';

const compressible = new Set(['.css', '.data', '.db', '.html', '.js', '.json', '.mjs', '.svg', '.txt', '.wasm', '.webmanifest', '.xml']);

async function* staticFiles(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* staticFiles(file);
    else if (entry.isFile() && compressible.has(path.extname(entry.name))) yield file;
  }
}

async function writeVariant(file, suffix, sourceBytes, compressor) {
  const target = `${file}.${suffix}`;
  const temporary = `${target}.tmp`;
  try {
    await pipeline(createReadStream(file), compressor, createWriteStream(temporary));
    const compressedBytes = (await stat(temporary)).size;
    if (compressedBytes >= sourceBytes) return false;
    await rename(temporary, target);
    return true;
  } finally {
    await rm(temporary, { force: true });
  }
}

export default function precompressStatic() {
  let client;
  return {
    name: 'literae-precompress-static',
    hooks: {
      'astro:config:done': ({ config }) => { client = fileURLToPath(config.build.client); },
      'astro:build:done': async ({ logger }) => {
        let brotliCount = 0;
        let gzipCount = 0;
        for await (const file of staticFiles(client)) {
          const { size } = await stat(file);
          if (size < 256) continue;
          const ext = path.extname(file);
          // Keep rebuilds affordable on a single core even with thousands of pages.
          const quality = ext === '.html' || ext === '.db' || file.includes(`${path.sep}tts${path.sep}`) ? 6 : 11;
          const brotli = await writeVariant(file, 'br', size, createBrotliCompress({
            params: { [constants.BROTLI_PARAM_QUALITY]: quality, [constants.BROTLI_PARAM_SIZE_HINT]: size },
          }));
          const gzip = await writeVariant(file, 'gz', size, createGzip({ level: 6 }));
          if (brotli) brotliCount++;
          if (gzip) gzipCount++;
        }
        logger.info(`Variantes statiques : ${brotliCount} Brotli et ${gzipCount} gzip.`);
      },
    },
  };
}
