import { TTS_CACHE } from './assets.mjs';
import { speechAssets, type SpeechSettings } from './models';

async function openSpeechCache() {
  return typeof caches === 'undefined' ? undefined : caches.open(TTS_CACHE).catch(() => undefined);
}

export async function speechAvailableOffline(settings: SpeechSettings) {
  const cache = await openSpeechCache();
  return !!cache && (await Promise.all(speechAssets(settings).map(url => cache.match(url)))).every(Boolean);
}

async function fetchAsset(url: string) {
  const response = await fetch(url, { credentials: 'omit' });
  if (!response.ok) throw new Error('KittenTTS HTTP ' + response.status + ': ' + url);
  return response;
}

export async function downloadSpeech(settings: SpeechSettings) {
  const cache = await openSpeechCache();
  if (!cache) throw new Error('Stockage hors ligne indisponible');
  // Limit peak memory during downloads, especially on mobile.
  for (const url of speechAssets(settings)) {
    if (!(await cache.match(url))) await cache.put(url, await fetchAsset(url));
  }
}

export async function readSpeechAsset(url: string, save = false) {
  const cache = await openSpeechCache();
  const cached = await cache?.match(url);
  if (cached) return cached;
  if (!save || !cache) return fetchAsset(url);
  const fetchAndStore = async () => {
    const saved = await cache.match(url);
    if (saved) return saved;
    const response = await fetchAsset(url);
    await cache.put(url, response.clone()).catch(() => {});
    return response;
  };
  // Two workers starting together can reuse the same download, including weights.
  return typeof navigator.locks === 'undefined'
    ? fetchAndStore() : navigator.locks.request(TTS_CACHE + ':' + url, fetchAndStore);
}
