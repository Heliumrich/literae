import { downloadSpeech } from './cache';
import { prefetchSpeech } from './prefetch';
import { SAMPLE_RATE, type KittenSettings, type SpeechSettings } from './models';
import type { WorkerReply, WorkerRequest } from './speech.worker';

export type SpeechChunk = { text: string; marker?: string; onStart?: () => void };
export type SpeechChunks = Iterable<SpeechChunk> | AsyncIterable<SpeechChunk>;
export type SpeechState = { phase: 'idle' | 'loading' | 'playing' | 'paused' | 'error'; target?: string; marker?: string; message?: string; fallback?: string };
type Request = Omit<WorkerRequest, 'id'>;
type WorkerSlot = { worker: Worker; pending?: { resolve(value: Float32Array): void; reject(error: Error): void } };

export const speechSupported = () => typeof AudioContext !== 'undefined'
  && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';

export class SpeechPlayer {
  private workers: (WorkerSlot | undefined)[] = [];
  private context?: AudioContext;
  private source?: AudioBufferSourceNode;
  private active?: AbortController;
  private state: SpeechState = { phase: 'idle' };

  constructor(private update: (state: SpeechState) => void) {}

  private set(state: SpeechState) {
    this.state = state;
    this.update(state);
  }

  private request(index: number, request: Request) {
    if (!this.workers[index]) {
      const worker = request.settings.engine === 'reverb'
        ? new Worker(new URL('./speech-worker-reverb.ts', import.meta.url), { type: 'module' })
        : new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' });
      const slot: WorkerSlot = this.workers[index] = { worker };
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        const call = slot.pending;
        slot.pending = undefined;
        if (data.samples) call?.resolve(data.samples);
        else call?.reject(new Error(data.error || 'Audio indisponible'));
      };
      worker.onerror = event => {
        event.preventDefault();
        if (this.workers[index] !== slot) return;
        this.resetWorker(index, new Error(event.message || 'Moteur audio indisponible'));
      };
    }
    const slot = this.workers[index]!;
    return new Promise<Float32Array>((resolve, reject) => {
      slot.pending = { resolve, reject };
      try { slot.worker.postMessage({ id: 1, ...request } satisfies WorkerRequest); }
      catch (error) {
        slot.pending = undefined;
        reject(error);
      }
    });
  }

  private resetWorker(index: number, error: Error) {
    const slot = this.workers[index];
    this.workers[index] = undefined;
    slot?.worker.terminate();
    slot?.pending?.reject(error);
  }

  download(settings: SpeechSettings) {
    return downloadSpeech(settings);
  }

  stop() {
    this.active?.abort();
    this.active = undefined;
    this.workers.forEach((slot, index) => {
      if (slot?.pending) this.resetWorker(index, new Error('Lecture arrêtée'));
    });
    this.source?.stop();
    this.source = undefined;
    this.set({ phase: 'idle' });
    if (this.context?.state === 'running') void this.context.suspend().catch(() => {});
  }

  dispose() {
    this.stop();
    this.workers.forEach((_, index) => this.resetWorker(index, new Error('Lecture fermée')));
    if (this.context) void this.context.close().catch(() => {});
    this.context = undefined;
  }

  async togglePause() {
    const context = this.context;
    if (!context) return;
    try {
      if (this.state.phase === 'playing') {
        this.set({ ...this.state, phase: 'paused' });
        await context.suspend();
      } else if (this.state.phase === 'paused') {
        this.set({ ...this.state, phase: 'playing' });
        await context.resume();
      }
    } catch (error) {
      if (this.active) {
        this.stop();
        this.set({ phase: 'error', message: 'Impossible de reprendre la lecture audio.' });
        console.error(error);
      }
    }
  }

  async play(chunks: SpeechChunks, settings: SpeechSettings, target: string, fallback?: KittenSettings) {
    if (this.state.target === target) { this.stop(); return; }
    this.stop();
    const { signal } = this.active = new AbortController();
    const iterator = (chunks as AsyncIterable<SpeechChunk>)[Symbol.asyncIterator]?.()
      ?? (chunks as Iterable<SpeechChunk>)[Symbol.iterator]();
    try {
      // Start/resume Web Audio inside the initiating click, before any await.
      const context = this.context ??= new AudioContext();
      const resumed = context.resume();
      this.set({ phase: 'loading', target, message: settings.engine === 'reverb'
        ? 'Préparation de Reverb… Le premier chargement peut prendre du temps.'
        : 'Préparation de la voix…' });
      await resumed;
      if (signal.aborted) return;
      let activeSettings = settings;
      let fallbackReason: string | undefined;
      const queue = prefetchSpeech(iterator, settings.engine === 'kitten' ? settings.workers : 1, signal, async (chunk, slot, keepStart) => {
        const selected = activeSettings;
        try {
          const samples = await this.request(slot, { kind: 'speak', settings: selected, text: chunk.text, keepStart });
          return { chunk, samples, engine: selected.engine };
        } catch (error) {
          if (signal.aborted || selected.engine !== 'reverb' || !fallback) throw error;
          fallbackReason = error instanceof Error ? error.message : String(error);
          console.error('Reverb : bascule vers KittenTTS', error);
          activeSettings = fallback;
          this.resetWorker(slot, new Error('Passage à KittenTTS'));
          const samples = await this.request(slot, { kind: 'speak', settings: fallback, text: chunk.text, keepStart: true });
          return { chunk, samples, engine: fallback.engine };
        }
      });
      let part = await queue.take();
      if (signal.aborted) return;
      if (!part) {
        this.stop();
        this.set({ phase: 'error', message: 'Aucun texte à lire à cet endroit.' });
        return;
      }
      let lastEnd = 0;
      while (part && !signal.aborted) {
        const { chunk, samples, engine } = part;
        const buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
        buffer.getChannelData(0).set(samples);
        const source = this.source = context.createBufferSource();
        source.buffer = buffer;
        const rate = engine === 'reverb' ? Number((settings.speed + .2).toFixed(1)) : 1;
        source.playbackRate.value = rate;
        source.connect(context.destination);
        const ended = new Promise<void>(resolve => {
          function finish() {
            signal.removeEventListener('abort', finish);
            source.onended = null;
            source.disconnect();
            resolve();
          }
          source.onended = finish;
          signal.addEventListener('abort', finish, { once: true });
        });
        const start = Math.max(context.currentTime + .01, lastEnd + .12);
        source.start(start);
        lastEnd = start + buffer.duration / rate;
        chunk.onStart?.();
        this.set({ phase: 'playing', target, marker: chunk.marker, fallback: engine === 'kitten' ? fallbackReason : undefined });

        await ended;
        if (signal.aborted) return;
        this.source = undefined;
        if (!queue.ready) this.set({ phase: 'loading', target, message: 'Préparation de la suite…', fallback: fallbackReason });
        part = await queue.take();
      }
      if (!signal.aborted) this.stop();
    } catch (error) {
      if (signal.aborted) return;
      this.stop();
      this.set({
        phase: 'error', message: navigator.onLine
          ? settings.engine === 'reverb'
            ? 'Lecture impossible · ' + (error instanceof Error ? error.message : String(error))
            : 'La lecture a échoué. Réessayez ou choisissez un modèle plus léger.'
          : 'Connectez-vous pour télécharger ce modèle avant de l’écouter hors ligne.',
      });
      console.error(error);
    } finally {
      void Promise.resolve(iterator.return?.()).catch(() => {});
    }
  }
}
