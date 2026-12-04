import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { chmod, mkdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { TTS_MODEL_SOURCES } from '../src/lib/tts/model-assets.mjs';

const run = promisify(execFile);
const cache = fileURLToPath(new URL('../data/tts-models/', import.meta.url));
export const modelFile = url => path.join(cache, url);

export async function syncTtsModels(log) {
  for (const [url, source] of Object.entries(TTS_MODEL_SOURCES)) {
    const file = modelFile(url);
    const existing = await stat(file).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    if (existing?.isFile() && existing.size > 0) continue;
    await mkdir(path.dirname(file), { recursive: true });
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      const upstream = new URL(source);
      // A cached Hub redirect may contain an expired signature.
      upstream.searchParams.set('download', 'true');
      upstream.searchParams.set('sync', String(Date.now()));
      log('Téléchargement de ' + url);
      await run('curl', ['--fail', '--silent', '--show-error', '--location', '--retry', '2',
        '--connect-timeout', '15', '--max-time', '300', '--output', temporary, upstream.href]);
      if (!(await stat(temporary)).size) throw new Error('Fichier TTS vide : ' + url);
      await chmod(temporary, 0o644);
      await rename(temporary, file);
    } finally {
      await rm(temporary, { force: true });
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await syncTtsModels(console.log);
}
