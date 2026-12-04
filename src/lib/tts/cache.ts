import { TTS_CACHE } from './assets.mjs';
import { TTS_MODEL_SOURCES } from './model-assets.mjs';
import { speechAssets, type SpeechSettings } from './models';

async function openSpeechCache() {
  return typeof caches === 'undefined' ? undefined : caches.open(TTS_CACHE).catch(() => undefined);
}

async function cachedAsset(cache: Cache | undefined, url: string) {
  if (!cache) return undefined;
  // Previously downloaded weights are still usable under their pinned Hub URL.
  const saved = await cache.match(url);
  const previous = TTS_MODEL_SOURCES[url];
  return saved ?? (previous ? cache.match(previous) : undefined);
}

export async function speechAvailableOffline(settings: SpeechSettings) {
  const cache = await openSpeechCache();
  return !!cache && (await Promise.all(speechAssets(settings).map(url => cachedAsset(cache, url)))).every(Boolean);
}

async function fetchAsset(url: string) {
  const response = await fetch(url, { credentials: 'omit' });
  if (!response.ok) throw new Error('Audio HTTP ' + response.status + ': ' + url);
  return response;
}

export async function downloadSpeech(settings: SpeechSettings) {
  const cache = await openSpeechCache();
  if (!cache) throw new Error('Stockage hors ligne indisponible');
  // Limit peak memory during downloads, especially on mobile.
  for (const url of speechAssets(settings)) {
    if (!(await cachedAsset(cache, url))) await cache.put(url, await fetchAsset(url));
  }
}

export async function readSpeechAsset(url: string, save = false) {
  const cache = await openSpeechCache();
  const cached = await cachedAsset(cache, url);
  if (cached) return cached;
  if (!save || !cache) return fetchAsset(url);
  const fetchAndStore = async () => {
    const saved = await cachedAsset(cache, url);
    if (saved) return saved;
    const response = await fetchAsset(url);
    await cache.put(url, response.clone()).catch(() => {});
    return response;
  };
  // Two workers starting together can reuse the same download, including weights.
  return typeof navigator.locks === 'undefined'
    ? fetchAndStore() : navigator.locks.request(TTS_CACHE + ':' + url, fetchAndStore);
}

/** Large GPU checkpoints can be sliced as blobs without buffering a cloned fetch branch. */
export async function readSpeechBlob(url: string) {
  const cache = await openSpeechCache();
  const cached = await cachedAsset(cache, url);
  if (cached) return cached.blob();
  const blob = await (await fetchAsset(url)).blob();
  if (cache) await cache.put(url, new Response(blob)).catch(() => {});
  return blob;
}
