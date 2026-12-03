import { SAMPLE_RATE, type SpeechSettings } from './models';
import type { WorkerReply, WorkerRequest } from './speech.worker';

export type SpeechChunk = { text: string; marker?: string; onStart?: () => void };
export type SpeechChunks = Iterable<SpeechChunk> | AsyncIterable<SpeechChunk>;
export type SpeechState = { phase: 'idle' | 'loading' | 'playing' | 'paused' | 'error'; target?: string; marker?: string; message?: string };
type Request = Omit<Extract<WorkerRequest, { kind: 'download' }>, 'id'> | Omit<Extract<WorkerRequest, { kind: 'speak' }>, 'id'>;

export const speechSupported = () => typeof AudioContext !== 'undefined'
  && typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';

export class SpeechPlayer {
  private worker?: Worker;
  private id = 0;
  private pending = new Map<number, { resolve(value: Float32Array | undefined): void; reject(error: Error): void }>();
  private context?: AudioContext;
  private source?: AudioBufferSourceNode;
  private active?: AbortController;
  private state: SpeechState = { phase: 'idle' };

  constructor(private update: (state: SpeechState) => void) {}

  private set(state: SpeechState) {
    this.state = state;
    this.update(state);
  }

  private request(request: Request) {
    if (!this.worker) {
      const worker = this.worker = new Worker(new URL('./speech.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
        const call = this.pending.get(data.id);
        this.pending.delete(data.id);
        if (data.error) call?.reject(new Error(data.error));
        else call?.resolve(data.samples);
      };
      worker.onerror = event => {
        event.preventDefault();
        this.resetWorker(new Error(event.message || 'Worker KittenTTS indisponible'));
      };
    }
    const id = ++this.id;
    return new Promise<Float32Array | undefined>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker!.postMessage({ id, ...request } satisfies WorkerRequest);
    });
  }

  private resetWorker(error: Error) {
    this.worker?.terminate();
    this.worker = undefined;
    for (const call of this.pending.values()) call.reject(error);
    this.pending.clear();
  }

  download(settings: SpeechSettings) {
    return this.request({ kind: 'download', settings });
  }

  stop() {
    this.active?.abort();
    this.active = undefined;
    this.source?.stop();
    this.source = undefined;
    this.set({ phase: 'idle' });
    if (this.context?.state === 'running') void this.context.suspend().catch(() => {});
  }

  dispose() {
    this.stop();
    this.resetWorker(new Error('Lecture fermée'));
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

  async play(chunks: SpeechChunks, settings: SpeechSettings, target: string) {
    if (this.state.target === target) { this.stop(); return; }
    this.stop();
    const { signal } = this.active = new AbortController();
    const iterator = (chunks as AsyncIterable<SpeechChunk>)[Symbol.asyncIterator]?.()
      ?? (chunks as Iterable<SpeechChunk>)[Symbol.iterator]();
    const prepare = async (keepStart: boolean) => {
      const next = await iterator.next();
      if (next.done || signal.aborted) return;
      const chunk = next.value;
      const samples = await this.request({ kind: 'speak', settings, text: chunk.text, keepStart });
      if (samples && !signal.aborted) return { chunk, samples };
    };
    try {
      // Start/resume Web Audio inside the initiating click, before any await.
      const context = this.context ??= new AudioContext();
      const resumed = context.resume();
      this.set({ phase: 'loading', target, message: 'Préparation de la voix…' });
      await resumed;
      let part = await prepare(true);
      if (signal.aborted) return;
      if (!part) {
        this.stop();
        this.set({ phase: 'error', message: 'Aucun texte à lire à cet endroit.' });
        return;
      }
      let lastEnd = 0;
      while (part && !signal.aborted) {
        const { chunk, samples } = part;
        const buffer = context.createBuffer(1, samples.length, SAMPLE_RATE);
        buffer.getChannelData(0).set(samples);
        const source = this.source = context.createBufferSource();
        source.buffer = buffer;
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
        lastEnd = start + buffer.duration;
        chunk.onStart?.();
        this.set({ phase: 'playing', target, marker: chunk.marker });

        let buffered = false;
        // Only one inference ahead. Hold failures until the current audio has ended.
        const next = prepare(false).then(value => { buffered = true; return { value }; }, error => ({ error }));
        await ended;
        if (signal.aborted) return;
        this.source = undefined;
        if (!buffered) this.set({ phase: 'loading', target, message: 'Préparation de la suite…' });
        const result = await next;
        if ('error' in result) throw result.error;
        part = result.value;
      }
      if (!signal.aborted) this.stop();
    } catch (error) {
      if (signal.aborted) return;
      this.stop();
      this.set({
        phase: 'error', message: navigator.onLine
          ? 'La lecture a échoué. Réessayez ou choisissez un modèle plus léger.'
          : 'Connectez-vous pour télécharger ce modèle avant de l’écouter hors ligne.',
      });
      console.error(error);
    } finally {
      void Promise.resolve(iterator.return?.()).catch(() => {});
    }
  }
}
