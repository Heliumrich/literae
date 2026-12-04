import { downloadSpeech } from './cache';
import { prefetchSpeech } from './prefetch';
import { SAMPLE_RATE, type SpeechSettings } from './models';
import type { WorkerReply, WorkerRequest } from './speech.worker';

export type SpeechChunk = { text: string; marker?: string; onStart?: () => void };
export type SpeechChunks = Iterable<SpeechChunk> | AsyncIterable<SpeechChunk>;
export type SpeechState = { phase: 'idle' | 'loading' | 'playing' | 'paused' | 'error'; target?: string; marker?: string; message?: string };
type Request = Omit<WorkerRequest, 'id'>;
type WorkerSlot = { worker: Worker; pending?: { id: number; resolve(value: Float32Array): void; reject(error: Error): void } };

export const speechSupported = () => typeof AudioContext !== 'undefined'
  && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';

export class SpeechPlayer {
  private workers: (WorkerSlot | undefined)[] = [];
  private nextRequest = 0;
  private context?: AudioContext;
  private source?: AudioBufferSourceNode;
  private active?: AbortController;
  private state: SpeechState = { phase: 'idle' };

  constructor(
    private update: (state: SpeechState) => void,
    private log: (message: string) => void,
  ) {}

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
        if (this.workers[index] !== slot) return;
        if ('log' in data) {
          this.log('Worker ' + (index + 1) + ' · ' + data.log);
          return;
        }
        const call = slot.pending;
        if (call?.id !== data.id) return;
        slot.pending = undefined;
        if ('samples' in data) {
          this.log('Synthèse #' + data.id + ' · tampon reçu (' + data.samples.length + ' échantillons)');
          call.resolve(data.samples);
        } else {
          this.log('Échec synthèse #' + data.id + ' · ' + data.error);
          call.reject(new Error(data.error));
        }
      };
      worker.onerror = event => {
        event.preventDefault();
        if (this.workers[index] !== slot) return;
        const error = event.message || 'Moteur audio indisponible';
        this.log('Erreur worker ' + (index + 1) + ' · ' + error);
        this.resetWorker(index, new Error(error));
      };
    }
    const slot = this.workers[index]!;
    const id = ++this.nextRequest;
    this.log('Synthèse #' + id + ' · envoyée au worker ' + (index + 1) + ' (' + request.text.length + ' caractères)');
    return new Promise<Float32Array>((resolve, reject) => {
      slot.pending = { id, resolve, reject };
      try { slot.worker.postMessage({ id, ...request } satisfies WorkerRequest); }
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
        this.log('Lecture mise en pause');
      } else if (this.state.phase === 'paused') {
        this.set({ ...this.state, phase: 'playing' });
        await context.resume();
        this.log('Lecture reprise');
      }
    } catch (error) {
      if (this.active) {
        this.stop();
        this.log('Erreur de reprise audio · ' + String(error));
        this.set({ phase: 'error', message: 'Impossible de reprendre la lecture audio.' });
        console.error(error);
      }
    }
  }

  async play(chunks: SpeechChunks, settings: SpeechSettings, target: string) {
    if (this.state.target === target) { this.log('Lecture arrêtée'); this.stop(); return; }
    this.stop();
    const { signal } = this.active = new AbortController();
    const iterator = (chunks as AsyncIterable<SpeechChunk>)[Symbol.asyncIterator]?.()
      ?? (chunks as Iterable<SpeechChunk>)[Symbol.iterator]();
    let stage = 'Ouverture de la sortie audio';
    this.log('Lecture demandée · ' + target + ' · ' + (settings.engine === 'reverb' ? 'Reverb' : 'KittenTTS ' + settings.model)
      + ' ' + settings.format.toUpperCase() + ' · ' + settings.voice);
    try {
      // Start/resume Web Audio inside the initiating click, before any await.
      const context = this.context ??= new AudioContext();
      const resumed = context.resume();
      this.set({ phase: 'loading', target, message: settings.engine === 'reverb'
        ? 'Préparation de Reverb… Le premier chargement peut prendre du temps.'
        : 'Préparation de la voix…' });
      await resumed;
      if (signal.aborted) return;
      this.log('Sortie audio prête · ' + context.state);
      stage = 'Préparation du premier morceau';
      const isReverb = settings.engine === 'reverb';
      // Keep a short GPU queue so opening a chapter cannot synthesize far ahead.
      const queue = prefetchSpeech(iterator, isReverb ? 1 : settings.workers, signal, async (chunk, slot, keepStart) => {
        this.log('Morceau préparé' + (chunk.marker ? ' · ' + chunk.marker : ''));
        return { chunk, samples: await this.request(slot, { kind: 'speak', settings, text: chunk.text, keepStart }) };
      }, isReverb ? 2 : undefined);
      let part = await queue.take();
      if (signal.aborted) return;
      if (!part) {
        this.stop();
        this.log('Aucun morceau de texte disponible');
        this.set({ phase: 'error', message: 'Aucun texte à lire à cet endroit.' });
        return;
      }
      let lastEnd = 0;
      while (part && !signal.aborted) {
        stage = 'Lecture du tampon audio';
        const { chunk, samples } = part;
        const buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
        buffer.getChannelData(0).set(samples);
        const source = this.source = context.createBufferSource();
        source.buffer = buffer;
        const rate = settings.engine === 'reverb' ? Number((settings.speed + .2).toFixed(1)) : 1;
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
        this.log('Lecture du morceau' + (chunk.marker ? ' · ' + chunk.marker : ''));
        this.set({ phase: 'playing', target, marker: chunk.marker });

        await ended;
        if (signal.aborted) return;
        this.source = undefined;
        stage = 'Préparation du morceau suivant';
        if (!queue.ready) {
          this.log('Attente du prochain tampon audio');
          this.set({ phase: 'loading', target, message: 'Préparation de la suite…' });
        }
        part = await queue.take();
      }
      if (!signal.aborted) { this.log('Lecture terminée'); this.stop(); }
    } catch (error) {
      if (signal.aborted) return;
      this.stop();
      const message = error instanceof Error ? error.message : String(error);
      this.log(stage + ' · échec · ' + message);
      if (settings.engine === 'reverb') this.resetWorker(0, new Error(message));
      this.set({ phase: 'error', message: 'Lecture interrompue · ' + message });
      console.error(error);
    } finally {
      void Promise.resolve(iterator.return?.()).catch(() => {});
    }
  }
}
