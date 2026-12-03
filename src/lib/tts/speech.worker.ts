import { downloadSpeech } from './cache';
import { loadKitten } from './kitten';
import type { SpeechSettings } from './models';

export type WorkerRequest = { id: number; settings: SpeechSettings } & (
  { kind: 'download' } | { kind: 'speak'; text: string; keepStart: boolean }
);
export type WorkerReply = { id: number; samples?: Float32Array; error?: string };

const worker = self as unknown as DedicatedWorkerGlobalScope;
let queue = Promise.resolve();
let current: { weights: string; engine: Awaited<ReturnType<typeof loadKitten>> } | undefined;

worker.onmessage = ({ data }: MessageEvent<WorkerRequest>) => {
  queue = queue.then(async () => {
    try {
      if (data.kind === 'download') {
        await downloadSpeech(data.settings);
        worker.postMessage({ id: data.id } satisfies WorkerReply);
        return;
      }
      const weights = data.settings.model + data.settings.format;
      if (current?.weights !== weights) {
        await current?.engine.release();
        current = undefined;
        current = { weights, engine: await loadKitten(data.settings) };
      }
      const samples = await current.engine.speak(data.text, data.settings, data.keepStart);
      worker.postMessage({ id: data.id, samples } satisfies WorkerReply, [samples.buffer]);
    } catch (error) {
      worker.postMessage({ id: data.id, error: String(error) } satisfies WorkerReply);
    }
  });
};
