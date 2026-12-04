import { loadKitten } from './kitten';
import type { SpeechSettings } from './models';

export type WorkerRequest = { id: number; settings: SpeechSettings; kind: 'speak'; text: string; keepStart: boolean; joinWithoutPause?: boolean; shortReverbSegments?: boolean };
export type WorkerReply = { id: number } & ({ samples: Float32Array } | { error: string } | { log: string });

const worker = self as unknown as DedicatedWorkerGlobalScope;
let queue = Promise.resolve();
let current: { weights: string; engine: Awaited<ReturnType<typeof loadKitten>> } | undefined;

worker.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  queue = queue.then(async () => {
    try {
      const log = (message: string) => worker.postMessage({ id: data.id, log: message } satisfies WorkerReply);
      if (data.settings.engine !== 'kitten') throw new Error('Moteur KittenTTS attendu');
      const weights = data.settings.model + data.settings.format;
      if (current?.weights !== weights) {
        await current?.engine.release();
        current = undefined;
        log('Chargement de KittenTTS');
        current = { weights, engine: await loadKitten(data.settings) };
        log('Modèle KittenTTS prêt');
      }
      log('Préparation du texte et synthèse KittenTTS');
      const samples = await current.engine.speak(data.text, data.settings, data.keepStart, data.joinWithoutPause);
      worker.postMessage({ id: data.id, samples } satisfies WorkerReply, [samples.buffer]);
    } catch (error) {
      worker.postMessage({ id: data.id, error: String(error) } satisfies WorkerReply);
    }
  });
};
